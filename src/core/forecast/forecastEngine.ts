import { APP_CONFIG } from '../config/appConfig';
import { normalizeEmployerConfig, resolveDepartmentSchedule } from '../payroll/employerConfig';
import {
  calculatePayrollForPeriod,
  resolvePayrollPeriodWindow,
  type PayrollCalculationResult,
  type PayrollPeriodWindow,
} from '../payroll/payrollEngine';
import { roundMoney } from '../salary/salaryService';
import type {
  AttendanceOrLeaveRecord,
  BonusAdjustment,
  DeductionAdjustment,
  EmployerScheduleConfig,
  ForecastSnapshotRecord,
  OvertimeEntry,
  PayslipRecord,
  SalaryStructureRecord,
} from '../types/domain';

export type ForecastScenarioId = 'minimum' | 'likely' | 'maximum';

export interface ForecastScenarioResult {
  id: ForecastScenarioId;
  label: string;
  description: string;
  projectedNet: number;
  projectedGross: number;
  overtimeIncluded: number;
  bonusesIncluded: number;
  statutoryDeductions: number;
  otherDeductions: number;
  assumptions: string[];
  calculation: PayrollCalculationResult;
}

export type TargetStatusTone = 'red' | 'yellow' | 'green' | 'blue';

export interface TargetDoughnutMetrics {
  projectedNet: number;
  accruedToDateConfirmedPace: number;
  actualVerifiedNet: number | null;
  minimumTarget: number | null;
  desiredTarget: number | null;
  minimumTargetPercent: number | null;
  minimumTargetClampedPercent: number;
  desiredTargetPercent: number | null;
  desiredTargetClampedPercent: number;
  remainingToMinimum: number | null;
  remainingToDesired: number | null;
  statusTone: TargetStatusTone;
  statusLabel: string;
  periodProgressPercent: number;
}

export interface EarningsDistinctionSummary {
  hasVerifiedPayslip: boolean;
  actualVerifiedNet: number | null;
  accruedToDateConfirmedPace: number;
  confirmedProjectedNet: number;
  estimatedDeductionsImpact: number;
  hypotheticalDeductionsImpact: number;
  unconfirmedOvertimePotential: number;
  projectedNet: number;
}

export interface PeriodProgressSummary {
  payrollMonth: string;
  period: PayrollPeriodWindow;
  daysElapsed: number;
  daysRemaining: number;
  totalDays: number;
  progressPercent: number;
  isPeriodCompleted: boolean;
  isPeriodUpcoming: boolean;
}

export interface HistoricalAnalyticsPoint {
  payslipId: string;
  payPeriodMonth: string;
  payPeriodLabel: string;
  basicSalary: number;
  allowancesTotal: number;
  bonusesTotal: number;
  overtimeEarnings: number;
  grossSalary: number;
  ssnitDeduction: number;
  payeDeduction: number;
  otherDeductions: number;
  totalDeductions: number;
  netSalary: number;
  forecastedNet: number | null;
  forecastVariance: number | null;
}

export interface HistoricalAnalyticsSummary {
  hasData: boolean;
  points: HistoricalAnalyticsPoint[];
  availableYears: string[];
  averageGross: number;
  averageNet: number;
  totalOvertimeEarnings: number;
  totalBonusEarnings: number;
  totalPaye: number;
  totalSsnit: number;
  totalOtherDeductions: number;
  averageForecastAccuracyGap: number | null;
}

export interface ForecastVsActualComparison {
  payslipId: string;
  payPeriodMonth: string;
  payPeriodLabel: string;
  source: 'saved_snapshot' | 'baseline_structure';
  snapshotCapturedAt: string | null;
  forecastNet: number;
  actualNet: number;
  netDifference: number;
  forecastGross: number;
  actualGross: number;
  grossDifference: number;
  forecastOvertime: number;
  actualOvertime: number;
  overtimeDifference: number;
  forecastBonuses: number;
  actualBonuses: number;
  bonusesDifference: number;
  forecastStatutory: number;
  actualStatutory: number;
  statutoryDifference: number;
  forecastOtherDeductions: number;
  actualOtherDeductions: number;
  otherDeductionsDifference: number;
  explanations: string[];
}

export interface DashboardForecastReport {
  payrollMonth: string;
  progress: PeriodProgressSummary;
  scenarios: {
    minimum: ForecastScenarioResult;
    likely: ForecastScenarioResult;
    maximum: ForecastScenarioResult;
  };
  doughnut: TargetDoughnutMetrics;
  earningsDistinction: EarningsDistinctionSummary;
  warnings: string[];
  latestActualComparison: ForecastVsActualComparison | null;
  lastUpdatedAt: string | null;
}

