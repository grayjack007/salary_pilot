export type ThemePreference = 'light' | 'dark' | 'system';

export type PlatformPersonality = 'android' | 'ios' | 'windows';

export type PlatformOverride = 'auto' | PlatformPersonality;

export type DeviceViewport = 'mobile' | 'tablet' | 'desktop';

export interface CiphertextPayload {
  iv: string; // base64
  ciphertext: string; // base64
  algorithm: 'AES-GCM';
}

export interface WrappedKeyPayload extends CiphertextPayload {
  salt: string; // base64
  iterations: number;
}

/**
 * Stored in the `accounts` store — strictly separated from financial & salary records.
 */
export interface AccountRecord {
  id: string;
  email: string;
  emailVerified: boolean;
  verificationCodeHash: string | null;
  verificationCodeSalt: string | null;
  verificationExpiresAt: number | null;
  passwordHash: string;
  passwordSalt: string;
  passwordIterations: number;
  pinEnabled: boolean;
  pinHash: string | null;
  pinSalt: string | null;
  pinFailedAttempts: number;
  pinLockedUntil: number | null;
  biometricEnabled: boolean;
  biometricCredentialId: string | null;
  wrappedDekByPassword: WrappedKeyPayload;
  wrappedDekByPin: WrappedKeyPayload | null;
  wrappedDekByRecovery: WrappedKeyPayload;
  recoveryKeyHash: string;
  recoveryKeySalt: string;
  loginFailedAttempts: number;
  loginLockedUntil: number | null;
  createdAt: string;
  updatedAt: string;
  lastLoginAt: string | null;
}

export type SubscriptionTier = 'basic' | 'pro' | 'premium';

export type SubscriptionBillingCycle = 'monthly' | 'annual';

export type SubscriptionStatus =
  | 'active'
  | 'trial'
  | 'grace_period'
  | 'expired'
  | 'cancelled';

export interface RegisteredDeviceRecord {
  deviceId: string;
  deviceLabel: string;
  platform: PlatformPersonality | 'web';
  registeredAt: string;
  lastSeenAt: string;
}

export interface SubscriptionHistoryEvent {
  id: string;
  timestamp: string;
  action:
    | 'trial_started'
    | 'activated'
    | 'renewed'
    | 'upgraded'
    | 'downgraded'
    | 'cancelled'
    | 'expired'
    | 'grace_entered'
    | 'offline_license_applied'
    | 'payment_verified';
  fromTier?: SubscriptionTier;
  toTier: SubscriptionTier;
  billingCycle: SubscriptionBillingCycle;
  notes: string;
}

/**
 * Stored in the `licensing` store — strictly separated from financial records.
 */
export interface LicenseRecord {
  accountId: string;
  tier: SubscriptionTier;
  billingCycle: SubscriptionBillingCycle;
  status: SubscriptionStatus;
  currency?: string;
  startedAt?: string;
  expiresAt?: string | null;
  graceEndsAt?: string | null;
  trialEndsAt?: string | null;
  cancelledAt?: string | null;
  offlineToken?: string | null;
  registeredDevices?: RegisteredDeviceRecord[];
  history?: SubscriptionHistoryEvent[];
  updatedAt: string;
}

/**
 * Stored inside the encrypted financial & personal vault.
 */
export interface EmployeeProfile {
  accountId: string;
  fullName: string;
  phone: string;
  employeeId: string;
  department: string;
  jobTitle: string;
  employmentCategory: string;
  avatarDataUrl: string | null;
  updatedAt: string;
}

export type OvertimeDayCategory = 'weekday' | 'saturday' | 'sunday' | 'public_holiday';

export interface OvertimeMultipliersConfig {
  weekday: number;
  saturday: number;
  sunday: number;
  public_holiday: number;
}

export interface DepartmentSchedulePolicy {
  id: string;
  departmentName: string;
  employeeCategory: string;
  shiftStartTime: string; // HH:mm
  shiftEndTime: string; // HH:mm
  scheduledHoursPerDay: number;
  standardWorkingDaysPerMonth: number;
  /**
   * Must remain false until employer explicitly confirms whether scheduled
   * hours beyond 8 hours (e.g. 7 AM - 7 PM) count as paid overtime.
   */
  scheduledExtraHoursAsOvertimeConfirmed: boolean;
}

export interface LeavePolicyConfig {
  annualLeaveEntitlementDays: number;
  annualLeaveCarriedOverDays: number;
  annualLeavePaid: boolean;
  sickLeavePaid: boolean;
  casualLeavePaid: boolean;
  unauthorizedAbsencePaid: boolean;
  approvedHourlyAndHalfDayTreatment: 'paid_from_balance' | 'unpaid_deduction';
}

