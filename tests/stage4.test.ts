import assert from 'node:assert/strict';
import test from 'node:test';
import { AuthService } from '../src/core/auth/authService';
import { SalaryPilotDatabase } from '../src/core/db/database';
import { MemoryStorageDriver } from '../src/core/db/storageDriver';
import {
  buildDashboardForecastReport,
  buildForecastScenarios,
  buildHistoricalAnalytics,
  compareForecastVsActual,
  computePeriodProgress,
  computeTargetDoughnutMetrics,
  resolveActivePayrollMonth,
} from '../src/core/forecast/forecastEngine';
import { createDefaultEmployerConfig } from '../src/core/payroll/employerConfig';
import { PayrollVaultService } from '../src/core/payroll/payrollVaultService';
import { PayslipService } from '../src/core/payslip/payslipService';
import { createEmptyPayslipFields } from '../src/core/payslip/payslipExtractor';
import type {
  BonusAdjustment,
  DeductionAdjustment,
  OvertimeEntry,
  PayslipRecord,
  SalaryStructureRecord,
} from '../src/core/types/domain';
import { resolveThemeMode, resolveViewportSize } from '../src/design/hooks/useThemeAndPlatform';

function makeSalaryStructure(overrides: Partial<SalaryStructureRecord> = {}): SalaryStructureRecord {
  return {
    id: overrides.id ?? 'struct-stage4',
    effectiveDate: overrides.effectiveDate ?? '2026-09-01',
    changeType: overrides.changeType ?? 'initial',
    reason: overrides.reason ?? 'Initial setup',
    department: overrides.department ?? 'Production',
    jobTitle: overrides.jobTitle ?? 'Production Operator',
    employmentCategory: overrides.employmentCategory ?? 'Production-Line Staff',
    basicSalary: overrides.basicSalary ?? 4000,
    positionAllowance: overrides.positionAllowance ?? 500,
    otherAllowances: overrides.otherAllowances ?? [],
    bonuses: overrides.bonuses ?? [],
    specialEarnings: overrides.specialEarnings ?? [],
    deductions: overrides.deductions ?? [],
    ssnitInfo: overrides.ssnitInfo ?? {
      ssnitNumber: 'C123456',
      employeeContributionAmount: null,
      employerContributionAmount: null,
      tier3VoluntaryAmount: null,
      notes: '',
    },
    payeInfo: overrides.payeInfo ?? {
      tinNumber: 'P001234',
      declaredMonthlyPaye: null,
      taxReliefAmount: null,
      notes: '',
    },
    createdAt: '2026-09-01T00:00:00.000Z',
  };
}

test('Target doughnut calculations use projected NET salary and map red/yellow/green/blue semantic tones', () => {
  // 1. Target not set -> blue
  const unset = computeTargetDoughnutMetrics({
    projectedNet: 3200,
    accruedToDateConfirmedPace: 1600,
    actualVerifiedNet: null,
    minimumTarget: null,
    desiredTarget: null,
    periodProgressPercent: 50,
  });
  assert.equal(unset.statusTone, 'blue');
  assert.equal(unset.minimumTargetPercent, null);

  // 2. Significantly below (< 75%) -> red
  const below = computeTargetDoughnutMetrics({
    projectedNet: 2000,
    accruedToDateConfirmedPace: 1000,
    actualVerifiedNet: null,
    minimumTarget: 4000,
    desiredTarget: 5000,
    periodProgressPercent: 50,
  });
  assert.equal(below.statusTone, 'red');
  assert.equal(below.minimumTargetPercent, 50);
  assert.equal(below.remainingToMinimum, 2000);
  assert.equal(below.remainingToDesired, 3000);

  // 3. Approaching (75% - 99.9%) -> yellow
  const approaching = computeTargetDoughnutMetrics({
    projectedNet: 3400,
    accruedToDateConfirmedPace: 1700,
    actualVerifiedNet: null,
    minimumTarget: 4000,
    desiredTarget: 4500,
    periodProgressPercent: 50,
  });
  assert.equal(approaching.statusTone, 'yellow');
  assert.equal(approaching.minimumTargetPercent, 85);
  assert.equal(approaching.remainingToMinimum, 600);

  // 4. Achieved (>= 100%) -> green
  const achieved = computeTargetDoughnutMetrics({
    projectedNet: 4300,
    accruedToDateConfirmedPace: 4300,
    actualVerifiedNet: null,
    minimumTarget: 4000,
    desiredTarget: 4500,
    periodProgressPercent: 100,
  });
  assert.equal(achieved.statusTone, 'green');
  assert.equal(achieved.minimumTargetPercent, 107.5);
  assert.equal(achieved.minimumTargetClampedPercent, 100);
  assert.equal(achieved.remainingToMinimum, 0);
  assert.equal(achieved.remainingToDesired, 200);
});

