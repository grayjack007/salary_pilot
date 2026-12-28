import {
  getEffectiveSalaryStructure,
  resolveComponentAmount,
  roundMoney,
} from '../salary/salaryService';
import type {
  AttendanceOrLeaveRecord,
  BonusAdjustment,
  DeductionAdjustment,
  EmployerScheduleConfig,
  OvertimeDayCategory,
  OvertimeEntry,
  PayslipRecord,
  SalaryStructureRecord,
} from '../types/domain';
import {
  normalizeEmployerConfig,
  resolveDepartmentSchedule,
  type NormalizedEmployerConfig,
} from './employerConfig';
import {
  calculateGhanaStatutoryDeductions,
  type StatutoryDeductionResult,
} from './ghanaStatutory';

export interface PayrollPeriodWindow {
  payrollMonth: string; // YYYY-MM
  startDateIso: string;
  endDateIso: string;
  label: string;
  totalCalendarDays: number;
  weekdaysInPeriod: number;
}

export interface SalaryProrationSegment {
  structureId: string;
  effectiveFrom: string;
  segmentStart: string;
  segmentEnd: string;
  calendarDays: number;
  weight: number;
  fullBasicSalary: number;
  proratedBasicSalary: number;
  proratedPositionAllowance: number;
  proratedOtherAllowances: number;
  proratedRecurringBonuses: number;
  proratedSpecialEarnings: number;
  proratedRecurringDeductions: number;
}

export interface TransparencyLineItem {
  id: string;
  section:
    | 'starting_salary'
    | 'attendance_leave'
    | 'overtime'
    | 'bonus'
    | 'statutory'
    | 'deduction';
  label: string;
  formula: string;
  amount: number; // positive for earnings/credits, positive magnitude for deductions (contextualized by section)
  certainty?: 'confirmed' | 'estimated' | 'hypothetical' | 'informational';
  notes?: string;
}

export interface AnnualLeaveBalanceSummary {
  year: number;
  entitlementDays: number;
  carriedOverDays: number;
  consumedDaysInYear: number;
  consumedDaysInPeriod: number;
  remainingDays: number;
}

export interface PayrollCalculationInput {
  payrollMonth: string; // YYYY-MM
  salaryHistory: SalaryStructureRecord[];
  employerConfig?: Partial<EmployerScheduleConfig> | null;
  department?: string;
  employmentCategory?: string;
  overtimeRecords?: OvertimeEntry[];
  attendanceRecords?: AttendanceOrLeaveRecord[];
  bonuses?: BonusAdjustment[];
  deductions?: DeductionAdjustment[];
  payslips?: PayslipRecord[];
  /**
   * Optional override for standard working days in the period.
   * When omitted, uses weekdays in the configured payroll period (or department policy).
   */
  standardWorkingDaysOverride?: number | null;
  paymentDateIsoOverride?: string | null;
  includeHypotheticalDeductions?: boolean;
}

export interface PayrollCalculationResult {
  period: PayrollPeriodWindow;
  configUsed: NormalizedEmployerConfig;
  activeStructure: SalaryStructureRecord | null;
  prorationSegments: SalaryProrationSegment[];
  standardWorkingDays: number;
  standardDailyHours: number;
  hourlyBasicRate: number;
  dailyBasicRate: number;

  // Earnings breakdown
  earnedBasicSalary: number;
  positionAllowance: number;
  otherAllowances: number;
  recurringBonuses: number;
  specialEarnings: number;
  overtimeHoursConfirmed: number;
  overtimeEarnings: number;
  unconfirmedOvertimeHours: number;
  additionalBonusesTotal: number;
  grossEarnings: number;

  // Attendance & leave summary
  annualLeaveBalance: AnnualLeaveBalanceSummary;
  unpaidLeaveDeduction: number;
  unauthorizedAbsenceCount: number;

  // Statutory & other deductions
  statutory: StatutoryDeductionResult;
  recurringDeductionsTotal: number;
  confirmedDeductionsTotal: number;
  estimatedDeductionsTotal: number;
  hypotheticalDeductionsTotal: number;
  warningLettersRecordedCount: number;
  otherDeductionsApplied: number;
  totalDeductionsApplied: number;

  // Final Net
  estimatedNetSalary: number;
  netWithHypotheticalAdjustments: number;

  // Payslip actual vs calculated comparison (if a verified payslip exists for payrollMonth)
  matchedPayslipComparison: {
    payslipId: string;
    actualGross: number;
    actualSsnit: number;
    actualPaye: number;
    actualOtherDeductions: number;
    actualNet: number;
    ssnitDifference: number;
    payeDifference: number;
    netDifference: number;
  } | null;

  // Complete transparency
  lineItems: TransparencyLineItem[];
  warnings: string[];
}

function makeIsoDate(year: number, monthIndex0: number, day: number): string {
  // Clamp day to last day of target month cleanly (e.g., Feb 28/29 or Apr 30)
  const lastDay = new Date(Date.UTC(year, monthIndex0 + 1, 0)).getUTCDate();
  const clampedDay = Math.min(Math.max(1, day), lastDay);
  const dt = new Date(Date.UTC(year, monthIndex0, clampedDay));
  return dt.toISOString().slice(0, 10);
}