export interface DashboardForecastInput {
  referenceDate?: Date;
  payrollMonthOverride?: string;
  salaryHistory: SalaryStructureRecord[];
  employerConfig?: Partial<EmployerScheduleConfig> | null;
  department?: string;
  employmentCategory?: string;
  overtimeRecords?: OvertimeEntry[];
  attendanceRecords?: AttendanceOrLeaveRecord[];
  bonuses?: BonusAdjustment[];
  deductions?: DeductionAdjustment[];
  payslips?: PayslipRecord[];
  forecastSnapshots?: ForecastSnapshotRecord[];
  targets?: {
    minimumNetTarget: number | null;
    desiredNetTarget: number | null;
  };
  lastUpdatedAt?: string | null;
}

function toIsoDate(dt: Date): string {
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function parseUtcDayMs(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number);
  return Date.UTC(y, m - 1, d);
}

/**
 * Resolves the active YYYY-MM payroll month for a given date and employer cycle.
 */
export function resolveActivePayrollMonth(
  referenceDate: Date = new Date(),
  employerConfig?: Partial<EmployerScheduleConfig> | null
): string {
  const startDay = employerConfig?.payrollPeriodStartDay ?? APP_CONFIG.defaultPayrollStartDay;
  const endDay = employerConfig?.payrollPeriodEndDay ?? APP_CONFIG.defaultPayrollEndDay;

  let year = referenceDate.getFullYear();
  let month0 = referenceDate.getMonth();
  const day = referenceDate.getDate();

  if (startDay > endDay && day >= startDay) {
    month0 += 1;
    if (month0 > 11) {
      month0 = 0;
      year += 1;
    }
  }

  return `${year}-${String(month0 + 1).padStart(2, '0')}`;
}

export function computePeriodProgress(
  payrollMonth: string,
  employerConfig?: Partial<EmployerScheduleConfig> | null,
  referenceDate: Date = new Date()
): PeriodProgressSummary {
  const config = normalizeEmployerConfig(employerConfig);
  const period = resolvePayrollPeriodWindow(
    payrollMonth,
    config.payrollPeriodStartDay,
    config.payrollPeriodEndDay
  );

  const todayIso = toIsoDate(referenceDate);
  const startMs = parseUtcDayMs(period.startDateIso);
  const endMs = parseUtcDayMs(period.endDateIso);
  const todayMs = parseUtcDayMs(todayIso);

  const totalDays = Math.max(1, period.totalCalendarDays);
  let daysElapsed = 0;
  let daysRemaining = totalDays;
  let isPeriodCompleted = false;
  let isPeriodUpcoming = false;

  if (todayMs < startMs) {
    daysElapsed = 0;
    daysRemaining = totalDays;
    isPeriodUpcoming = true;
  } else if (todayMs > endMs) {
    daysElapsed = totalDays;
    daysRemaining = 0;
    isPeriodCompleted = true;
  } else {
    daysElapsed = Math.min(totalDays, Math.max(1, Math.round((todayMs - startMs) / 86_400_000) + 1));
    daysRemaining = Math.max(0, totalDays - daysElapsed);
  }

  const progressPercent = roundMoney((daysElapsed / totalDays) * 100);

  return {
    payrollMonth,
    period,
    daysElapsed,
    daysRemaining,
    totalDays,
    progressPercent,
    isPeriodCompleted,
    isPeriodUpcoming,
  };
}

/**
 * Computes Target Doughnut metrics strictly using projected NET salary (never gross).
 */
export function computeTargetDoughnutMetrics(params: {
  projectedNet: number;
  accruedToDateConfirmedPace: number;
  actualVerifiedNet: number | null;
  minimumTarget: number | null;
  desiredTarget: number | null;
  periodProgressPercent: number;
}): TargetDoughnutMetrics {
  const projectedNet = roundMoney(Math.max(0, params.projectedNet));
  const minTarget =
    params.minimumTarget !== null && params.minimumTarget > 0
      ? roundMoney(params.minimumTarget)
      : null;
  const desiredTarget =
    params.desiredTarget !== null && params.desiredTarget > 0
      ? roundMoney(params.desiredTarget)
      : null;

  const minimumTargetPercent =
    minTarget !== null ? roundMoney((projectedNet / minTarget) * 100) : null;
  const minimumTargetClampedPercent =
    minimumTargetPercent !== null ? Math.min(100, Math.max(0, minimumTargetPercent)) : 0;

  const desiredTargetPercent =
    desiredTarget !== null ? roundMoney((projectedNet / desiredTarget) * 100) : null;
  const desiredTargetClampedPercent =
    desiredTargetPercent !== null ? Math.min(100, Math.max(0, desiredTargetPercent)) : 0;

  const remainingToMinimum =
    minTarget !== null ? roundMoney(Math.max(0, minTarget - projectedNet)) : null;
  const remainingToDesired =
    desiredTarget !== null ? roundMoney(Math.max(0, desiredTarget - projectedNet)) : null;

  let statusTone: TargetStatusTone = 'blue';
  let statusLabel = 'Set Monthly Target';

  if (minTarget !== null && minimumTargetPercent !== null) {
    if (minimumTargetPercent >= 100) {
      statusTone = 'green';
      statusLabel = 'Minimum Target Achieved';
    } else if (minimumTargetPercent >= 75) {
      statusTone = 'yellow';
      statusLabel = 'Approaching Minimum Target';
    } else {
      statusTone = 'red';
      statusLabel = 'Significantly Below Minimum Target';
    }
  }

  return {
    projectedNet,
    accruedToDateConfirmedPace: roundMoney(Math.max(0, params.accruedToDateConfirmedPace)),
    actualVerifiedNet: params.actualVerifiedNet,
    minimumTarget: minTarget,
    desiredTarget,
    minimumTargetPercent,
    minimumTargetClampedPercent,
    desiredTargetPercent,
    desiredTargetClampedPercent,
    remainingToMinimum,
    remainingToDesired,
    statusTone,
    statusLabel,
    periodProgressPercent: Math.min(100, Math.max(0, params.periodProgressPercent)),
  };
}

