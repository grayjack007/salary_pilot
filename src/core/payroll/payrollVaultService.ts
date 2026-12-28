import { encryptJson, randomId } from '../crypto/vaultCrypto';
import { SalaryPilotDatabase, appDatabase } from '../db/database';
import { roundMoney, validateNonNegativeMoney } from '../salary/salaryService';
import type {
  AdjustmentCertainty,
  AttendanceEventType,
  AttendanceOrLeaveRecord,
  BonusAdjustment,
  BonusCategory,
  BonusPercentageBase,
  DeductionAdjustment,
  DeductionCategory,
  DeductionPercentageTarget,
  EmployerScheduleConfig,
  FinancialVaultData,
  ForecastSnapshotRecord,
  LeavePayTreatment,
  LeaveType,
  OvertimeDayCategory,
  OvertimeEntry,
  UnlockedSession,
} from '../types/domain';
import { normalizeEmployerConfig } from './employerConfig';

function assertMonthFormat(payrollMonth: string): string {
  const m = payrollMonth.trim();
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(m)) {
    throw new Error('Payroll month must be in YYYY-MM format.');
  }
  return m;
}

function assertDateFormat(dateStr: string): string {
  const d = dateStr.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) {
    throw new Error('Date must be in YYYY-MM-DD format.');
  }
  return d;
}

export class PayrollVaultService {
  private readonly db: SalaryPilotDatabase;

  constructor(db: SalaryPilotDatabase = appDatabase) {
    this.db = db;
  }

  private async persistVault(
    session: UnlockedSession,
    nextVault: FinancialVaultData
  ): Promise<UnlockedSession> {
    const now = new Date().toISOString();
    const stampedVault: FinancialVaultData = {
      ...nextVault,
      lastUpdatedAt: now,
    };
    const encrypted = await encryptJson(stampedVault, session.dekBytes);
    await this.db.saveEncryptedVault({
      accountId: session.accountId,
      schemaVersion: stampedVault.schemaVersion,
      payload: encrypted,
      updatedAt: now,
    });
    return {
      ...session,
      vault: stampedVault,
    };
  }

  async saveEmployerConfig(
    session: UnlockedSession,
    config: EmployerScheduleConfig
  ): Promise<UnlockedSession> {
    const normalized = normalizeEmployerConfig(config);
    if (normalized.payrollPeriodStartDay < 1 || normalized.payrollPeriodStartDay > 31) {
      throw new Error('Payroll period start day must be between 1 and 31.');
    }
    if (normalized.payrollPeriodEndDay < 1 || normalized.payrollPeriodEndDay > 31) {
      throw new Error('Payroll period end day must be between 1 and 31.');
    }
    if (normalized.standardDailyHours <= 0 || normalized.standardDailyHours > 24) {
      throw new Error('Standard daily working hours must be between 1 and 24.');
    }

    return this.persistVault(session, {
      ...session.vault,
      employerConfig: normalized,
    });
  }

  async addOvertimeEntry(
    session: UnlockedSession,
    input: {
      payrollMonth: string;
      date: string;
      category: OvertimeDayCategory;
      hoursWorked: number;
      multiplierOverride?: number | null;
      confirmed: boolean;
      notes?: string;
    }
  ): Promise<UnlockedSession> {
    const payrollMonth = assertMonthFormat(input.payrollMonth);
    const date = assertDateFormat(input.date);
    if (!Number.isFinite(input.hoursWorked) || input.hoursWorked <= 0 || input.hoursWorked > 24) {
      throw new Error('Overtime hours worked must be greater than 0 and at most 24 hours per entry.');
    }

    const entry: OvertimeEntry = {
      id: randomId(),
      payrollMonth,
      date,
      category: input.category,
      hoursWorked: roundMoney(input.hoursWorked),
      multiplierOverride:
        input.multiplierOverride && input.multiplierOverride > 0
          ? roundMoney(input.multiplierOverride)
          : null,
      confirmed: input.confirmed,
      notes: (input.notes ?? '').trim(),
      createdAt: new Date().toISOString(),
    };

    return this.persistVault(session, {
      ...session.vault,
      overtimeRecords: [entry, ...session.vault.overtimeRecords],
    });
  }

  async toggleOvertimeConfirmed(
    session: UnlockedSession,
    entryId: string
  ): Promise<UnlockedSession> {
    const nextRecords = session.vault.overtimeRecords.map((o) =>
      o.id === entryId ? { ...o, confirmed: !o.confirmed } : o
    );
    return this.persistVault(session, {
      ...session.vault,
      overtimeRecords: nextRecords,
    });
  }