function parseIsoUtc(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function addDaysUtc(iso: string, days: number): string {
  const dt = parseIsoUtc(iso);
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

function diffCalendarDaysInclusive(startIso: string, endIso: string): number {
  const start = parseIsoUtc(startIso).getTime();
  const end = parseIsoUtc(endIso).getTime();
  if (end < start) return 0;
  return Math.round((end - start) / 86_400_000) + 1;
}

function countWeekdaysInclusive(startIso: string, endIso: string): number {
  const start = parseIsoUtc(startIso);
  const end = parseIsoUtc(endIso);
  let count = 0;
  const cursor = new Date(start.getTime());
  while (cursor.getTime() <= end.getTime()) {
    const dow = cursor.getUTCDay();
    if (dow >= 1 && dow <= 5) {
      count += 1;
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }
  return count;
}

export function resolvePayrollPeriodWindow(
  payrollMonth: string,
  startDay: number = 25,
  endDay: number = 24
): PayrollPeriodWindow {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(payrollMonth)) {
    throw new Error('Payroll month must be in YYYY-MM format.');
  }
  const [year, month1] = payrollMonth.split('-').map(Number);
  const month0 = month1 - 1;

  const startDateIso =
    startDay > endDay
      ? makeIsoDate(year, month0 - 1, startDay)
      : makeIsoDate(year, month0, startDay);
  const endDateIso = makeIsoDate(year, month0, endDay);

  const totalCalendarDays = diffCalendarDaysInclusive(startDateIso, endDateIso);
  const weekdaysInPeriod = Math.max(1, countWeekdaysInclusive(startDateIso, endDateIso));

  const fmt = new Intl.DateTimeFormat('en-GH', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
  const label = `${fmt.format(parseIsoUtc(startDateIso))} – ${fmt.format(parseIsoUtc(endDateIso))}`;

  return {
    payrollMonth,
    startDateIso,
    endDateIso,
    label,
    totalCalendarDays,
    weekdaysInPeriod,
  };
}

function buildProrationSegments(
  salaryHistory: SalaryStructureRecord[],
  period: PayrollPeriodWindow
): SalaryProrationSegment[] {
  const { chronological } = getEffectiveSalaryStructure(salaryHistory, period.endDateIso);
  if (chronological.length === 0) return [];

  // Identify boundary start dates inside [period.startDateIso, period.endDateIso]
  const baseBeforeOrAtStart = [...chronological]
    .filter((s) => s.effectiveDate <= period.startDateIso)
    .pop();

  const changesInsidePeriod = chronological.filter(
    (s) => s.effectiveDate > period.startDateIso && s.effectiveDate <= period.endDateIso
  );

  const boundaries: Array<{ start: string; structure: SalaryStructureRecord }> = [];
  if (baseBeforeOrAtStart) {
    boundaries.push({ start: period.startDateIso, structure: baseBeforeOrAtStart });
  }
  for (const chg of changesInsidePeriod) {
    boundaries.push({ start: chg.effectiveDate, structure: chg });
  }

  if (boundaries.length === 0) {
    return [];
  }

  const segments: SalaryProrationSegment[] = [];
  for (let i = 0; i < boundaries.length; i++) {
    const current = boundaries[i];
    const nextStart = boundaries[i + 1]?.start;
    const segEnd = nextStart ? addDaysUtc(nextStart, -1) : period.endDateIso;
    const days = diffCalendarDaysInclusive(current.start, segEnd);
    if (days <= 0) continue;

    const weight = days / period.totalCalendarDays;
    const s = current.structure;

    const fullOtherAllowances = s.otherAllowances.reduce(
      (acc, item) => acc + resolveComponentAmount(item, s.basicSalary, s.basicSalary + s.positionAllowance),
      0
    );
    const fullRecurringBonuses = s.bonuses.reduce(
      (acc, item) =>
        acc +
        resolveComponentAmount(
          item,
          s.basicSalary,
          s.basicSalary + s.positionAllowance + fullOtherAllowances
        ),
      0
    );
    const fullSpecialEarnings = s.specialEarnings.reduce(
      (acc, item) =>
        acc +
        resolveComponentAmount(
          item,
          s.basicSalary,
          s.basicSalary + s.positionAllowance + fullOtherAllowances + fullRecurringBonuses
        ),
      0
    );
    const fullGrossEst =
      s.basicSalary +
      s.positionAllowance +
      fullOtherAllowances +
      fullRecurringBonuses +
      fullSpecialEarnings;
    const fullRecurringDeductions = s.deductions.reduce(
      (acc, item) => acc + resolveComponentAmount(item, s.basicSalary, fullGrossEst),
      0
    );

    segments.push({
      structureId: s.id,
      effectiveFrom: s.effectiveDate,
      segmentStart: current.start,
      segmentEnd: segEnd,
      calendarDays: days,
      weight,
      fullBasicSalary: roundMoney(s.basicSalary),
      proratedBasicSalary: roundMoney(s.basicSalary * weight),
      proratedPositionAllowance: roundMoney(s.positionAllowance * weight),
      proratedOtherAllowances: roundMoney(fullOtherAllowances * weight),
      proratedRecurringBonuses: roundMoney(fullRecurringBonuses * weight),
      proratedSpecialEarnings: roundMoney(fullSpecialEarnings * weight),
      proratedRecurringDeductions: roundMoney(fullRecurringDeductions * weight),
    });
  }

  return segments;
}

export function getOvertimeMultiplier(
  category: OvertimeDayCategory,
  config: NormalizedEmployerConfig,
  override?: number | null
): number {
  if (typeof override === 'number' && Number.isFinite(override) && override > 0) {
    return override;
  }
  return config.overtimeMultipliers[category];
}

export function calculatePayrollForPeriod(
  input: PayrollCalculationInput
): PayrollCalculationResult {
  const config = normalizeEmployerConfig(input.employerConfig);
  const period = resolvePayrollPeriodWindow(
    input.payrollMonth,
    config.payrollPeriodStartDay,
    config.payrollPeriodEndDay
  );

  const warnings: string[] = [];
  const lineItems: TransparencyLineItem[] = [];

  const segments = buildProrationSegments(input.salaryHistory, period);
  const { active: activeStructure } = getEffectiveSalaryStructure(
    input.salaryHistory,
    period.endDateIso
  );

  const deptName = input.department ?? activeStructure?.department ?? '';
  const empCat = input.employmentCategory ?? activeStructure?.employmentCategory ?? '';
  const deptSchedule = resolveDepartmentSchedule(config, deptName, empCat);

  const standardWorkingDays = Math.max(
    1,
    input.standardWorkingDaysOverride && input.standardWorkingDaysOverride > 0
      ? input.standardWorkingDaysOverride
      : period.weekdaysInPeriod
  );
  const standardDailyHours = Math.max(1, config.standardDailyHours);

  if (segments.length === 0) {
    warnings.push(
      `No salary structure is effective during ${period.label}. Add an effective-dated salary structure to compute earnings.`
    );
  }

  if (deptSchedule && deptSchedule.scheduledHoursPerDay > standardDailyHours && !deptSchedule.scheduledExtraHoursAsOvertimeConfirmed) {
    warnings.push(
      `${deptSchedule.departmentName} (${deptSchedule.shiftStartTime}–${deptSchedule.shiftEndTime}) scheduled hours beyond ${standardDailyHours}h/day are not counted as overtime until confirmed in Employer Configuration.`
    );
  }

  // 1. Prorated Starting Salary Components
  const earnedBasicBeforeAbsence = roundMoney(
    segments.reduce((sum, seg) => sum + seg.proratedBasicSalary, 0)
  );
  const positionAllowance = roundMoney(
    segments.reduce((sum, seg) => sum + seg.proratedPositionAllowance, 0)
  );
  const otherAllowances = roundMoney(
    segments.reduce((sum, seg) => sum + seg.proratedOtherAllowances, 0)
  );
  const recurringBonuses = roundMoney(
    segments.reduce((sum, seg) => sum + seg.proratedRecurringBonuses, 0)
  );
  const specialEarnings = roundMoney(
    segments.reduce((sum, seg) => sum + seg.proratedSpecialEarnings, 0)
  );
  const recurringDeductionsTotal = roundMoney(
    segments.reduce((sum, seg) => sum + seg.proratedRecurringDeductions, 0)
  );

  for (const seg of segments) {
    lineItems.push({
      id: `seg-${seg.structureId}-${seg.segmentStart}`,
      section: 'starting_salary',
      label:
        segments.length > 1
          ? `Earned Basic (${seg.segmentStart} to ${seg.segmentEnd})`
          : 'Earned Basic Salary',
      formula:
        segments.length > 1
          ? `GH₵${seg.fullBasicSalary.toFixed(2)} × (${seg.calendarDays}/${period.totalCalendarDays} days)`
          : `100% of effective monthly basic`,
      amount: seg.proratedBasicSalary,
      certainty: 'confirmed',
    });
  }

  if (positionAllowance > 0) {
    lineItems.push({
      id: 'pos-allowance',
      section: 'starting_salary',
      label: 'Position Allowance',
      formula: segments.length > 1 ? 'Prorated across effective salary segments' : 'Fixed monthly allowance',
      amount: positionAllowance,
      certainty: 'confirmed',
    });
  }
  if (otherAllowances > 0) {
    lineItems.push({
      id: 'other-allowances',
      section: 'starting_salary',
      label: 'Other Recurring Allowances',
      formula: 'Sum of active salary structure allowances',
      amount: otherAllowances,
      certainty: 'confirmed',
    });
  }
  if (specialEarnings > 0) {
    lineItems.push({
      id: 'special-earnings',
      section: 'starting_salary',
      label: 'Special Earnings',
      formula: 'Sum of active salary structure special earnings',
      amount: specialEarnings,
      certainty: 'confirmed',
    });
  }

  const effectiveBasicForRates =
    activeStructure?.basicSalary ?? earnedBasicBeforeAbsence;
  const dailyBasicRate =
    effectiveBasicForRates > 0 ? roundMoney(effectiveBasicForRates / standardWorkingDays) : 0;
  const hourlyBasicRate =
    effectiveBasicForRates > 0
      ? roundMoney(effectiveBasicForRates / standardWorkingDays / standardDailyHours)
      : 0;

  // 2. Attendance & Leave Calculations
  const allAttendance = input.attendanceRecords ?? [];
  const periodAttendance = allAttendance.filter((r) => r.payrollMonth === input.payrollMonth);
  const targetYear = Number(input.payrollMonth.slice(0, 4));

  let consumedAnnualYear = 0;
  let consumedAnnualPeriod = 0;
  for (const rec of allAttendance) {
    if (rec.kind !== 'leave') continue;
    const isAnnualType =
      rec.leaveType === 'annual' ||
      rec.leaveType === 'hourly_annual' ||
      rec.leaveType === 'half_day_annual';
    if (!isAnnualType) continue;

    const daysEquivalent =
      rec.leaveType === 'hourly_annual'
        ? rec.durationHours / standardDailyHours
        : rec.leaveType === 'half_day_annual'
          ? 0.5
          : rec.durationDays;

    if (rec.payrollMonth.startsWith(`${targetYear}-`)) {
      consumedAnnualYear = roundMoney(consumedAnnualYear + daysEquivalent);
    }
    if (rec.payrollMonth === input.payrollMonth) {
      consumedAnnualPeriod = roundMoney(consumedAnnualPeriod + daysEquivalent);
    }
  }

  const annualLeaveBalance: AnnualLeaveBalanceSummary = {
    year: targetYear,
    entitlementDays: config.leavePolicy.annualLeaveEntitlementDays,
    carriedOverDays: config.leavePolicy.annualLeaveCarriedOverDays,
    consumedDaysInYear: consumedAnnualYear,
    consumedDaysInPeriod: consumedAnnualPeriod,
    remainingDays: roundMoney(
      config.leavePolicy.annualLeaveEntitlementDays +
        config.leavePolicy.annualLeaveCarriedOverDays -
        consumedAnnualYear
    ),
  };

  if (annualLeaveBalance.remainingDays < 0) {
    warnings.push(
      `Annual leave balance is exceeded by ${Math.abs(annualLeaveBalance.remainingDays)} day(s). Confirm HR treatment for excess leave.`
    );
  }

  let unpaidLeaveDeduction = 0;
  let unauthorizedAbsenceCount = 0;

  for (const rec of periodAttendance) {
    if (rec.kind === 'leave') {
      if (rec.leaveType === 'unauthorized_absence') {
        unauthorizedAbsenceCount += 1;
      }

      let isUnpaid = false;
      if (rec.leaveType === 'annual') {
        isUnpaid = !config.leavePolicy.annualLeavePaid;
      } else if (rec.leaveType === 'sick') {
        isUnpaid = !config.leavePolicy.sickLeavePaid;
      } else if (rec.leaveType === 'casual') {
        isUnpaid = !config.leavePolicy.casualLeavePaid;
      } else if (rec.leaveType === 'unauthorized_absence') {
        isUnpaid = !config.leavePolicy.unauthorizedAbsencePaid;
      } else if (
        rec.leaveType === 'hourly_annual' ||
        rec.leaveType === 'half_day_annual'
      ) {
        isUnpaid =
          !rec.approved ||
          config.leavePolicy.approvedHourlyAndHalfDayTreatment === 'unpaid_deduction';
      }

      if (isUnpaid) {
        const hoursUnpaid =
          rec.leaveType === 'hourly_annual'
            ? rec.durationHours
            : rec.leaveType === 'half_day_annual'
              ? standardDailyHours * 0.5
              : rec.durationDays * standardDailyHours;
        const deduction = roundMoney(hoursUnpaid * hourlyBasicRate);
        unpaidLeaveDeduction = roundMoney(unpaidLeaveDeduction + deduction);
        lineItems.push({
          id: `leave-unpaid-${rec.id}`,
          section: 'attendance_leave',
          label: `Unpaid Leave (${rec.leaveType?.replace(/_/g, ' ')})`,
          formula: `${hoursUnpaid}h × GH₵${hourlyBasicRate.toFixed(2)}/hr`,
          amount: deduction,
          certainty: 'confirmed',
          notes: rec.notes || undefined,
        });
      } else {
        lineItems.push({
          id: `leave-paid-${rec.id}`,
          section: 'attendance_leave',
          label: `Paid Leave (${rec.leaveType?.replace(/_/g, ' ')})`,
          formula:
            rec.leaveType === 'hourly_annual' || rec.leaveType === 'half_day_annual'
              ? `Consumes ${roundMoney(rec.durationHours / standardDailyHours || 0.5)} annual leave day(s); no salary deduction`
              : `${rec.durationDays} paid day(s); no salary deduction`,
          amount: 0,
          certainty: 'informational',
          notes: rec.notes || undefined,
        });
      }
    } else if (rec.kind === 'attendance') {
      if (rec.attendanceType === 'missed_hours' && config.attendancePolicy.deductUnapprovedMissedHours && !rec.approved) {
        const deduction = roundMoney(rec.durationHours * hourlyBasicRate);
        unpaidLeaveDeduction = roundMoney(unpaidLeaveDeduction + deduction);
        lineItems.push({
          id: `att-missed-${rec.id}`,
          section: 'attendance_leave',
          label: 'Unapproved Missed Working Hours',
          formula: `${rec.durationHours}h × GH₵${hourlyBasicRate.toFixed(2)}/hr`,
          amount: deduction,
          certainty: 'confirmed',
          notes: rec.notes || undefined,
        });
      } else {
        lineItems.push({
          id: `att-note-${rec.id}`,
          section: 'attendance_leave',
          label: `Attendance Log (${rec.attendanceType?.replace(/_/g, ' ')})`,
          formula: `${rec.durationHours}h recorded (no automatic pay deduction)`,
          amount: 0,
          certainty: 'informational',
          notes: rec.notes || undefined,
        });
      }
    }
  }

  // 3. Overtime Earnings (strictly user-recorded & confirmed hours)
  const periodOvertime = (input.overtimeRecords ?? []).filter(
    (o) => o.payrollMonth === input.payrollMonth
  );
  let overtimeHoursConfirmed = 0;
  let overtimeEarnings = 0;
  let unconfirmedOvertimeHours = 0;

  for (const ot of periodOvertime) {
    if (!ot.confirmed) {
      unconfirmedOvertimeHours = roundMoney(unconfirmedOvertimeHours + ot.hoursWorked);
      continue;
    }

    // Use salary structure effective on the date of overtime when available
    const otDateStruct =
      getEffectiveSalaryStructure(input.salaryHistory, ot.date).active ?? activeStructure;
    const otHourlyRate = otDateStruct
      ? roundMoney(otDateStruct.basicSalary / standardWorkingDays / standardDailyHours)
      : hourlyBasicRate;

    const multiplier = getOvertimeMultiplier(ot.category, config, ot.multiplierOverride);
    const earned = roundMoney(ot.hoursWorked * otHourlyRate * multiplier);

    overtimeHoursConfirmed = roundMoney(overtimeHoursConfirmed + ot.hoursWorked);
    overtimeEarnings = roundMoney(overtimeEarnings + earned);

    lineItems.push({
      id: `ot-${ot.id}`,
      section: 'overtime',
      label: `Overtime (${ot.category.replace(/_/g, ' ')}, ${ot.date})`,
      formula: `${ot.hoursWorked}h × GH₵${otHourlyRate.toFixed(2)}/hr × ${multiplier.toFixed(1)}×`,
      amount: earned,
      certainty: 'confirmed',
      notes: ot.notes || undefined,
    });
  }

  if (unconfirmedOvertimeHours > 0) {
    warnings.push(
      `${unconfirmedOvertimeHours} overtime hour(s) are unconfirmed and excluded from earnings until confirmed.`
    );
  }

  // 4. Bonuses & Absence-Related Adjustments
  const preliminaryEarningsBeforeCustomBonuses = roundMoney(
    earnedBasicBeforeAbsence +
      positionAllowance +
      otherAllowances +
      recurringBonuses +
      specialEarnings +
      overtimeEarnings
  );

  let additionalBonusesTotal = 0;
  const resolvedBonusById = new Map<string, number>();

  // Policy-driven attendance bonus (only if explicitly configured by user/employer)
  if (config.attendancePolicy.attendanceBonusEnabled) {
    if (config.attendancePolicy.attendanceBonusAmount === null) {
      warnings.push(
        'Attendance bonus is enabled in Employer Configuration, but no GH₵ amount is configured yet.'
      );
    } else if (config.attendancePolicy.attendanceBonusAmount > 0) {
      const disqualified =
        config.attendancePolicy.attendanceBonusDisqualifyOnUnauthorizedAbsence &&
        unauthorizedAbsenceCount > 0;
      const amt = disqualified ? 0 : roundMoney(config.attendancePolicy.attendanceBonusAmount);
      additionalBonusesTotal = roundMoney(additionalBonusesTotal + amt);
      lineItems.push({
        id: 'policy-attendance-bonus',
        section: 'bonus',
        label: 'Configured Attendance Bonus',
        formula: disqualified
          ? 'Disqualified due to unauthorized absence in period'
          : `Fixed policy amount GH₵${amt.toFixed(2)}`,
        amount: amt,
        certainty: 'confirmed',
      });
    }
  }

  const periodBonuses = (input.bonuses ?? []).filter(
    (b) => b.payrollMonth === input.payrollMonth
  );
  for (const bonus of periodBonuses) {
    let rawBonus = 0;
    let formulaText = '';

    if (bonus.mode === 'fixed') {
      rawBonus = roundMoney(bonus.fixedAmount);
      formulaText = `Fixed GH₵${rawBonus.toFixed(2)}`;
    } else {
      const base =
        bonus.percentageBase === 'gross'
          ? preliminaryEarningsBeforeCustomBonuses
          : bonus.percentageBase === 'custom_base'
            ? bonus.customBaseAmount
            : effectiveBasicForRates;
      rawBonus = roundMoney((base * bonus.percentageRate) / 100);
      formulaText = `${bonus.percentageRate}% of ${bonus.percentageBase.replace('_', ' ')} (GH₵${base.toFixed(2)})`;
    }

    const disqualified =
      bonus.category === 'attendance' &&
      (!bonus.attendanceEligible ||
        (config.attendancePolicy.attendanceBonusDisqualifyOnUnauthorizedAbsence &&
          unauthorizedAbsenceCount > 0));

    let finalBonus = disqualified ? 0 : rawBonus;
    if (!disqualified && bonus.absenceReductionPercent > 0 && config.bonusPolicy.allowAbsenceAdjustments) {
      const reductionFactor = Math.max(0, 1 - bonus.absenceReductionPercent / 100);
      finalBonus = roundMoney(rawBonus * reductionFactor);
      formulaText += ` − ${bonus.absenceReductionPercent}% absence adjustment`;
    } else if (disqualified) {
      formulaText = 'Ineligible due to attendance eligibility rule';
    }

    additionalBonusesTotal = roundMoney(additionalBonusesTotal + finalBonus);
    resolvedBonusById.set(bonus.id, finalBonus);

    lineItems.push({
      id: `bonus-${bonus.id}`,
      section: 'bonus',
      label: bonus.name,
      formula: formulaText,
      amount: finalBonus,
      certainty: 'confirmed',
      notes: bonus.notes || undefined,
    });
  }

  const totalBonuses = roundMoney(recurringBonuses + additionalBonusesTotal);

  const grossEarnings = roundMoney(
    earnedBasicBeforeAbsence +
      positionAllowance +
      otherAllowances +
      specialEarnings +
      overtimeEarnings +
      totalBonuses
  );

  // 5. Statutory SSNIT & GRA PAYE Deductions
  const regularTaxableCashEarnings = roundMoney(
    Math.max(
      0,
      earnedBasicBeforeAbsence +
        positionAllowance +
        otherAllowances +
        specialEarnings -
        unpaidLeaveDeduction
    )
  );
  const taxableCashEarnings = config.statutoryConfig.includeOvertimeAndBonusInTaxablePay
    ? roundMoney(Math.max(0, grossEarnings - unpaidLeaveDeduction))
    : regularTaxableCashEarnings;

  const taxReferenceDateIso = input.paymentDateIsoOverride?.trim() || period.endDateIso;
  const taxYearPrefix = `${input.payrollMonth.slice(0, 4)}-`;
  const monthsWithBonusAdjustments = new Set<string>();
  const priorAdjustmentBonuses = roundMoney(
    (input.bonuses ?? [])
      .filter(
        (b) =>
          b.payrollMonth.startsWith(taxYearPrefix) &&
          b.payrollMonth < input.payrollMonth &&
          (b.category !== 'attendance' || b.attendanceEligible)
      )
      .reduce((sum, b) => {
        monthsWithBonusAdjustments.add(b.payrollMonth);
        const structForBonusMonth =
          getEffectiveSalaryStructure(input.salaryHistory, `${b.payrollMonth}-24`).active ??
          activeStructure;
        const basicForMonth = structForBonusMonth?.basicSalary ?? effectiveBasicForRates;
        let amt = 0;
        if (b.mode === 'fixed') {
          amt = roundMoney(b.fixedAmount);
        } else {
          const base =
            b.percentageBase === 'custom_base' ? b.customBaseAmount : basicForMonth;
          amt = roundMoney((base * b.percentageRate) / 100);
        }
        if (b.absenceReductionPercent > 0 && config.bonusPolicy.allowAbsenceAdjustments) {
          amt = roundMoney(amt * Math.max(0, 1 - b.absenceReductionPercent / 100));
        }
        return sum + amt;
      }, 0)
  );
  const priorPayslipBonuses = roundMoney(
    (input.payslips ?? [])
      .filter(
        (p) =>
          p.verifiedData.payPeriodMonth.startsWith(taxYearPrefix) &&
          p.verifiedData.payPeriodMonth < input.payrollMonth &&
          !monthsWithBonusAdjustments.has(p.verifiedData.payPeriodMonth)
      )
      .reduce((sum, p) => sum + p.verifiedData.bonusesTotal, 0)
  );
  const priorBonusesInYear = roundMoney(priorAdjustmentBonuses + priorPayslipBonuses);

  const statutory = calculateGhanaStatutoryDeductions({
    basicSalary: Math.max(0, roundMoney(earnedBasicBeforeAbsence - unpaidLeaveDeduction)),
    taxableCashEarnings,
    regularCashEarningsBeforeBonusAndOvertime: regularTaxableCashEarnings,
    referenceDateIso: taxReferenceDateIso,
    preferences: config.statutoryConfig,
    tier3VoluntaryAmount: activeStructure?.ssnitInfo.tier3VoluntaryAmount ?? 0,
    taxReliefAmount: activeStructure?.payeInfo.taxReliefAmount ?? 0,
    bonusAmountInPeriod: totalBonuses,
    priorAnnualBonusesInYear: priorBonusesInYear,
    overtimeAmountInPeriod: overtimeEarnings,
  });

  if (statutory.ssnitCeilingApplied && statutory.ssnitInsurableCeiling !== null) {
    warnings.push(
      `Basic salary exceeds the ${taxReferenceDateIso.slice(0, 4)} SSNIT insurable ceiling (GH₵${statutory.ssnitInsurableCeiling.toLocaleString()}). Employee & Employer SSNIT are capped at the official maximum.`
    );
  }
  if (statutory.ssnitFloorApplied && statutory.ssnitInsurableFloor !== null) {
    warnings.push(
      `Basic salary is below the ${taxReferenceDateIso.slice(0, 4)} SSNIT minimum insurable earnings floor (GH₵${statutory.ssnitInsurableFloor.toFixed(2)}). SSNIT contributions are calculated on the statutory floor per Act 766.`
    );
  }

  if (config.statutoryConfig.useOfficialGhanaStatutoryEngine) {
    lineItems.push({
      id: 'stat-ssnit',
      section: 'statutory',
      label: `Employee SSNIT (${statutory.employeeSsnitRatePercent}%)`,
      formula: statutory.ssnitCeilingApplied
        ? `${statutory.employeeSsnitRatePercent}% of capped insurable basic GH₵${statutory.ssnitBasisBasicSalary.toFixed(2)}`
        : statutory.ssnitFloorApplied
          ? `${statutory.employeeSsnitRatePercent}% of statutory minimum insurable floor GH₵${statutory.ssnitBasisBasicSalary.toFixed(2)}`
          : `${statutory.employeeSsnitRatePercent}% of earned basic GH₵${statutory.ssnitBasisBasicSalary.toFixed(2)}`,
      amount: statutory.employeeSsnitAmount,
      certainty: 'confirmed',
      notes: statutory.legalBasis,
    });
    if (statutory.tier3VoluntaryDeduction > 0) {
      lineItems.push({
        id: 'stat-tier3',
        section: 'statutory',
        label: 'Tier 3 Voluntary Provident Fund',
        formula: 'User-declared Tier 3 deduction (tax-exempt before PAYE)',
        amount: statutory.tier3VoluntaryDeduction,
        certainty: 'confirmed',
      });
    }
    if (config.statutoryConfig.enablePayeTaxCalculation) {
      lineItems.push({
        id: 'stat-paye',
        section: 'statutory',
        label: `Graduated PAYE Tax (${statutory.ruleSetLabel})`,
        formula: `Graduated GRA bands on chargeable income GH₵${statutory.chargeableIncome.toFixed(2)} (payment date ${taxReferenceDateIso})`,
        amount: statutory.graduatedPayeAmount,
        certainty: 'confirmed',
      });
      if (statutory.bonusFinalTaxAmount > 0) {
        lineItems.push({
          id: 'stat-bonus-tax',
          section: 'statutory',
          label: 'Concessional Bonus Final Tax (5%)',
          formula: `5% of qualifying bonus GH₵${statutory.bonusConcessionalTaxableSlice.toFixed(2)} (up to 15% annual basic)`,
          amount: statutory.bonusFinalTaxAmount,
          certainty: 'confirmed',
        });
      }
      if (statutory.overtimeFinalTaxAmount > 0) {
        lineItems.push({
          id: 'stat-ot-tax',
          section: 'statutory',
          label: 'Qualifying Junior Staff Overtime Tax (5%/10%)',
          formula: `GRA concessional final overtime tax (5% up to 50% basic; 10% excess)`,
          amount: statutory.overtimeFinalTaxAmount,
          certainty: 'confirmed',
        });
      }
    }
  }

  // 6. Deductions & Warning Penalties (with Confirmed / Estimated / Hypothetical separation)
  let confirmedDeductionsTotal = roundMoney(recurringDeductionsTotal + unpaidLeaveDeduction);
  let estimatedDeductionsTotal = 0;
  let hypotheticalDeductionsTotal = 0;
  let warningLettersRecordedCount = 0;

  if (recurringDeductionsTotal > 0) {
    lineItems.push({
      id: 'ded-recurring',
      section: 'deduction',
      label: 'Recurring Structure Deductions',
      formula: 'Sum of active salary structure recurring deductions',
      amount: recurringDeductionsTotal,
      certainty: 'confirmed',
    });
  }

  const periodDeductions = (input.deductions ?? []).filter(
    (d) => d.payrollMonth === input.payrollMonth
  );

  for (const ded of periodDeductions) {
    if (ded.isWarningLetterOnly || (ded.category === 'warning_penalty' && !ded.financialPenaltyApplied)) {
      warningLettersRecordedCount += 1;
      lineItems.push({
        id: `ded-warn-${ded.id}`,
        section: 'deduction',
        label: `${ded.name} (Warning Letter)`,
        formula: 'Warning letter recorded — zero automatic financial penalty',
        amount: 0,
        certainty: 'informational',
        notes: ded.notes || undefined,
      });
      continue;
    }

    let amount = 0;
    let formula = '';
    if (ded.mode === 'fixed') {
      amount = roundMoney(ded.fixedAmount);
      formula = `Fixed GH₵${amount.toFixed(2)}`;
    } else {
      const targetBonusAmt =
        ded.percentageAppliesTo === 'bonus'
          ? ded.targetBonusId && resolvedBonusById.has(ded.targetBonusId)
            ? resolvedBonusById.get(ded.targetBonusId) ?? 0
            : totalBonuses
          : ded.percentageAppliesTo === 'gross'
            ? grossEarnings
            : effectiveBasicForRates;

      amount = roundMoney((targetBonusAmt * ded.percentageRate) / 100);
      formula = `${ded.percentageRate}% of ${ded.percentageAppliesTo} (GH₵${targetBonusAmt.toFixed(2)})`;
    }

    if (ded.certainty === 'confirmed') {
      confirmedDeductionsTotal = roundMoney(confirmedDeductionsTotal + amount);
    } else if (ded.certainty === 'estimated') {
      estimatedDeductionsTotal = roundMoney(estimatedDeductionsTotal + amount);
    } else {
      hypotheticalDeductionsTotal = roundMoney(hypotheticalDeductionsTotal + amount);
    }

    lineItems.push({
      id: `ded-${ded.id}`,
      section: 'deduction',
      label: ded.name,
      formula,
      amount,
      certainty: ded.certainty,
      notes: ded.notes || undefined,
    });
  }

  const includeEstimated = config.deductionPolicy.includeEstimatedInPrimaryNet;
  const includeHypothetical =
    input.includeHypotheticalDeductions ?? config.deductionPolicy.includeHypotheticalInPrimaryNet;

  const otherDeductionsApplied = roundMoney(
    confirmedDeductionsTotal +
      (includeEstimated ? estimatedDeductionsTotal : 0) +
      (includeHypothetical ? hypotheticalDeductionsTotal : 0)
  );

  const statutoryEmployeeTotal = roundMoney(
    statutory.employeeSsnitAmount +
      statutory.tier3VoluntaryDeduction +
      statutory.payeAmount
  );

  const totalDeductionsApplied = roundMoney(statutoryEmployeeTotal + otherDeductionsApplied);
  const estimatedNetSalary = roundMoney(Math.max(0, grossEarnings - totalDeductionsApplied));

  const netWithHypotheticalAdjustments = roundMoney(
    Math.max(
      0,
      grossEarnings -
        (statutoryEmployeeTotal +
          confirmedDeductionsTotal +
          (includeEstimated ? estimatedDeductionsTotal : 0) +
          hypotheticalDeductionsTotal)
    )
  );

  // 7. Payslip Comparison (Actual vs. Calculated Statutory & Net)
  const matchedSlip = (input.payslips ?? []).find(
    (p) => p.verifiedData.payPeriodMonth === input.payrollMonth
  );
  const matchedPayslipComparison = matchedSlip
    ? {
        payslipId: matchedSlip.id,
        actualGross: matchedSlip.verifiedData.grossSalary,
        actualSsnit: matchedSlip.verifiedData.ssnitDeduction,
        actualPaye: matchedSlip.verifiedData.payeDeduction,
        actualOtherDeductions: matchedSlip.verifiedData.otherDeductions,
        actualNet: matchedSlip.verifiedData.netSalary,
        ssnitDifference: roundMoney(
          matchedSlip.verifiedData.ssnitDeduction - statutory.employeeSsnitAmount
        ),
        payeDifference: roundMoney(
          matchedSlip.verifiedData.payeDeduction - statutory.payeAmount
        ),
        netDifference: roundMoney(
          matchedSlip.verifiedData.netSalary - estimatedNetSalary
        ),
      }
    : null;

  return {
    period,
    configUsed: config,
    activeStructure,
    prorationSegments: segments,
    standardWorkingDays,
    standardDailyHours,
    hourlyBasicRate,
    dailyBasicRate,
    earnedBasicSalary: earnedBasicBeforeAbsence,
    positionAllowance,
    otherAllowances,
    recurringBonuses,
    specialEarnings,
    overtimeHoursConfirmed,
    overtimeEarnings,
    unconfirmedOvertimeHours,
    additionalBonusesTotal,
    grossEarnings,
    annualLeaveBalance,
    unpaidLeaveDeduction,
    unauthorizedAbsenceCount,
    statutory,
    recurringDeductionsTotal,
    confirmedDeductionsTotal,
    estimatedDeductionsTotal,
    hypotheticalDeductionsTotal,
    warningLettersRecordedCount,
    otherDeductionsApplied,
    totalDeductionsApplied,
    estimatedNetSalary,
    netWithHypotheticalAdjustments,
    matchedPayslipComparison,
    lineItems,
    warnings,
  };
}