function statutoryTotal(calc: PayrollCalculationResult): number {
  return roundMoney(
    calc.statutory.employeeSsnitAmount +
      calc.statutory.tier3VoluntaryDeduction +
      calc.statutory.payeAmount
  );
}

/**
 * Generates Minimum, Likely, and Maximum scenarios strictly grounded in the Stage 3
 * payroll calculation engine without inventing overtime, attendance bonuses, or arbitrary raises.
 */
export function buildForecastScenarios(input: DashboardForecastInput, payrollMonth: string): {
  minimum: ForecastScenarioResult;
  likely: ForecastScenarioResult;
  maximum: ForecastScenarioResult;
} {
  const baseConfig = normalizeEmployerConfig(input.employerConfig);
  const overtime = input.overtimeRecords ?? [];
  const attendance = input.attendanceRecords ?? [];
  const bonuses = input.bonuses ?? [];
  const deductions = input.deductions ?? [];
  const payslips = input.payslips ?? [];

  const periodOvertime = overtime.filter((o) => o.payrollMonth === payrollMonth);
  const confirmedOvertimeOnly = overtime.filter((o) => o.confirmed);
  const unconfirmedPeriodOvertimeCount = periodOvertime.filter((o) => !o.confirmed).length;

  const periodBonuses = bonuses.filter((b) => b.payrollMonth === payrollMonth);
  const eligiblePeriodBonuses = bonuses.filter((b) => b.attendanceEligible);

  // --- A. MINIMUM (Conservative) ---
  // Confirmed salary + confirmed overtime + confirmed recurring components.
  // Excludes uncertain/variable period bonus adjustments & attendance bonuses unless fixed contract base.
  // Includes both confirmed and estimated deductions as conservative lower bound.
  const minConfig: EmployerScheduleConfig = {
    ...baseConfig,
    attendancePolicy: {
      ...baseConfig.attendancePolicy,
      attendanceBonusEnabled: false,
    },
    deductionPolicy: {
      ...baseConfig.deductionPolicy,
      includeEstimatedInPrimaryNet: true,
      includeHypotheticalInPrimaryNet: false,
    },
  };

  const minCalc = calculatePayrollForPeriod({
    payrollMonth,
    salaryHistory: input.salaryHistory,
    employerConfig: minConfig,
    department: input.department,
    employmentCategory: input.employmentCategory,
    overtimeRecords: confirmedOvertimeOnly,
    attendanceRecords: attendance,
    bonuses: [], // conservative: exclude variable period bonus adjustments
    deductions,
    payslips,
    includeHypotheticalDeductions: false,
  });

  const minAssumptions: string[] = [
    minCalc.activeStructure
      ? `Uses effective-dated basic salary (${minCalc.activeStructure.effectiveDate}) and confirmed allowances.`
      : 'No active salary structure recorded for this period yet.',
    confirmedOvertimeOnly.some((o) => o.payrollMonth === payrollMonth)
      ? `Includes ${minCalc.overtimeHoursConfirmed}h of confirmed overtime only.`
      : 'Includes GH₵0.00 overtime (no confirmed overtime recorded; overtime is never invented).',
    'Excludes variable period bonuses and unconfirmed attendance bonuses for a conservative lower bound.',
    minCalc.estimatedDeductionsTotal > 0
      ? `Includes GH₵${minCalc.estimatedDeductionsTotal.toFixed(2)} of estimated deductions alongside confirmed deductions.`
      : 'Applies confirmed statutory (SSNIT & PAYE) and confirmed non-statutory deductions.',
  ];

  // --- B. LIKELY ---
  // Confirmed salary + confirmed overtime + recorded eligible non-attendance bonuses
  // (plus attendance bonus ONLY when configured amount is known, enabled, and not disqualified).
  const likelyConfig: EmployerScheduleConfig = {
    ...baseConfig,
    attendancePolicy: {
      ...baseConfig.attendancePolicy,
      // Never assume attendance bonus without explicit configured amount
      attendanceBonusEnabled:
        baseConfig.attendancePolicy.attendanceBonusEnabled &&
        baseConfig.attendancePolicy.attendanceBonusAmount !== null,
    },
  };

  // In Likely, exclude attendance-category BonusAdjustment unless user explicitly marked eligible AND employer configured policy
  const likelyBonuses = eligiblePeriodBonuses.filter(
    (b) => b.category !== 'attendance' || baseConfig.attendancePolicy.attendanceBonusEnabled
  );

  const likelyCalc = calculatePayrollForPeriod({
    payrollMonth,
    salaryHistory: input.salaryHistory,
    employerConfig: likelyConfig,
    department: input.department,
    employmentCategory: input.employmentCategory,
    overtimeRecords: confirmedOvertimeOnly,
    attendanceRecords: attendance,
    bonuses: likelyBonuses,
    deductions,
    payslips,
    includeHypotheticalDeductions: false,
  });

  const historicalCount = payslips.length;
  const likelyAssumptions: string[] = [
    likelyCalc.activeStructure
      ? `Grounded in effective-dated salary structure (${likelyCalc.activeStructure.effectiveDate}) and employer schedule.`
      : 'Waiting for an effective-dated salary structure.',
    confirmedOvertimeOnly.some((o) => o.payrollMonth === payrollMonth)
      ? `Includes ${likelyCalc.overtimeHoursConfirmed}h confirmed overtime (excludes ${likelyCalc.unconfirmedOvertimeHours}h unconfirmed).`
      : 'Assumes zero additional overtime because no confirmed overtime is recorded.',
    likelyCalc.additionalBonusesTotal > 0
      ? `Includes GH₵${likelyCalc.additionalBonusesTotal.toFixed(2)} in eligible recorded bonuses.`
      : 'Does not assume unconfirmed bonuses or unconfigured attendance bonuses.',
    historicalCount > 0
      ? `Supported by ${historicalCount} verified historical payslip${historicalCount === 1 ? '' : 's'} in vault.`
      : 'No historical payslips uploaded yet; relies purely on active salary profile and current logs.',
  ];

  // --- C. MAXIMUM ---
  // Plausible upper bound using recorded/planned overtime (both confirmed & unconfirmed user entries)
  // and all eligible recorded bonuses, excluding estimated/hypothetical deductions.
  const promotedPlannedOvertime: OvertimeEntry[] = overtime.map((o) => ({
    ...o,
    confirmed: true,
  }));

  const maxConfig: EmployerScheduleConfig = {
    ...baseConfig,
    attendancePolicy: {
      ...baseConfig.attendancePolicy,
      attendanceBonusEnabled:
        baseConfig.attendancePolicy.attendanceBonusEnabled &&
        baseConfig.attendancePolicy.attendanceBonusAmount !== null,
    },
    deductionPolicy: {
      ...baseConfig.deductionPolicy,
      includeEstimatedInPrimaryNet: false,
      includeHypotheticalInPrimaryNet: false,
    },
  };

  const maxCalc = calculatePayrollForPeriod({
    payrollMonth,
    salaryHistory: input.salaryHistory,
    employerConfig: maxConfig,
    department: input.department,
    employmentCategory: input.employmentCategory,
    overtimeRecords: promotedPlannedOvertime,
    attendanceRecords: attendance,
    bonuses: eligiblePeriodBonuses,
    deductions,
    payslips,
    includeHypotheticalDeductions: false,
  });

  const maxAssumptions: string[] = [
    unconfirmedPeriodOvertimeCount > 0
      ? `Includes ${maxCalc.overtimeHoursConfirmed}h total overtime (${likelyCalc.overtimeHoursConfirmed}h confirmed + ${roundMoney(maxCalc.overtimeHoursConfirmed - likelyCalc.overtimeHoursConfirmed)}h planned/recorded).`
      : confirmedOvertimeOnly.some((o) => o.payrollMonth === payrollMonth)
        ? `Includes ${maxCalc.overtimeHoursConfirmed}h recorded overtime (no extra unconfirmed hours logged).`
        : 'No planned or recorded overtime entries found; zero overtime assumed.',
    periodBonuses.some((b) => !b.attendanceEligible)
      ? 'Excludes bonuses flagged as attendance-ineligible; never assumes bonuses without eligibility.'
      : maxCalc.additionalBonusesTotal > 0
        ? `Includes all eligible recorded bonuses (GH₵${maxCalc.additionalBonusesTotal.toFixed(2)}).`
        : 'No unconfirmed or eligible extra bonuses configured.',
    'Includes confirmed statutory and confirmed non-statutory deductions only (excludes optional/estimated deductions).',
  ];

  return {
    minimum: {
      id: 'minimum',
      label: 'Minimum',
      description: 'Conservative projection using confirmed earnings and confirmed + estimated deductions.',
      projectedNet: minCalc.estimatedNetSalary,
      projectedGross: minCalc.grossEarnings,
      overtimeIncluded: minCalc.overtimeEarnings,
      bonusesIncluded: roundMoney(minCalc.recurringBonuses + minCalc.additionalBonusesTotal),
      statutoryDeductions: statutoryTotal(minCalc),
      otherDeductions: minCalc.otherDeductionsApplied,
      assumptions: minAssumptions,
      calculation: minCalc,
    },
    likely: {
      id: 'likely',
      label: 'Likely',
      description: 'Primary projection from confirmed payroll records and verified policy eligibility.',
      projectedNet: likelyCalc.estimatedNetSalary,
      projectedGross: likelyCalc.grossEarnings,
      overtimeIncluded: likelyCalc.overtimeEarnings,
      bonusesIncluded: roundMoney(likelyCalc.recurringBonuses + likelyCalc.additionalBonusesTotal),
      statutoryDeductions: statutoryTotal(likelyCalc),
      otherDeductions: likelyCalc.otherDeductionsApplied,
      assumptions: likelyAssumptions,
      calculation: likelyCalc,
    },
    maximum: {
      id: 'maximum',
      label: 'Maximum',
      description: 'Upper projection incorporating recorded/planned overtime and eligible bonuses.',
      projectedNet: maxCalc.estimatedNetSalary,
      projectedGross: maxCalc.grossEarnings,
      overtimeIncluded: maxCalc.overtimeEarnings,
      bonusesIncluded: roundMoney(maxCalc.recurringBonuses + maxCalc.additionalBonusesTotal),
      statutoryDeductions: statutoryTotal(maxCalc),
      otherDeductions: maxCalc.otherDeductionsApplied,
      assumptions: maxAssumptions,
      calculation: maxCalc,
    },
  };
}