export interface AttendancePolicyConfig {
  lateArrivalGraceMinutes: number;
  deductUnapprovedMissedHours: boolean;
  attendanceBonusEnabled: boolean;
  /**
   * Must remain configurable (null when unconfirmed) — never hardcode GH₵60 or GH₵66.
   */
  attendanceBonusAmount: number | null;
  attendanceBonusDisqualifyOnUnauthorizedAbsence: boolean;
}

export interface BonusPolicyConfig {
  allowAbsenceAdjustments: boolean;
  productionBonusEnabled: boolean;
  performanceBonusEnabled: boolean;
}

export interface DeductionPolicyConfig {
  /**
   * Warning letters must never automatically create a financial deduction.
   */
  warningLettersCreateAutomaticDeduction: false;
  includeEstimatedInPrimaryNet: boolean;
  includeHypotheticalInPrimaryNet: boolean;
}

export interface StatutoryRulePreferences {
  useOfficialGhanaStatutoryEngine: boolean;
  activeRuleVersionId: 'auto_by_date' | 'gh-2024-act1111' | 'gh-2026-act1178';
  customEmployeeSsnitRatePercent: number | null;
  customEmployerSsnitRatePercent: number | null;
  enablePayeTaxCalculation: boolean;
  includeOvertimeAndBonusInTaxablePay: boolean;
  applySsnitInsurableCeiling?: boolean;
  useConcessionalBonusTaxRule?: boolean;
  isQualifyingJuniorStaffOvertime?: boolean;
}

export interface EmployerScheduleConfig {
  employerName: string;
  payrollPeriodStartDay: number;
  payrollPeriodEndDay: number;
  standardDailyHours: number;
  defaultStandardWorkingDays?: number;
  departments?: DepartmentSchedulePolicy[];
  overtimeMultipliers?: OvertimeMultipliersConfig;
  leavePolicy?: LeavePolicyConfig;
  attendancePolicy?: AttendancePolicyConfig;
  bonusPolicy?: BonusPolicyConfig;
  deductionPolicy?: DeductionPolicyConfig;
  statutoryConfig?: StatutoryRulePreferences;
}

export interface OvertimeEntry {
  id: string;
  payrollMonth: string; // YYYY-MM
  date: string; // YYYY-MM-DD
  category: OvertimeDayCategory;
  hoursWorked: number;
  multiplierOverride?: number | null;
  confirmed: boolean;
  notes: string;
  createdAt: string;
}

export type LeaveType =
  | 'annual'
  | 'sick'
  | 'casual'
  | 'hourly_annual'
  | 'half_day_annual'
  | 'unauthorized_absence';

export type AttendanceEventType = 'late_arrival' | 'early_departure' | 'missed_hours';

export type LeavePayTreatment = 'paid' | 'unpaid' | 'consumes_annual_balance';

export interface AttendanceOrLeaveRecord {
  id: string;
  payrollMonth: string; // YYYY-MM
  date: string; // YYYY-MM-DD
  kind: 'leave' | 'attendance';
  leaveType?: LeaveType;
  attendanceType?: AttendanceEventType;
  durationDays: number; // e.g., 1, 0.5, 0.25
  durationHours: number; // e.g., 8, 4, 2
  paidTreatment: LeavePayTreatment;
  approved: boolean;
  notes: string;
  createdAt: string;
}

export type BonusCategory =
  | 'performance'
  | 'attendance'
  | 'production'
  | 'christmas'
  | 'special'
  | 'custom';

export type BonusPercentageBase = 'basic' | 'gross' | 'custom_base';

export interface BonusAdjustment {
  id: string;
  payrollMonth: string; // YYYY-MM
  name: string;
  category: BonusCategory;
  mode: 'fixed' | 'percentage';
  fixedAmount: number;
  percentageRate: number;
  percentageBase: BonusPercentageBase;
  customBaseAmount: number;
  attendanceEligible: boolean;
  absenceReductionPercent: number;
  notes: string;
  createdAt: string;
}

export type DeductionCategory =
  | 'fixed'
  | 'percentage'
  | 'warning_penalty'
  | 'salary_advance'
  | 'unpaid_leave'
  | 'custom';

export type AdjustmentCertainty = 'confirmed' | 'estimated' | 'hypothetical';

export type DeductionPercentageTarget = 'basic' | 'gross' | 'bonus';

export interface DeductionAdjustment {
  id: string;
  payrollMonth: string; // YYYY-MM
  name: string;
  category: DeductionCategory;
  certainty: AdjustmentCertainty;
  mode: 'fixed' | 'percentage';
  fixedAmount: number;
  percentageRate: number;
  percentageAppliesTo: DeductionPercentageTarget;
  targetBonusId?: string | null;
  isWarningLetterOnly: boolean;
  financialPenaltyApplied: boolean;
  notes: string;
  createdAt: string;
}

export type SalaryComponentCategory = 'allowance' | 'bonus' | 'special_earning' | 'deduction';

export type SalaryComponentValueMode = 'fixed' | 'percentage';

export type PercentageBasis = 'basic' | 'gross' | 'custom_bonus';

