import { APP_CONFIG } from '../config/appConfig';
import type {
  AttendancePolicyConfig,
  BonusPolicyConfig,
  DeductionPolicyConfig,
  DepartmentSchedulePolicy,
  EmployerScheduleConfig,
  LeavePolicyConfig,
  OvertimeMultipliersConfig,
  StatutoryRulePreferences,
} from '../types/domain';

export interface NormalizedEmployerConfig {
  employerName: string;
  payrollPeriodStartDay: number;
  payrollPeriodEndDay: number;
  standardDailyHours: number;
  defaultStandardWorkingDays: number;
  departments: DepartmentSchedulePolicy[];
  overtimeMultipliers: OvertimeMultipliersConfig;
  leavePolicy: LeavePolicyConfig;
  attendancePolicy: AttendancePolicyConfig;
  bonusPolicy: BonusPolicyConfig;
  deductionPolicy: DeductionPolicyConfig;
  statutoryConfig: StatutoryRulePreferences;
}

export function createInitialDepartmentSchedules(): DepartmentSchedulePolicy[] {
  return [
    {
      id: 'dept-production',
      departmentName: 'Production',
      employeeCategory: 'Production-Line Staff',
      shiftStartTime: '07:00',
      shiftEndTime: '19:00',
      scheduledHoursPerDay: 12,
      standardWorkingDaysPerMonth: 22,
      scheduledExtraHoursAsOvertimeConfirmed: false,
    },
    {
      id: 'dept-warehouse',
      departmentName: 'Warehouse',
      employeeCategory: 'Warehouse Issuing Officer',
      shiftStartTime: '07:00',
      shiftEndTime: '19:00',
      scheduledHoursPerDay: 12,
      standardWorkingDaysPerMonth: 22,
      scheduledExtraHoursAsOvertimeConfirmed: false,
    },
    {
      id: 'dept-general',
      departmentName: 'General / Office',
      employeeCategory: 'Permanent Staff',
      shiftStartTime: '08:00',
      shiftEndTime: '17:00',
      scheduledHoursPerDay: 8,
      standardWorkingDaysPerMonth: 22,
      scheduledExtraHoursAsOvertimeConfirmed: false,
    },
  ];
}

export function createDefaultEmployerConfig(
  employerName = 'Default Employer Configuration'
): NormalizedEmployerConfig {
  return {
    employerName,
    payrollPeriodStartDay: APP_CONFIG.defaultPayrollStartDay,
    payrollPeriodEndDay: APP_CONFIG.defaultPayrollEndDay,
    standardDailyHours: APP_CONFIG.defaultStandardDailyHours,
    defaultStandardWorkingDays: 22,
    departments: createInitialDepartmentSchedules(),
    overtimeMultipliers: {
      weekday: 1.0,
      saturday: 1.5,
      sunday: 2.0,
      public_holiday: 2.0,
    },
    leavePolicy: {
      annualLeaveEntitlementDays: 15,
      annualLeaveCarriedOverDays: 0,
      annualLeavePaid: true,
      sickLeavePaid: true,
      casualLeavePaid: false,
      unauthorizedAbsencePaid: false,
      approvedHourlyAndHalfDayTreatment: 'paid_from_balance',
    },
    attendancePolicy: {
      lateArrivalGraceMinutes: 15,
      deductUnapprovedMissedHours: true,
      attendanceBonusEnabled: false,
      attendanceBonusAmount: null, // Configurable; never hardcoded to GH₵60 or GH₵66
      attendanceBonusDisqualifyOnUnauthorizedAbsence: true,
    },
    bonusPolicy: {
      allowAbsenceAdjustments: true,
      productionBonusEnabled: true,
      performanceBonusEnabled: true,
    },
    deductionPolicy: {
      warningLettersCreateAutomaticDeduction: false,
      includeEstimatedInPrimaryNet: true,
      includeHypotheticalInPrimaryNet: false,
    },
    statutoryConfig: {
      useOfficialGhanaStatutoryEngine: true,
      activeRuleVersionId: 'auto_by_date',
      customEmployeeSsnitRatePercent: null,
      customEmployerSsnitRatePercent: null,
      enablePayeTaxCalculation: true,
      includeOvertimeAndBonusInTaxablePay: true,
      applySsnitInsurableCeiling: true,
      useConcessionalBonusTaxRule: true,
      isQualifyingJuniorStaffOvertime: false,
    },
  };
}

export function normalizeEmployerConfig(
  raw?: Partial<EmployerScheduleConfig> | null
): NormalizedEmployerConfig {
  const defaults = createDefaultEmployerConfig(raw?.employerName);
  if (!raw) return defaults;

  return {
    employerName: raw.employerName?.trim() || defaults.employerName,
    payrollPeriodStartDay:
      typeof raw.payrollPeriodStartDay === 'number' &&
      raw.payrollPeriodStartDay >= 1 &&
      raw.payrollPeriodStartDay <= 31
        ? Math.floor(raw.payrollPeriodStartDay)
        : defaults.payrollPeriodStartDay,
    payrollPeriodEndDay:
      typeof raw.payrollPeriodEndDay === 'number' &&
      raw.payrollPeriodEndDay >= 1 &&
      raw.payrollPeriodEndDay <= 31
        ? Math.floor(raw.payrollPeriodEndDay)
        : defaults.payrollPeriodEndDay,
    standardDailyHours:
      typeof raw.standardDailyHours === 'number' && raw.standardDailyHours > 0
        ? raw.standardDailyHours
        : defaults.standardDailyHours,
    defaultStandardWorkingDays:
      typeof raw.defaultStandardWorkingDays === 'number' && raw.defaultStandardWorkingDays > 0
        ? raw.defaultStandardWorkingDays
        : defaults.defaultStandardWorkingDays,
    departments:
      Array.isArray(raw.departments) && raw.departments.length > 0
        ? raw.departments
        : defaults.departments,
    overtimeMultipliers: {
      ...defaults.overtimeMultipliers,
      ...(raw.overtimeMultipliers ?? {}),
    },
    leavePolicy: {
      ...defaults.leavePolicy,
      ...(raw.leavePolicy ?? {}),
    },
    attendancePolicy: {
      ...defaults.attendancePolicy,
      ...(raw.attendancePolicy ?? {}),
    },
    bonusPolicy: {
      ...defaults.bonusPolicy,
      ...(raw.bonusPolicy ?? {}),
    },
    deductionPolicy: {
      ...defaults.deductionPolicy,
      ...(raw.deductionPolicy ?? {}),
      warningLettersCreateAutomaticDeduction: false,
    },
    statutoryConfig: {
      ...defaults.statutoryConfig,
      ...(raw.statutoryConfig ?? {}),
    },
  };
}

export function resolveDepartmentSchedule(
  config: NormalizedEmployerConfig,
  department: string,
  employmentCategory: string
): DepartmentSchedulePolicy | null {
  const deptLower = department.trim().toLowerCase();
  const catLower = employmentCategory.trim().toLowerCase();

  return (
    config.departments.find(
      (d) =>
        (deptLower && d.departmentName.toLowerCase() === deptLower) ||
        (catLower && d.employeeCategory.toLowerCase() === catLower)
    ) ?? null
  );
}