/**
 * Compares a verified uploaded payslip against the preserved forecast snapshot (if saved)
 * or the period's baseline payroll engine projection without altering prior snapshots.
 */
export function compareForecastVsActual(params: {
  payslip: PayslipRecord;
  forecastSnapshots?: ForecastSnapshotRecord[];
  salaryHistory: SalaryStructureRecord[];
  employerConfig?: Partial<EmployerScheduleConfig> | null;
  overtimeRecords?: OvertimeEntry[];
  attendanceRecords?: AttendanceOrLeaveRecord[];
  bonuses?: BonusAdjustment[];
  deductions?: DeductionAdjustment[];
}): ForecastVsActualComparison {
  const { payslip } = params;
  const actual = payslip.verifiedData;
  const month = actual.payPeriodMonth;

  // Prefer the oldest snapshot captured at/before payslip creation so earlier forecasts aren't lost;
  // reverse first so same-millisecond snapshots keep original creation order (oldest first).
  const monthSnapshots = [...(params.forecastSnapshots ?? [])]
    .reverse()
    .filter((s) => s.payrollMonth === month)
    .sort((a, b) => a.capturedAt.localeCompare(b.capturedAt));

  const priorSnapshot =
    monthSnapshots.find((s) => s.capturedAt <= payslip.createdAt) ?? monthSnapshots[0] ?? null;

  const baselineCalc = calculatePayrollForPeriod({
    payrollMonth: month,
    salaryHistory: params.salaryHistory,
    employerConfig: params.employerConfig,
    overtimeRecords: params.overtimeRecords,
    attendanceRecords: params.attendanceRecords,
    bonuses: params.bonuses,
    deductions: params.deductions,
    payslips: [payslip],
  });

  const forecastNet = priorSnapshot
    ? priorSnapshot.likelyNet
    : payslip.forecastedNetReference ?? baselineCalc.estimatedNetSalary;

  const forecastGross = priorSnapshot ? priorSnapshot.likelyGross : baselineCalc.grossEarnings;
  const forecastOvertime = priorSnapshot
    ? priorSnapshot.likelyOvertime
    : baselineCalc.overtimeEarnings;
  const forecastBonuses = priorSnapshot
    ? priorSnapshot.likelyBonuses
    : roundMoney(baselineCalc.recurringBonuses + baselineCalc.additionalBonusesTotal);
  const forecastStatutory = priorSnapshot
    ? priorSnapshot.likelyStatutoryTotal
    : statutoryTotal(baselineCalc);
  const forecastOtherDeductions = priorSnapshot
    ? priorSnapshot.likelyOtherDeductions
    : baselineCalc.otherDeductionsApplied;

  const actualStatutory = roundMoney(actual.ssnitDeduction + actual.payeDeduction);
  const netDifference = roundMoney(actual.netSalary - forecastNet);
  const grossDifference = roundMoney(actual.grossSalary - forecastGross);
  const overtimeDifference = roundMoney(actual.overtimeEarnings - forecastOvertime);
  const bonusesDifference = roundMoney(actual.bonusesTotal - forecastBonuses);
  const statutoryDifference = roundMoney(actualStatutory - forecastStatutory);
  const otherDeductionsDifference = roundMoney(actual.otherDeductions - forecastOtherDeductions);

  const explanations: string[] = [];
  if (Math.abs(overtimeDifference) >= 1) {
    explanations.push(
      overtimeDifference > 0
        ? `Overtime earnings were GH₵${overtimeDifference.toFixed(2)} higher than forecast.`
        : `Overtime earnings were GH₵${Math.abs(overtimeDifference).toFixed(2)} lower than forecast.`
    );
  }
  if (Math.abs(bonusesDifference) >= 1) {
    explanations.push(
      bonusesDifference > 0
        ? `Bonus earnings were GH₵${bonusesDifference.toFixed(2)} higher than forecast.`
        : `Bonus earnings were GH₵${Math.abs(bonusesDifference).toFixed(2)} lower than forecast.`
    );
  }
  if (Math.abs(statutoryDifference) >= 1) {
    explanations.push(
      statutoryDifference > 0
        ? `Statutory SSNIT & PAYE deductions were GH₵${statutoryDifference.toFixed(2)} higher than forecast.`
        : `Statutory SSNIT & PAYE deductions were GH₵${Math.abs(statutoryDifference).toFixed(2)} lower than forecast.`
    );
  }
  if (Math.abs(otherDeductionsDifference) >= 1) {
    explanations.push(
      otherDeductionsDifference > 0
        ? `Other deductions were GH₵${otherDeductionsDifference.toFixed(2)} higher than forecast.`
        : `Other deductions were GH₵${Math.abs(otherDeductionsDifference).toFixed(2)} lower than forecast.`
    );
  }

  const baseAndAllowanceDiff = roundMoney(
    grossDifference - overtimeDifference - bonusesDifference
  );
  if (Math.abs(baseAndAllowanceDiff) >= 1) {
    explanations.push(
      baseAndAllowanceDiff > 0
        ? `Basic salary & allowances were GH₵${baseAndAllowanceDiff.toFixed(2)} higher than expected.`
        : `Basic salary & allowances were GH₵${Math.abs(baseAndAllowanceDiff).toFixed(2)} lower than expected.`
    );
  }

  if (explanations.length === 0) {
    explanations.push(
      Math.abs(netDifference) < 1
        ? 'Actual payslip matched the forecasted net salary within GH₵1.00.'
        : `Net difference of GH₵${Math.abs(netDifference).toFixed(2)} reflects minor rounding or payslip line grouping.`
    );
  }

  return {
    payslipId: payslip.id,
    payPeriodMonth: month,
    payPeriodLabel: actual.payPeriodLabel || month,
    source: priorSnapshot ? 'saved_snapshot' : 'baseline_structure',
    snapshotCapturedAt: priorSnapshot?.capturedAt ?? null,
    forecastNet,
    actualNet: actual.netSalary,
    netDifference,
    forecastGross,
    actualGross: actual.grossSalary,
    grossDifference,
    forecastOvertime,
    actualOvertime: actual.overtimeEarnings,
    overtimeDifference,
    forecastBonuses,
    actualBonuses: actual.bonusesTotal,
    bonusesDifference,
    forecastStatutory,
    actualStatutory,
    statutoryDifference,
    forecastOtherDeductions,
    actualOtherDeductions: actual.otherDeductions,
    otherDeductionsDifference,
    explanations,
  };
}