test('Doughnut and dashboard report strictly use projected NET salary (not gross) and track days remaining', () => {
  const activeMonth = resolveActivePayrollMonth(new Date('2026-12-10T12:00:00Z'));
  assert.equal(activeMonth, '2026-12');

  const progress = computePeriodProgress('2026-12', undefined, new Date('2026-12-10T12:00:00Z'));
  assert.equal(progress.period.startDateIso, '2026-11-25');
  assert.equal(progress.period.endDateIso, '2026-12-24');
  assert.equal(progress.totalDays, 30);
  assert.equal(progress.daysElapsed, 16);
  assert.equal(progress.daysRemaining, 14);

  const report = buildDashboardForecastReport({
    referenceDate: new Date('2026-12-10T12:00:00Z'),
    salaryHistory: [makeSalaryStructure({ basicSalary: 4000, positionAllowance: 500 })],
    targets: {
      minimumNetTarget: 4200, // Above net (~3,654.80) even though gross is 4,500
      desiredNetTarget: 4600,
    },
  });

  // Gross is 4500 (> 4200), but projected NET is < 4200, so target must NOT be achieved!
  assert.ok(report.scenarios.likely.projectedGross === 4500);
  assert.ok(report.doughnut.projectedNet < 4200);
  assert.equal(report.doughnut.statusTone, 'yellow');
  assert.ok((report.doughnut.remainingToMinimum ?? 0) > 0);
  assert.equal(report.earningsDistinction.hasVerifiedPayslip, false);
  assert.equal(report.earningsDistinction.actualVerifiedNet, null);
});

test('Minimum, Likely, and Maximum forecasts with zero overtime vs confirmed + planned overtime', () => {
  const structure = makeSalaryStructure({ basicSalary: 4000, positionAllowance: 0 });
  const estimatedDeduction: DeductionAdjustment = {
    id: 'ded-est',
    payrollMonth: '2026-12',
    name: 'Estimated Union Levy',
    category: 'fixed',
    certainty: 'estimated',
    mode: 'fixed',
    fixedAmount: 100,
    percentageRate: 0,
    percentageAppliesTo: 'basic',
    isWarningLetterOnly: false,
    financialPenaltyApplied: true,
    notes: '',
    createdAt: '2026-12-01T00:00:00.000Z',
  };

  // Case A: No overtime recorded -> must never invent overtime hours
  const noOtScenarios = buildForecastScenarios(
    {
      salaryHistory: [structure],
      deductions: [estimatedDeduction],
    },
    '2026-12'
  );
  assert.equal(noOtScenarios.minimum.overtimeIncluded, 0);
  assert.equal(noOtScenarios.likely.overtimeIncluded, 0);
  assert.equal(noOtScenarios.maximum.overtimeIncluded, 0);
  assert.ok(noOtScenarios.minimum.projectedNet <= noOtScenarios.likely.projectedNet);
  assert.ok(noOtScenarios.likely.projectedNet < noOtScenarios.maximum.projectedNet);

  // Case B: Confirmed + unconfirmed (planned) overtime + eligible performance bonus
  const eligibleBonus: BonusAdjustment = {
    id: 'b-perf',
    payrollMonth: '2026-12',
    name: 'Performance Target Bonus',
    category: 'performance',
    mode: 'fixed',
    fixedAmount: 300,
    percentageRate: 0,
    percentageBase: 'basic',
    customBaseAmount: 0,
    attendanceEligible: true,
    absenceReductionPercent: 0,
    notes: 'Confirmed performance tier achieved',
    createdAt: '2026-12-04T00:00:00.000Z',
  };

  const otEntries: OvertimeEntry[] = [
    {
      id: 'ot-1',
      payrollMonth: '2026-12',
      date: '2026-12-05',
      category: 'saturday',
      hoursWorked: 4,
      confirmed: true,
      notes: 'Confirmed Saturday',
      createdAt: '2026-12-05T18:00:00.000Z',
    },
    {
      id: 'ot-2',
      payrollMonth: '2026-12',
      date: '2026-12-12',
      category: 'sunday',
      hoursWorked: 4,
      confirmed: false,
      notes: 'Planned Sunday',
      createdAt: '2026-12-06T10:00:00.000Z',
    },
  ];

  const withOtScenarios = buildForecastScenarios(
    {
      salaryHistory: [structure],
      overtimeRecords: otEntries,
      bonuses: [eligibleBonus],
      deductions: [estimatedDeduction],
    },
    '2026-12'
  );

  // Confirmed Saturday OT enters Minimum & Likely; planned Sunday OT enters Maximum only
  assert.ok(withOtScenarios.minimum.overtimeIncluded > 0);
  assert.equal(withOtScenarios.likely.overtimeIncluded, withOtScenarios.minimum.overtimeIncluded);
  assert.ok(withOtScenarios.maximum.overtimeIncluded > withOtScenarios.likely.overtimeIncluded);
  assert.ok(withOtScenarios.minimum.projectedNet < withOtScenarios.likely.projectedNet);
  assert.ok(withOtScenarios.likely.projectedNet < withOtScenarios.maximum.projectedNet);
});

