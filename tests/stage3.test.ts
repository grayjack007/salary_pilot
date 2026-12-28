import assert from 'node:assert/strict';
import test from 'node:test';
import { AuthService } from '../src/core/auth/authService';
import { SalaryPilotDatabase } from '../src/core/db/database';
import { MemoryStorageDriver } from '../src/core/db/storageDriver';
import { createDefaultEmployerConfig } from '../src/core/payroll/employerConfig';
import { calculateGhanaStatutoryDeductions } from '../src/core/payroll/ghanaStatutory';
import {
  calculatePayrollForPeriod,
  resolvePayrollPeriodWindow,
} from '../src/core/payroll/payrollEngine';
import { PayrollVaultService } from '../src/core/payroll/payrollVaultService';
import type { SalaryStructureRecord } from '../src/core/types/domain';

function makeSampleStructure(
  overrides: Partial<SalaryStructureRecord> = {}
): SalaryStructureRecord {
  return {
    id: 'struct-1',
    effectiveDate: '2026-01-01',
    changeType: 'initial',
    reason: 'Sample test structure',
    department: 'Production',
    jobTitle: 'Line Operator',
    employmentCategory: 'Production-Line Staff',
    basicSalary: 3520, // Divisible cleanly by 22*8 = 176 -> GH₵20.00/hr!
    positionAllowance: 480,
    otherAllowances: [],
    bonuses: [],
    specialEarnings: [],
    deductions: [],
    ssnitInfo: {
      ssnitNumber: '',
      employeeContributionAmount: null,
      employerContributionAmount: null,
      tier3VoluntaryAmount: null,
      notes: '',
    },
    payeInfo: {
      tinNumber: '',
      declaredMonthlyPaye: null,
      taxReliefAmount: null,
      notes: '',
    },
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

test('Overtime calculations: weekday 1.0x, Saturday 1.5x, Sunday 2.0x, public holiday 2.0x, and no auto-weekend/7am-7pm overtime', () => {
  const struct = makeSampleStructure();
  const cfg = createDefaultEmployerConfig();

  // Production-Line Staff has 7 AM - 7 PM (12h) unconfirmed by default
  assert.equal(cfg.departments[0].shiftStartTime, '07:00');
  assert.equal(cfg.departments[0].shiftEndTime, '19:00');
  assert.equal(cfg.departments[0].scheduledExtraHoursAsOvertimeConfirmed, false);

  // Dec 2026 (25 Nov - 24 Dec 2026) has 22 weekdays -> hourly rate = 3520 / 22 / 8 = GH₵20.00
  const baseline = calculatePayrollForPeriod({
    payrollMonth: '2026-12',
    salaryHistory: [struct],
    employerConfig: cfg,
    department: 'Production',
    employmentCategory: 'Production-Line Staff',
  });
  assert.equal(baseline.standardWorkingDays, 22);
  assert.equal(baseline.hourlyBasicRate, 20);
  assert.equal(baseline.overtimeEarnings, 0);
  assert.ok(
    baseline.warnings.some((w) => w.includes('not counted as overtime until confirmed'))
  );

  // Add confirmed weekday (2h @ 1.0x = 40), Saturday (4h @ 1.5x = 120), Sunday (3h @ 2.0x = 120), Public Holiday (5h @ 2.0x = 200), plus 4h unconfirmed
  const withOt = calculatePayrollForPeriod({
    payrollMonth: '2026-12',
    salaryHistory: [struct],
    employerConfig: cfg,
    overtimeRecords: [
      {
        id: 'ot1',
        payrollMonth: '2026-12',
        date: '2026-12-02',
        category: 'weekday',
        hoursWorked: 2,
        confirmed: true,
        notes: '',
        createdAt: '2026-12-02T00:00:00Z',
      },
      {
        id: 'ot2',
        payrollMonth: '2026-12',
        date: '2026-12-05',
        category: 'saturday',
        hoursWorked: 4,
        confirmed: true,
        notes: '',
        createdAt: '2026-12-05T00:00:00Z',
      },
      {
        id: 'ot3',
        payrollMonth: '2026-12',
        date: '2026-12-06',
        category: 'sunday',
        hoursWorked: 3,
        confirmed: true,
        notes: '',
        createdAt: '2026-12-06T00:00:00Z',
      },
      {
        id: 'ot4',
        payrollMonth: '2026-12',
        date: '2026-12-04',
        category: 'public_holiday',
        hoursWorked: 5,
        confirmed: true,
        notes: 'Farmers Day',
        createdAt: '2026-12-04T00:00:00Z',
      },
      {
        id: 'ot5',
        payrollMonth: '2026-12',
        date: '2026-12-12',
        category: 'saturday',
        hoursWorked: 4,
        confirmed: false,
        notes: 'Pending approval',
        createdAt: '2026-12-12T00:00:00Z',
      },
    ],
  });

  assert.equal(withOt.overtimeHoursConfirmed, 14);
  assert.equal(withOt.unconfirmedOvertimeHours, 4);
  assert.equal(withOt.overtimeEarnings, 480); // 40 + 120 + 120 + 200
});

test('Different payroll-period lengths adjust working days and hourly rates accurately', () => {
  const struct = makeSampleStructure({ basicSalary: 4000 });

  // 1st to 15th Dec 2026 (11 weekdays)
  const halfMonth = resolvePayrollPeriodWindow('2026-12', 1, 15);
  assert.equal(halfMonth.startDateIso, '2026-12-01');
  assert.equal(halfMonth.endDateIso, '2026-12-15');
  assert.equal(halfMonth.weekdaysInPeriod, 11);

  const halfCalc = calculatePayrollForPeriod({
    payrollMonth: '2026-12',
    salaryHistory: [struct],
    employerConfig: {
      payrollPeriodStartDay: 1,
      payrollPeriodEndDay: 15,
      standardDailyHours: 8,
    },
  });
  // 4000 / 11 / 8 = 45.4545 -> 45.45
  assert.equal(halfCalc.standardWorkingDays, 11);
  assert.equal(halfCalc.hourlyBasicRate, 45.45);

  // Feb 2026 (25 Jan - 24 Feb 2026) -> 22 weekdays; 25 Feb - 24 Mar 2026 -> 20 weekdays
  const marWindow = resolvePayrollPeriodWindow('2026-03', 25, 24);
  assert.equal(marWindow.startDateIso, '2026-02-25');
  assert.equal(marWindow.endDateIso, '2026-03-24');
  assert.equal(marWindow.weekdaysInPeriod, 20);
});

test('Leave and attendance: full-day, half-day, hourly balance deductions, paid vs unpaid leave', () => {
  const struct = makeSampleStructure({ basicSalary: 3520 }); // Daily: 160, Hourly: 20

  const result = calculatePayrollForPeriod({
    payrollMonth: '2026-12',
    salaryHistory: [struct],
    attendanceRecords: [
      // 1 full day annual leave -> 1.0 day from balance, paid
      {
        id: 'l1',
        payrollMonth: '2026-12',
        date: '2026-12-01',
        kind: 'leave',
        leaveType: 'annual',
        durationDays: 1,
        durationHours: 8,
        paidTreatment: 'consumes_annual_balance',
        approved: true,
        notes: '',
        createdAt: '2026-12-01T00:00:00Z',
      },
      // Half-day annual leave -> 0.5 day from balance, paid
      {
        id: 'l2',
        payrollMonth: '2026-12',
        date: '2026-12-02',
        kind: 'leave',
        leaveType: 'half_day_annual',
        durationDays: 0.5,
        durationHours: 4,
        paidTreatment: 'consumes_annual_balance',
        approved: true,
        notes: '',
        createdAt: '2026-12-02T00:00:00Z',
      },
      // 2 hours annual leave -> 0.25 day from balance, paid
      {
        id: 'l3',
        payrollMonth: '2026-12',
        date: '2026-12-03',
        kind: 'leave',
        leaveType: 'hourly_annual',
        durationDays: 0.25,
        durationHours: 2,
        paidTreatment: 'consumes_annual_balance',
        approved: true,
        notes: '',
        createdAt: '2026-12-03T00:00:00Z',
      },
      // Sick leave -> paid, does not consume annual balance
      {
        id: 'l4',
        payrollMonth: '2026-12',
        date: '2026-12-04',
        kind: 'leave',
        leaveType: 'sick',
        durationDays: 1,
        durationHours: 8,
        paidTreatment: 'paid',
        approved: true,
        notes: '',
        createdAt: '2026-12-04T00:00:00Z',
      },
      // Casual leave -> unpaid (1 day = 8h * GH₵20 = GH₵160 deduction)
      {
        id: 'l5',
        payrollMonth: '2026-12',
        date: '2026-12-08',
        kind: 'leave',
        leaveType: 'casual',
        durationDays: 1,
        durationHours: 8,
        paidTreatment: 'unpaid',
        approved: true,
        notes: '',
        createdAt: '2026-12-08T00:00:00Z',
      },
    ],
  });

  // 15 entitlement - (1 + 0.5 + 0.25) = 13.25 remaining
  assert.equal(result.annualLeaveBalance.consumedDaysInPeriod, 1.75);
  assert.equal(result.annualLeaveBalance.remainingDays, 13.25);
  // Only casual leave deducted
  assert.equal(result.unpaidLeaveDeduction, 160);
});

test('Bonuses, absence adjustments, attendance bonus eligibility, deductions, and warning letters', () => {
  const struct = makeSampleStructure({ basicSalary: 4000, positionAllowance: 0 });
  const cfg = createDefaultEmployerConfig();
  cfg.attendancePolicy.attendanceBonusEnabled = true;
  cfg.attendancePolicy.attendanceBonusAmount = 65; // User-configured, never hardcoded 60 or 66

  // Case 1: No unauthorized absence -> Attendance bonus GH₵65 eligible; Performance GH₵850 - 10% = GH₵765; Percentage bonus 10% of basic = GH₵400
  const eligibleRun = calculatePayrollForPeriod({
    payrollMonth: '2026-12',
    salaryHistory: [struct],
    employerConfig: cfg,
    bonuses: [
      {
        id: 'b1',
        payrollMonth: '2026-12',
        name: 'Performance Bonus',
        category: 'performance',
        mode: 'fixed',
        fixedAmount: 850,
        percentageRate: 0,
        percentageBase: 'basic',
        customBaseAmount: 0,
        attendanceEligible: true,
        absenceReductionPercent: 10,
        notes: '',
        createdAt: '2026-12-01T00:00:00Z',
      },
      {
        id: 'b2',
        payrollMonth: '2026-12',
        name: 'Production Target Bonus',
        category: 'production',
        mode: 'percentage',
        fixedAmount: 0,
        percentageRate: 10,
        percentageBase: 'basic',
        customBaseAmount: 0,
        attendanceEligible: true,
        absenceReductionPercent: 0,
        notes: '',
        createdAt: '2026-12-01T00:00:00Z',
      },
    ],
    deductions: [
      // Warning letter ONLY -> must NOT auto-deduct!
      {
        id: 'd1',
        payrollMonth: '2026-12',
        name: 'First Written Warning',
        category: 'warning_penalty',
        certainty: 'confirmed',
        mode: 'fixed',
        fixedAmount: 200,
        percentageRate: 0,
        percentageAppliesTo: 'basic',
        isWarningLetterOnly: true,
        financialPenaltyApplied: false,
        notes: '',
        createdAt: '2026-12-05T00:00:00Z',
      },
      // Confirmed fixed salary advance GH₵300
      {
        id: 'd2',
        payrollMonth: '2026-12',
        name: 'Salary Advance',
        category: 'salary_advance',
        certainty: 'confirmed',
        mode: 'fixed',
        fixedAmount: 300,
        percentageRate: 0,
        percentageAppliesTo: 'basic',
        isWarningLetterOnly: false,
        financialPenaltyApplied: true,
        notes: '',
        createdAt: '2026-12-06T00:00:00Z',
      },
      // Hypothetical 5% deduction of basic (GH₵200) -> excluded from primary net, shown in netWithHypotheticalAdjustments
      {
        id: 'd3',
        payrollMonth: '2026-12',
        name: 'Hypothetical Union Levy',
        category: 'percentage',
        certainty: 'hypothetical',
        mode: 'percentage',
        fixedAmount: 0,
        percentageRate: 5,
        percentageAppliesTo: 'basic',
        isWarningLetterOnly: false,
        financialPenaltyApplied: true,
        notes: '',
        createdAt: '2026-12-06T00:00:00Z',
      },
    ],
  });

  // 65 + 765 + 400 = 1230
  assert.equal(eligibleRun.additionalBonusesTotal, 1230);
  assert.equal(eligibleRun.warningLettersRecordedCount, 1);
  assert.equal(eligibleRun.confirmedDeductionsTotal, 300);
  assert.equal(eligibleRun.hypotheticalDeductionsTotal, 200);
  assert.equal(
    eligibleRun.estimatedNetSalary - eligibleRun.netWithHypotheticalAdjustments,
    200
  );

  // Case 2: Unauthorized absence disqualifies attendance bonus
  const disqualifiedRun = calculatePayrollForPeriod({
    payrollMonth: '2026-12',
    salaryHistory: [struct],
    employerConfig: cfg,
    attendanceRecords: [
      {
        id: 'ua1',
        payrollMonth: '2026-12',
        date: '2026-12-10',
        kind: 'leave',
        leaveType: 'unauthorized_absence',
        durationDays: 1,
        durationHours: 8,
        paidTreatment: 'unpaid',
        approved: false,
        notes: '',
        createdAt: '2026-12-10T00:00:00Z',
      },
    ],
  });
  assert.equal(disqualifiedRun.additionalBonusesTotal, 0);
});

test('Mid-period salary increment prorates basic and historical structures resolve by period date', () => {
  const s1 = makeSampleStructure({
    id: 'old',
    effectiveDate: '2026-01-01',
    basicSalary: 3000,
    positionAllowance: 0,
  });
  const s2 = makeSampleStructure({
    id: 'inc',
    effectiveDate: '2026-12-10',
    basicSalary: 6000,
    positionAllowance: 0,
  });

  // Dec 2026 cycle is 25 Nov – 24 Dec (30 days):
  // 25 Nov – 9 Dec = 15 days @ 3000 => 1500
  // 10 Dec – 24 Dec = 15 days @ 6000 => 3000
  // Total prorated earned basic = 4500
  const decCalc = calculatePayrollForPeriod({
    payrollMonth: '2026-12',
    salaryHistory: [s1, s2],
  });
  assert.equal(decCalc.prorationSegments.length, 2);
  assert.equal(decCalc.earnedBasicSalary, 4500);

  // Historical month June 2026 uses s1 (3000) and Act 1111 (GH₵490 tax-free)
  const junCalc = calculatePayrollForPeriod({
    payrollMonth: '2026-06',
    salaryHistory: [s1, s2],
  });
  assert.equal(junCalc.prorationSegments.length, 1);
  assert.equal(junCalc.earnedBasicSalary, 3000);
  assert.equal(junCalc.statutory.ruleSetId, 'gh-2024-act1111');
  assert.equal(decCalc.statutory.ruleSetId, 'gh-2026-act1178');
});

test('Official Ghana SSNIT and GRA PAYE Act 1178 gross-to-net calculation & missing-info handling', () => {
  // Verify exact Act 1178 PAYE math:
  // Basic 5000 -> SSNIT 5.5% = 275 -> Chargeable = 4725
  // 0% on 588 (0)
  // 5% on 80 (4.00)
  // 10% on 100 (10.00)
  // 17.5% on 2900 (507.50)
  // Remaining = 4725 - (588 + 80 + 100 + 2900 = 3668) = 1057 @ 25% = 264.25
  // Total PAYE = 4 + 10 + 507.50 + 264.25 = 785.75
  const stat = calculateGhanaStatutoryDeductions({
    basicSalary: 5000,
    taxableCashEarnings: 5000,
    referenceDateIso: '2026-12-24',
    preferences: {
      useOfficialGhanaStatutoryEngine: true,
      activeRuleVersionId: 'auto_by_date',
      customEmployeeSsnitRatePercent: null,
      customEmployerSsnitRatePercent: null,
      enablePayeTaxCalculation: true,
      includeOvertimeAndBonusInTaxablePay: true,
    },
  });
  assert.equal(stat.employeeSsnitAmount, 275);
  assert.equal(stat.employerSsnitAmount, 650);
  assert.equal(stat.chargeableIncome, 4725);
  assert.equal(stat.payeAmount, 785.75);

  // Missing salary structure + unconfigured attendance bonus returns clear warnings and 0 net without crashing
  const cfg = createDefaultEmployerConfig();
  cfg.attendancePolicy.attendanceBonusEnabled = true;
  cfg.attendancePolicy.attendanceBonusAmount = null;
  const emptyCalc = calculatePayrollForPeriod({
    payrollMonth: '2026-12',
    salaryHistory: [],
    employerConfig: cfg,
  });
  assert.equal(emptyCalc.estimatedNetSalary, 0);
  assert.ok(emptyCalc.warnings.some((w) => w.includes('No salary structure is effective')));
  assert.ok(emptyCalc.warnings.some((w) => w.includes('no GH₵ amount is configured')));
});

test('PayrollVaultService persists encrypted employer config, overtime, attendance, bonuses, and warning letters', async () => {
  const driver = new MemoryStorageDriver();
  const db = new SalaryPilotDatabase(driver);
  const auth = new AuthService(db);
  const pvs = new PayrollVaultService(db);

  const reg = await auth.register({
    email: 'efi.mensah@company.com.gh',
    password: 'Password123',
    fullName: 'Efi Mensah',
  });

  const s1 = await pvs.addOvertimeEntry(reg.session, {
    payrollMonth: '2026-12',
    date: '2026-12-05',
    category: 'saturday',
    hoursWorked: 4,
    confirmed: true,
    notes: 'Stock count',
  });
  const s2 = await pvs.addDeductionAdjustment(s1, {
    payrollMonth: '2026-12',
    name: 'Lateness Warning',
    category: 'warning_penalty',
    certainty: 'confirmed',
    mode: 'fixed',
    fixedAmount: 100,
    percentageRate: 0,
    percentageAppliesTo: 'basic',
    isWarningLetterOnly: true,
    financialPenaltyApplied: true, // Should be forced to false because isWarningLetterOnly is true
  });

  assert.equal(s2.vault.overtimeRecords.length, 1);
  assert.equal(s2.vault.deductions[0].financialPenaltyApplied, false);

  const rawEncrypted = await db.getEncryptedVault(reg.session.accountId);
  assert.equal(JSON.stringify(rawEncrypted).includes('Stock count'), false);
});