/**
 * Aggregates verified historical payslips and preserved forecast snapshots for visual analytics.
 * Never fabricates sample data when payslips are absent.
 */
export function buildHistoricalAnalytics(params: {
  payslips: PayslipRecord[];
  forecastSnapshots?: ForecastSnapshotRecord[];
  range?: 'all' | '3m' | '6m' | 'year';
  yearFilter?: string;
}): HistoricalAnalyticsSummary {
  const sorted = [...params.payslips].sort((a, b) =>
    a.verifiedData.payPeriodMonth.localeCompare(b.verifiedData.payPeriodMonth)
  );

  const availableYears = Array.from(
    new Set(sorted.map((p) => p.verifiedData.payPeriodMonth.slice(0, 4)))
  ).sort((a, b) => b.localeCompare(a));

  let filtered = sorted;
  if (params.range === 'year' && params.yearFilter) {
    filtered = sorted.filter((p) => p.verifiedData.payPeriodMonth.startsWith(`${params.yearFilter}-`));
  } else if (params.range === '3m') {
    filtered = sorted.slice(-3);
  } else if (params.range === '6m') {
    filtered = sorted.slice(-6);
  }

  const snapshots = [...(params.forecastSnapshots ?? [])].reverse();
  const points: HistoricalAnalyticsPoint[] = filtered.map((p) => {
    const d = p.verifiedData;
    const monthSnaps = snapshots
      .filter((s) => s.payrollMonth === d.payPeriodMonth)
      .sort((a, b) => a.capturedAt.localeCompare(b.capturedAt));
    const priorSnap =
      monthSnaps.find((s) => s.capturedAt <= p.createdAt) ?? monthSnaps[0] ?? null;

    const forecastedNet = priorSnap ? priorSnap.likelyNet : p.forecastedNetReference;
    const forecastVariance =
      forecastedNet !== null ? roundMoney(d.netSalary - forecastedNet) : null;
    const totalDeductions = roundMoney(d.ssnitDeduction + d.payeDeduction + d.otherDeductions);

    return {
      payslipId: p.id,
      payPeriodMonth: d.payPeriodMonth,
      payPeriodLabel: d.payPeriodLabel || d.payPeriodMonth,
      basicSalary: d.basicSalary,
      allowancesTotal: d.allowancesTotal,
      bonusesTotal: d.bonusesTotal,
      overtimeEarnings: d.overtimeEarnings,
      grossSalary: d.grossSalary,
      ssnitDeduction: d.ssnitDeduction,
      payeDeduction: d.payeDeduction,
      otherDeductions: d.otherDeductions,
      totalDeductions,
      netSalary: d.netSalary,
      forecastedNet,
      forecastVariance,
    };
  });

  if (points.length === 0) {
    return {
      hasData: false,
      points: [],
      availableYears,
      averageGross: 0,
      averageNet: 0,
      totalOvertimeEarnings: 0,
      totalBonusEarnings: 0,
      totalPaye: 0,
      totalSsnit: 0,
      totalOtherDeductions: 0,
      averageForecastAccuracyGap: null,
    };
  }

  const count = points.length;
  const averageGross = roundMoney(points.reduce((s, p) => s + p.grossSalary, 0) / count);
  const averageNet = roundMoney(points.reduce((s, p) => s + p.netSalary, 0) / count);
  const totalOvertimeEarnings = roundMoney(points.reduce((s, p) => s + p.overtimeEarnings, 0));
  const totalBonusEarnings = roundMoney(points.reduce((s, p) => s + p.bonusesTotal, 0));
  const totalPaye = roundMoney(points.reduce((s, p) => s + p.payeDeduction, 0));
  const totalSsnit = roundMoney(points.reduce((s, p) => s + p.ssnitDeduction, 0));
  const totalOtherDeductions = roundMoney(points.reduce((s, p) => s + p.otherDeductions, 0));

  const withForecast = points.filter((p) => p.forecastVariance !== null);
  const averageForecastAccuracyGap =
    withForecast.length > 0
      ? roundMoney(
          withForecast.reduce((s, p) => s + Math.abs(p.forecastVariance ?? 0), 0) /
            withForecast.length
        )
      : null;

  return {
    hasData: true,
    points,
    availableYears,
    averageGross,
    averageNet,
    totalOvertimeEarnings,
    totalBonusEarnings,
    totalPaye,
    totalSsnit,
    totalOtherDeductions,
    averageForecastAccuracyGap,
  };
}