  async deleteOvertimeEntry(
    session: UnlockedSession,
    entryId: string
  ): Promise<UnlockedSession> {
    return this.persistVault(session, {
      ...session.vault,
      overtimeRecords: session.vault.overtimeRecords.filter((o) => o.id !== entryId),
    });
  }

  async addAttendanceOrLeave(
    session: UnlockedSession,
    input: {
      payrollMonth: string;
      date: string;
      kind: 'leave' | 'attendance';
      leaveType?: LeaveType;
      attendanceType?: AttendanceEventType;
      durationHours: number;
      approved: boolean;
      notes?: string;
    }
  ): Promise<UnlockedSession> {
    const payrollMonth = assertMonthFormat(input.payrollMonth);
    const date = assertDateFormat(input.date);
    const config = normalizeEmployerConfig(session.vault.employerConfig);
    const dailyHours = config.standardDailyHours;

    if (!Number.isFinite(input.durationHours) || input.durationHours <= 0) {
      throw new Error('Duration hours must be greater than 0.');
    }

    const hours = roundMoney(input.durationHours);
    const days = roundMoney(hours / dailyHours);

    let paidTreatment: LeavePayTreatment = 'paid';
    if (input.kind === 'leave') {
      const lt = input.leaveType ?? 'annual';
      if (lt === 'hourly_annual' || lt === 'half_day_annual') {
        paidTreatment =
          config.leavePolicy.approvedHourlyAndHalfDayTreatment === 'unpaid_deduction' || !input.approved
            ? 'unpaid'
            : 'consumes_annual_balance';
      } else if (lt === 'annual') {
        paidTreatment = config.leavePolicy.annualLeavePaid ? 'consumes_annual_balance' : 'unpaid';
      } else if (lt === 'sick') {
        paidTreatment = config.leavePolicy.sickLeavePaid ? 'paid' : 'unpaid';
      } else if (lt === 'casual') {
        paidTreatment = config.leavePolicy.casualLeavePaid ? 'paid' : 'unpaid';
      } else {
        paidTreatment = config.leavePolicy.unauthorizedAbsencePaid ? 'paid' : 'unpaid';
      }
    } else {
      paidTreatment =
        input.attendanceType === 'missed_hours' &&
        config.attendancePolicy.deductUnapprovedMissedHours &&
        !input.approved
          ? 'unpaid'
          : 'paid';
    }

    const record: AttendanceOrLeaveRecord = {
      id: randomId(),
      payrollMonth,
      date,
      kind: input.kind,
      leaveType: input.kind === 'leave' ? input.leaveType : undefined,
      attendanceType: input.kind === 'attendance' ? input.attendanceType : undefined,
      durationHours: hours,
      durationDays: days,
      paidTreatment,
      approved: input.approved,
      notes: (input.notes ?? '').trim(),
      createdAt: new Date().toISOString(),
    };

    return this.persistVault(session, {
      ...session.vault,
      attendanceRecords: [record, ...session.vault.attendanceRecords],
    });
  }

  async deleteAttendanceOrLeave(
    session: UnlockedSession,
    recordId: string
  ): Promise<UnlockedSession> {
    return this.persistVault(session, {
      ...session.vault,
      attendanceRecords: session.vault.attendanceRecords.filter((r) => r.id !== recordId),
    });
  }

  async addBonusAdjustment(
    session: UnlockedSession,
    input: {
      payrollMonth: string;
      name: string;
      category: BonusCategory;
      mode: 'fixed' | 'percentage';
      fixedAmount: number;
      percentageRate: number;
      percentageBase: BonusPercentageBase;
      customBaseAmount: number;
      attendanceEligible: boolean;
      absenceReductionPercent: number;
      notes?: string;
    }
  ): Promise<UnlockedSession> {
    const payrollMonth = assertMonthFormat(input.payrollMonth);
    const name = input.name.trim();
    if (!name) {
      throw new Error('Bonus name is required.');
    }

    const fixedAmount = validateNonNegativeMoney(input.fixedAmount, 'Bonus amount');
    const customBaseAmount = validateNonNegativeMoney(
      input.customBaseAmount,
      'Bonus base amount'
    );
    if (!Number.isFinite(input.percentageRate) || input.percentageRate < 0) {
      throw new Error('Percentage rate must be 0 or greater.');
    }
    if (
      !Number.isFinite(input.absenceReductionPercent) ||
      input.absenceReductionPercent < 0 ||
      input.absenceReductionPercent > 100
    ) {
      throw new Error('Absence reduction percentage must be between 0 and 100.');
    }

    const item: BonusAdjustment = {
      id: randomId(),
      payrollMonth,
      name,
      category: input.category,
      mode: input.mode,
      fixedAmount,
      percentageRate: roundMoney(input.percentageRate),
      percentageBase: input.percentageBase,
      customBaseAmount,
      attendanceEligible: input.attendanceEligible,
      absenceReductionPercent: roundMoney(input.absenceReductionPercent),
      notes: (input.notes ?? '').trim(),
      createdAt: new Date().toISOString(),
    };

    return this.persistVault(session, {
      ...session.vault,
      bonuses: [item, ...session.vault.bonuses],
    });
  }