test('Missing salary information and missing bonus eligibility never fabricate numbers and emit clear warnings', () => {
  // Missing salary profile
  const emptyReport = buildDashboardForecastReport({
    referenceDate: new Date('2026-12-10T12:00:00Z'),
    salaryHistory: [],
  });
  assert.equal(emptyReport.scenarios.likely.projectedNet, 0);
  assert.equal(emptyReport.scenarios.minimum.projectedNet, 0);
  assert.equal(emptyReport.scenarios.maximum.projectedNet, 0);
  assert.ok(emptyReport.warnings.some((w) => /no salary structure/i.test(w)));
  assert.ok(emptyReport.warnings.some((w) => /minimum net target/i.test(w)));

  // Bonus with missing attendance eligibility + unconfigured employer attendance bonus
  const ineligibleBonus: BonusAdjustment = {
    id: 'b-inelig',
    payrollMonth: '2026-12',
    name: 'Attendance Bonus',
    category: 'attendance',
    mode: 'fixed',
    fixedAmount: 150,
    percentageRate: 0,
    percentageBase: 'basic',
    customBaseAmount: 0,
    attendanceEligible: false,
    absenceReductionPercent: 0,
    notes: 'Eligibility pending HR review',
    createdAt: '2026-12-02T00:00:00.000Z',
  };

  const bonusReport = buildDashboardForecastReport({
    referenceDate: new Date('2026-12-10T12:00:00Z'),
    salaryHistory: [makeSalaryStructure()],
    employerConfig: createDefaultEmployerConfig(),
    bonuses: [ineligibleBonus],
  });

  assert.equal(bonusReport.scenarios.likely.bonusesIncluded, 0);
  assert.equal(bonusReport.scenarios.maximum.bonusesIncluded, 0);
  assert.ok(bonusReport.warnings.some((w) => /eligibility/i.test(w)));
});

test('Historical analytics empty state and period filtering without fabricated data', () => {
  const emptyAnalytics = buildHistoricalAnalytics({ payslips: [] });
  assert.equal(emptyAnalytics.hasData, false);
  assert.equal(emptyAnalytics.points.length, 0);
  assert.equal(emptyAnalytics.averageNet, 0);

  const makeSlip = (month: string, gross: number, net: number): PayslipRecord => ({
    id: `ps-${month}`,
    fileName: `${month}.pdf`,
    fileFormat: 'pdf',
    fileSizeBytes: 1200,
    previewDataUrl: null,
    extractedDraft: createEmptyPayslipFields('offline-pdf'),
    verifiedData: {
      ...createEmptyPayslipFields('offline-pdf'),
      payPeriodMonth: month,
      payPeriodLabel: month,
      basicSalary: 3500,
      grossSalary: gross,
      ssnitDeduction: 192.5,
      payeDeduction: 420,
      otherDeductions: 50,
      overtimeEarnings: 120,
      bonusesTotal: 80,
      netSalary: net,
    },
    userConfirmedAt: `${month}-26T10:00:00.000Z`,
    linkedSalaryStructureId: 'struct-stage4',
    forecastedNetReference: net - 50,
    notes: '',
    createdAt: `${month}-26T10:00:00.000Z`,
    updatedAt: `${month}-26T10:00:00.000Z`,
  });

  const slips = [
    makeSlip('2025-12', 3900, 3237.5),
    makeSlip('2026-09', 4100, 3437.5),
    makeSlip('2026-10', 4200, 3537.5),
    makeSlip('2026-11', 4300, 3637.5),
  ];

  const allAnalytics = buildHistoricalAnalytics({ payslips: slips, range: 'all' });
  assert.equal(allAnalytics.hasData, true);
  assert.equal(allAnalytics.points.length, 4);
  assert.deepEqual(allAnalytics.availableYears, ['2026', '2025']);

  const last3 = buildHistoricalAnalytics({ payslips: slips, range: '3m' });
  assert.equal(last3.points.length, 3);
  assert.equal(last3.points[0].payPeriodMonth, '2026-09');

  const only2025 = buildHistoricalAnalytics({
    payslips: slips,
    range: 'year',
    yearFilter: '2025',
  });
  assert.equal(only2025.points.length, 1);
  assert.equal(only2025.points[0].payPeriodMonth, '2025-12');
});