/**
 * Generates the complete Stage 4 Dashboard & Forecast report.
 */
export function buildDashboardForecastReport(
  input: DashboardForecastInput
): DashboardForecastReport {
  const referenceDate = input.referenceDate ?? new Date();
  const payrollMonth =
    input.payrollMonthOverride ?? resolveActivePayrollMonth(referenceDate, input.employerConfig);
  const progress = computePeriodProgress(payrollMonth, input.employerConfig, referenceDate);
  const scenarios = buildForecastScenarios(input, payrollMonth);

  const likelyCalc = scenarios.likely.calculation;
  const minCalc = scenarios.minimum.calculation;
  const maxCalc = scenarios.maximum.calculation;
  const config = likelyCalc.configUsed;

  const matchedSlip = (input.payslips ?? []).find(
    (p) => p.verifiedData.payPeriodMonth === payrollMonth
  );
  const actualVerifiedNet = matchedSlip ? matchedSlip.verifiedData.netSalary : null;

  // Strictly confirmed projection (zero estimated, zero hypothetical, zero variable bonuses)
  const confirmedOnlyCalc = calculatePayrollForPeriod({
    payrollMonth,
    salaryHistory: input.salaryHistory,
    employerConfig: {
      ...config,
      attendancePolicy: {
        ...config.attendancePolicy,
        attendanceBonusEnabled: false,
      },
      deductionPolicy: {
        ...config.deductionPolicy,
        includeEstimatedInPrimaryNet: false,
        includeHypotheticalInPrimaryNet: false,
      },
    },
    department: input.department,
    employmentCategory: input.employmentCategory,
    overtimeRecords: (input.overtimeRecords ?? []).filter((o) => o.confirmed),
    attendanceRecords: input.attendanceRecords,
    bonuses: [],
    deductions: input.deductions,
    payslips: input.payslips,
    includeHypotheticalDeductions: false,
  });

  // Accrued-to-date confirmed pace reflects elapsed days of the payroll cycle
  const paceRatio = progress.progressPercent / 100;
  const accruedToDateConfirmedPace = roundMoney(confirmedOnlyCalc.estimatedNetSalary * paceRatio);

  const doughnut = computeTargetDoughnutMetrics({
    projectedNet: scenarios.likely.projectedNet,
    accruedToDateConfirmedPace,
    actualVerifiedNet,
    minimumTarget: input.targets?.minimumNetTarget ?? null,
    desiredTarget: input.targets?.desiredNetTarget ?? null,
    periodProgressPercent: progress.progressPercent,
  });

  const earningsDistinction: EarningsDistinctionSummary = {
    hasVerifiedPayslip: Boolean(matchedSlip),
    actualVerifiedNet,
    accruedToDateConfirmedPace,
    confirmedProjectedNet: confirmedOnlyCalc.estimatedNetSalary,
    estimatedDeductionsImpact: roundMoney(minCalc.estimatedDeductionsTotal),
    hypotheticalDeductionsImpact: roundMoney(likelyCalc.hypotheticalDeductionsTotal),
    unconfirmedOvertimePotential: roundMoney(
      Math.max(0, maxCalc.overtimeEarnings - likelyCalc.overtimeEarnings)
    ),
    projectedNet: scenarios.likely.projectedNet,
  };

  // Transparent Stage 4 Warnings
  const warnings = [...likelyCalc.warnings];
  const deptSchedule = resolveDepartmentSchedule(
    config,
    input.department ?? likelyCalc.activeStructure?.department ?? '',
    input.employmentCategory ?? likelyCalc.activeStructure?.employmentCategory ?? ''
  );

  const periodOvertime = (input.overtimeRecords ?? []).filter(
    (o) => o.payrollMonth === payrollMonth
  );
  if (likelyCalc.activeStructure && periodOvertime.length === 0) {
    warnings.push(
      `No overtime hours recorded for ${payrollMonth}. Forecasts assume GH₵0.00 overtime unless you log hours.`
    );
  }

  const periodBonuses = (input.bonuses ?? []).filter((b) => b.payrollMonth === payrollMonth);
  if (periodBonuses.some((b) => !b.attendanceEligible)) {
    warnings.push(
      'One or more bonuses lack confirmed attendance eligibility and are excluded from Likely earnings.'
    );
  }
  if (
    !config.attendancePolicy.attendanceBonusEnabled &&
    !periodBonuses.some((b) => b.category === 'attendance') &&
    deptSchedule
  ) {
    warnings.push(
      'Attendance bonus policy is not confirmed in Employer Configuration and is not assumed in forecasts.'
    );
  }

  if (config.statutoryConfig.useOfficialGhanaStatutoryEngine) {
    warnings.push(
      `Statutory SSNIT & PAYE (${likelyCalc.statutory.ruleSetLabel}) are calculated estimates until verified against your official payslip.`
    );
  }

  if (!input.targets?.minimumNetTarget) {
    warnings.push('Set a Minimum Net Target to track target percentage and shortfall on your dashboard.');
  }

  const latestSlip = matchedSlip ?? (input.payslips ?? [])[0] ?? null;
  const latestActualComparison = latestSlip
    ? compareForecastVsActual({
        payslip: latestSlip,
        forecastSnapshots: input.forecastSnapshots,
        salaryHistory: input.salaryHistory,
        employerConfig: input.employerConfig,
        overtimeRecords: input.overtimeRecords,
        attendanceRecords: input.attendanceRecords,
        bonuses: input.bonuses,
        deductions: input.deductions,
      })
    : null;

  return {
    payrollMonth,
    progress,
    scenarios,
    doughnut,
    earningsDistinction,
    warnings: Array.from(new Set(warnings)),
    latestActualComparison,
    lastUpdatedAt: input.lastUpdatedAt ?? null,
  };
}