  async deleteBonusAdjustment(
    session: UnlockedSession,
    bonusId: string
  ): Promise<UnlockedSession> {
    return this.persistVault(session, {
      ...session.vault,
      bonuses: session.vault.bonuses.filter((b) => b.id !== bonusId),
    });
  }

  async addDeductionAdjustment(
    session: UnlockedSession,
    input: {
      payrollMonth: string;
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
      notes?: string;
    }
  ): Promise<UnlockedSession> {
    const payrollMonth = assertMonthFormat(input.payrollMonth);
    const name = input.name.trim();
    if (!name) {
      throw new Error('Deduction or warning label is required.');
    }

    const fixedAmount = validateNonNegativeMoney(input.fixedAmount, 'Deduction amount');
    if (!Number.isFinite(input.percentageRate) || input.percentageRate < 0) {
      throw new Error('Percentage rate must be 0 or greater.');
    }

    // Enforce safeguard: warning letter alone never creates a financial penalty
    const financialPenaltyApplied = input.isWarningLetterOnly
      ? false
      : input.financialPenaltyApplied;

    const item: DeductionAdjustment = {
      id: randomId(),
      payrollMonth,
      name,
      category: input.category,
      certainty: input.certainty,
      mode: input.mode,
      fixedAmount,
      percentageRate: roundMoney(input.percentageRate),
      percentageAppliesTo: input.percentageAppliesTo,
      targetBonusId: input.targetBonusId ?? null,
      isWarningLetterOnly: input.isWarningLetterOnly,
      financialPenaltyApplied,
      notes: (input.notes ?? '').trim(),
      createdAt: new Date().toISOString(),
    };

    return this.persistVault(session, {
      ...session.vault,
      deductions: [item, ...session.vault.deductions],
    });
  }

  async deleteDeductionAdjustment(
    session: UnlockedSession,
    deductionId: string
  ): Promise<UnlockedSession> {
    return this.persistVault(session, {
      ...session.vault,
      deductions: session.vault.deductions.filter((d) => d.id !== deductionId),
    });
  }

  async saveNetTargets(
    session: UnlockedSession,
    targets: { minimumNetTarget: number | null; desiredNetTarget: number | null }
  ): Promise<UnlockedSession> {
    const min =
      targets.minimumNetTarget !== null
        ? validateNonNegativeMoney(targets.minimumNetTarget, 'Minimum net target')
        : null;
    const desired =
      targets.desiredNetTarget !== null
        ? validateNonNegativeMoney(targets.desiredNetTarget, 'Desired net target')
        : null;

    if (min !== null && desired !== null && desired < min) {
      throw new Error('Desired monthly net target must be greater than or equal to the minimum target.');
    }

    return this.persistVault(session, {
      ...session.vault,
      targets: {
        minimumNetTarget: min,
        desiredNetTarget: desired,
      },
    });
  }

  async appendForecastSnapshot(
    session: UnlockedSession,
    snapshotInput: Omit<ForecastSnapshotRecord, 'id' | 'capturedAt'>
  ): Promise<{ session: UnlockedSession; snapshot: ForecastSnapshotRecord }> {
    const payrollMonth = assertMonthFormat(snapshotInput.payrollMonth);
    const snapshot: ForecastSnapshotRecord = {
      ...snapshotInput,
      payrollMonth,
      id: randomId(),
      capturedAt: new Date().toISOString(),
    };

    const existing = session.vault.forecastSnapshots ?? [];
    const nextSession = await this.persistVault(session, {
      ...session.vault,
      forecastSnapshots: [snapshot, ...existing],
    });

    return { session: nextSession, snapshot };
  }
}

export const payrollVaultService = new PayrollVaultService();