test('Forecast vs Actual comparison preserves immutable forecast snapshots and explains variances', async () => {
  const db = new SalaryPilotDatabase(new MemoryStorageDriver());
  const auth = new AuthService(db);
  const vaultSvc = new PayrollVaultService(db);
  const payslipSvc = new PayslipService(db);

  const { session: s0 } = await auth.register({
    email: 'forecast-audit@salarypilot.gh',
    password: 'StrongPassword#2026',
    fullName: 'Kwame Boateng',
    department: 'Warehouse',
    employmentCategory: 'Warehouse Issuing Officer',
  });

  // Save targets & immutable forecast snapshot for 2026-11 before payslip arrives
  const s1 = await vaultSvc.saveNetTargets(s0, {
    minimumNetTarget: 3200,
    desiredNetTarget: 3800,
  });

  const { session: s2, snapshot: firstSnapshot } = await vaultSvc.appendForecastSnapshot(s1, {
    payrollMonth: '2026-11',
    minimumNet: 3100,
    likelyNet: 3300,
    maximumNet: 3550,
    likelyGross: 4000,
    likelyOvertime: 0,
    likelyBonuses: 0,
    likelyStatutoryTotal: 650,
    likelyOtherDeductions: 50,
    assumptions: ['Baseline warehouse salary without overtime'],
  });

  // Saving a second snapshot later must NOT overwrite the first snapshot
  const { session: s3 } = await vaultSvc.appendForecastSnapshot(s2, {
    payrollMonth: '2026-11',
    minimumNet: 3150,
    likelyNet: 3400,
    maximumNet: 3650,
    likelyGross: 4120,
    likelyOvertime: 120,
    likelyBonuses: 0,
    likelyStatutoryTotal: 670,
    likelyOtherDeductions: 50,
    assumptions: ['Updated mid-month snapshot'],
  });
  assert.equal(s3.vault.forecastSnapshots?.length, 2);

  // Upload verified payslip for 2026-11
  const draft = createEmptyPayslipFields('manual');
  const verified = {
    ...draft,
    payPeriodMonth: '2026-11',
    payPeriodLabel: 'Nov 2026',
    basicSalary: 4000,
    overtimeEarnings: 240,
    bonusesTotal: 100,
    grossSalary: 4340,
    ssnitDeduction: 220,
    payeDeduction: 490,
    otherDeductions: 50,
    netSalary: 3580,
  };
  const { session: s4, saved: savedSlip } = await payslipSvc.saveVerifiedPayslip(s3, {
    fileName: 'nov-2026.pdf',
    fileFormat: 'pdf',
    fileSizeBytes: 2400,
    previewDataUrl: null,
    extractedDraft: draft,
    verifiedData: verified,
  });

  const comparison = compareForecastVsActual({
    payslip: savedSlip,
    forecastSnapshots: s4.vault.forecastSnapshots,
    salaryHistory: s4.vault.salaryHistory,
    employerConfig: s4.vault.employerConfig,
  });

  assert.equal(comparison.source, 'saved_snapshot');
  assert.equal(comparison.snapshotCapturedAt, firstSnapshot.capturedAt);
  assert.equal(comparison.forecastNet, 3300);
  assert.equal(comparison.actualNet, 3580);
  assert.equal(comparison.netDifference, 280);
  assert.equal(comparison.overtimeDifference, 240);
  assert.equal(comparison.bonusesDifference, 100);
  assert.equal(comparison.statutoryDifference, 60);
  assert.ok(comparison.explanations.some((e) => /overtime earnings were GH₵240\.00 higher/i.test(e)));
  assert.ok(comparison.explanations.some((e) => /bonus earnings were GH₵100\.00 higher/i.test(e)));
});

test('Light, Dark, and System Default theme resolution and responsive viewport breakpoints', () => {
  assert.equal(resolveThemeMode('light', true), 'light');
  assert.equal(resolveThemeMode('dark', false), 'dark');
  assert.equal(resolveThemeMode('system', true), 'dark');
  assert.equal(resolveThemeMode('system', false), 'light');

  assert.equal(resolveViewportSize(390), 'mobile');
  assert.equal(resolveViewportSize(768), 'tablet');
  assert.equal(resolveViewportSize(1023), 'tablet');
  assert.equal(resolveViewportSize(1280), 'desktop');
});