export interface SalaryComponentItem {
  id: string;
  name: string;
  category: SalaryComponentCategory;
  mode: SalaryComponentValueMode;
  amount: number; // Monetary value in GH₵ (or resolved value when fixed)
  percentageValue?: number; // When mode === 'percentage'
  percentageAppliesTo?: PercentageBasis;
  notes?: string;
}

export interface SsnitProfileInfo {
  ssnitNumber: string;
  employeeContributionAmount: number | null;
  employerContributionAmount: number | null;
  tier3VoluntaryAmount: number | null;
  notes: string;
}

export interface PayeProfileInfo {
  tinNumber: string;
  declaredMonthlyPaye: number | null;
  taxReliefAmount: number | null;
  notes: string;
}

export type SalaryChangeType = 'initial' | 'increment' | 'promotion' | 'adjustment';

/**
 * Immutable historical salary structure snapshot.
 * Never overwrite prior records; increments and promotions append a new dated record.
 */
export interface SalaryStructureRecord {
  id: string;
  effectiveDate: string; // YYYY-MM-DD
  changeType: SalaryChangeType;
  reason: string;
  department: string;
  jobTitle: string;
  employmentCategory: string;
  basicSalary: number;
  positionAllowance: number;
  otherAllowances: SalaryComponentItem[];
  bonuses: SalaryComponentItem[];
  specialEarnings: SalaryComponentItem[];
  deductions: SalaryComponentItem[];
  ssnitInfo: SsnitProfileInfo;
  payeInfo: PayeProfileInfo;
  createdAt: string;
}

export type PayslipFileFormat = 'pdf' | 'jpg' | 'jpeg' | 'png';

export type PayslipExtractionMethod =
  | 'offline-pdf'
  | 'offline-text'
  | 'ai-assisted'
  | 'manual';

export interface PayslipExtractedFields {
  payPeriodMonth: string; // YYYY-MM
  payPeriodLabel: string;
  employerName: string;
  basicSalary: number;
  allowancesTotal: number;
  bonusesTotal: number;
  overtimeHours: number;
  overtimeEarnings: number;
  grossSalary: number;
  ssnitDeduction: number;
  payeDeduction: number;
  otherDeductions: number;
  netSalary: number;
  extractionMethod: PayslipExtractionMethod;
  confidenceNotes: string[];
}

export interface PayslipRecord {
  id: string;
  fileName: string;
  fileFormat: PayslipFileFormat;
  fileSizeBytes: number;
  previewDataUrl: string | null;
  extractedDraft: PayslipExtractedFields;
  verifiedData: PayslipExtractedFields;
  userConfirmedAt: string;
  linkedSalaryStructureId: string | null;
  forecastedNetReference: number | null;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface ForecastSnapshotRecord {
  id: string;
  payrollMonth: string; // YYYY-MM
  capturedAt: string; // ISO
  minimumNet: number;
  likelyNet: number;
  maximumNet: number;
  likelyGross: number;
  likelyOvertime: number;
  likelyBonuses: number;
  likelyStatutoryTotal: number;
  likelyOtherDeductions: number;
  assumptions: string[];
}

export interface FinancialVaultData {
  schemaVersion: number;
  profile: EmployeeProfile;
  employerConfig: EmployerScheduleConfig;
  salaryHistory: SalaryStructureRecord[];
  payslips: PayslipRecord[];
  attendanceRecords: AttendanceOrLeaveRecord[];
  overtimeRecords: OvertimeEntry[];
  bonuses: BonusAdjustment[];
  deductions: DeductionAdjustment[];
  forecastSnapshots?: ForecastSnapshotRecord[];
  lastUpdatedAt?: string;
  targets: {
    minimumNetTarget: number | null;
    desiredNetTarget: number | null;
  };
}

export interface EncryptedVaultRecord {
  accountId: string;
  schemaVersion: number;
  payload: CiphertextPayload;
  updatedAt: string;
}

export interface UserUiPreferences {
  theme: ThemePreference;
  platformOverride: PlatformOverride;
  autoLockMinutes: number;
}

export interface UnlockedSession {
  accountId: string;
  email: string;
  emailVerified: boolean;
  dekBytes: Uint8Array;
  vault: FinancialVaultData;
  license: LicenseRecord;
  isLocked: boolean;
  unlockedAt: number;
}

export interface EncryptedBackupEnvelope {
  format: 'salarypilot-ghana-vault-v1';
  exportedAt: string;
  accountMeta: {
    email: string;
    createdAt: string;
  };
  wrappedDekByPassword: WrappedKeyPayload;
  wrappedDekByRecovery: WrappedKeyPayload;
  encryptedVault: EncryptedVaultRecord;
}

export type AppRoute =
  | 'overview'
  | 'salary'
  | 'payslips'
  | 'calculator'
  | 'forecast'
  | 'licensing'
  | 'account';
