import { encryptJson, randomId } from '../crypto/vaultCrypto';
import { SalaryPilotDatabase, appDatabase } from '../db/database';
import type {
  FinancialVaultData,
  PayeProfileInfo,
  SalaryChangeType,
  SalaryComponentItem,
  SalaryStructureRecord,
  SsnitProfileInfo,
  UnlockedSession,
} from '../types/domain';

export interface CreateSalaryStructureInput {
  effectiveDate: string; // YYYY-MM-DD
  changeType: SalaryChangeType;
  reason: string;
  department: string;
  jobTitle: string;
  employmentCategory: string;
  basicSalary: number;
  positionAllowance: number;
  otherAllowances: Array<Omit<SalaryComponentItem, 'id'> & { id?: string }>;
  bonuses: Array<Omit<SalaryComponentItem, 'id'> & { id?: string }>;
  specialEarnings: Array<Omit<SalaryComponentItem, 'id'> & { id?: string }>;
  deductions: Array<Omit<SalaryComponentItem, 'id'> & { id?: string }>;
  ssnitInfo: SsnitProfileInfo;
  payeInfo: PayeProfileInfo;
}

export interface SalaryStructureBaselineSummary {
  basicSalary: number;
  positionAllowance: number;
  otherAllowancesTotal: number;
  bonusesTotal: number;
  specialEarningsTotal: number;
  declaredGrossEarnings: number;
  recurringDeductionsTotal: number;
  declaredSsnitAmount: number;
  declaredPayeAmount: number;
  declaredTotalDeductions: number;
  declaredBaselineNet: number;
  hasDeclaredStatutoryDeductions: boolean;
}

export function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function validateNonNegativeMoney(value: number, fieldName: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new Error(`${fieldName} must be a valid non-negative amount.`);
  }
  return roundMoney(value);
}

export function validateOptionalMoney(
  value: number | null | undefined,
  fieldName: string
): number | null {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return null;
  }
  return validateNonNegativeMoney(value, fieldName);
}

export function validateEffectiveDate(dateStr: string): string {
  const trimmed = dateStr.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    throw new Error('Effective date must be in YYYY-MM-DD format.');
  }
  const [y, m, d] = trimmed.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (
    dt.getUTCFullYear() !== y ||
    dt.getUTCMonth() !== m - 1 ||
    dt.getUTCDate() !== d
  ) {
    throw new Error('Effective date is not a valid calendar date.');
  }
  return trimmed;
}

function normalizeComponents(
  items: Array<Omit<SalaryComponentItem, 'id'> & { id?: string }>,
  categoryLabel: string
): SalaryComponentItem[] {
  return items.map((item) => {
    const name = item.name.trim();
    if (!name) {
      throw new Error(`Every ${categoryLabel} item must have a descriptive name.`);
    }
    if (item.mode === 'percentage') {
      const pct = Number(item.percentageValue ?? 0);
      if (!Number.isFinite(pct) || pct < 0 || pct > 1000) {
        throw new Error(`${name} percentage must be a valid non-negative number.`);
      }
      return {
        id: item.id || randomId(),
        name,
        category: item.category,
        mode: 'percentage',
        amount: validateNonNegativeMoney(item.amount, name),
        percentageValue: roundMoney(pct),
        percentageAppliesTo: item.percentageAppliesTo ?? 'basic',
        notes: item.notes?.trim() || undefined,
      };
    }
    return {
      id: item.id || randomId(),
      name,
      category: item.category,
      mode: 'fixed',
      amount: validateNonNegativeMoney(item.amount, name),
      notes: item.notes?.trim() || undefined,
    };
  });
}

export function resolveComponentAmount(
  item: SalaryComponentItem,
  basicSalary: number,
  grossBeforeItem: number
): number {
  if (item.mode === 'fixed') {
    return roundMoney(item.amount);
  }
  const pct = item.percentageValue ?? 0;
  const basis =
    item.percentageAppliesTo === 'gross'
      ? grossBeforeItem
      : basicSalary;
  return roundMoney((basis * pct) / 100);
}

/**
 * Computes a baseline summary strictly from user-declared values in a salary structure.
 * Does NOT invent statutory SSNIT or PAYE tax rates.
 */
export function summarizeSalaryStructure(
  record: SalaryStructureRecord
): SalaryStructureBaselineSummary {
  const basic = roundMoney(record.basicSalary);
  const posAllow = roundMoney(record.positionAllowance);

  const otherAllowancesTotal = roundMoney(
    record.otherAllowances.reduce(
      (sum, item) => sum + resolveComponentAmount(item, basic, basic + posAllow),
      0
    )
  );
  const bonusesTotal = roundMoney(
    record.bonuses.reduce(
      (sum, item) =>
        sum + resolveComponentAmount(item, basic, basic + posAllow + otherAllowancesTotal),
      0
    )
  );
  const specialEarningsTotal = roundMoney(
    record.specialEarnings.reduce(
      (sum, item) =>
        sum +
        resolveComponentAmount(
          item,
          basic,
          basic + posAllow + otherAllowancesTotal + bonusesTotal
        ),
      0
    )
  );

  const declaredGrossEarnings = roundMoney(
    basic + posAllow + otherAllowancesTotal + bonusesTotal + specialEarningsTotal
  );

  const recurringDeductionsTotal = roundMoney(
    record.deductions.reduce(
      (sum, item) => sum + resolveComponentAmount(item, basic, declaredGrossEarnings),
      0
    )
  );

  const declaredSsnitAmount = roundMoney(
    (record.ssnitInfo.employeeContributionAmount ?? 0) +
      (record.ssnitInfo.tier3VoluntaryAmount ?? 0)
  );
  const declaredPayeAmount = roundMoney(record.payeInfo.declaredMonthlyPaye ?? 0);

  const declaredTotalDeductions = roundMoney(
    recurringDeductionsTotal + declaredSsnitAmount + declaredPayeAmount
  );

  const declaredBaselineNet = roundMoney(
    Math.max(0, declaredGrossEarnings - declaredTotalDeductions)
  );

  return {
    basicSalary: basic,
    positionAllowance: posAllow,
    otherAllowancesTotal,
    bonusesTotal,
    specialEarningsTotal,
    declaredGrossEarnings,
    recurringDeductionsTotal,
    declaredSsnitAmount,
    declaredPayeAmount,
    declaredTotalDeductions,
    declaredBaselineNet,
    hasDeclaredStatutoryDeductions:
      record.ssnitInfo.employeeContributionAmount !== null ||
      record.payeInfo.declaredMonthlyPaye !== null,
  };
}

export function getSortedSalaryHistory(
  history: SalaryStructureRecord[]
): SalaryStructureRecord[] {
  return [...history].sort((a, b) => {
    const dateDiff = a.effectiveDate.localeCompare(b.effectiveDate);
    if (dateDiff !== 0) return dateDiff;
    return a.createdAt.localeCompare(b.createdAt);
  });
}

export function getEffectiveSalaryStructure(
  history: SalaryStructureRecord[],
  referenceDateIso: string = new Date().toISOString().slice(0, 10)
): {
  active: SalaryStructureRecord | null;
  upcoming: SalaryStructureRecord[];
  chronological: SalaryStructureRecord[];
} {
  const chronological = getSortedSalaryHistory(history);
  let active: SalaryStructureRecord | null = null;
  const upcoming: SalaryStructureRecord[] = [];

  for (const record of chronological) {
    if (record.effectiveDate <= referenceDateIso) {
      active = record;
    } else {
      upcoming.push(record);
    }
  }

  return { active, upcoming, chronological };
}

export function getSalaryStructureForMonth(
  history: SalaryStructureRecord[],
  payPeriodMonth: string // YYYY-MM
): SalaryStructureRecord | null {
  if (!/^\d{4}-\d{2}$/.test(payPeriodMonth)) return null;
  // Compare against the 24th of the salary month (end of standard 25th-24th cycle)
  const targetDate = `${payPeriodMonth}-24`;
  return getEffectiveSalaryStructure(history, targetDate).active;
}

export class SalaryService {
  private readonly db: SalaryPilotDatabase;

  constructor(db: SalaryPilotDatabase = appDatabase) {
    this.db = db;
  }

  async recordSalaryStructure(
    session: UnlockedSession,
    input: CreateSalaryStructureInput,
    referenceDateIso: string = new Date().toISOString().slice(0, 10)
  ): Promise<{ session: UnlockedSession; created: SalaryStructureRecord }> {
    const effectiveDate = validateEffectiveDate(input.effectiveDate);
    const basicSalary = validateNonNegativeMoney(input.basicSalary, 'Basic salary');
    if (basicSalary <= 0) {
      throw new Error('Basic salary must be greater than GH₵0.00.');
    }
    const positionAllowance = validateNonNegativeMoney(
      input.positionAllowance,
      'Position allowance'
    );

    const reason = input.reason.trim();
    if (!reason) {
      throw new Error('Please provide a reason or note for this salary structure record.');
    }

    const department = input.department.trim();
    const jobTitle = input.jobTitle.trim();
    const employmentCategory = input.employmentCategory.trim() || 'Permanent Staff';

    const otherAllowances = normalizeComponents(input.otherAllowances, 'allowance');
    const bonuses = normalizeComponents(input.bonuses, 'bonus');
    const specialEarnings = normalizeComponents(input.specialEarnings, 'special earning');
    const deductions = normalizeComponents(input.deductions, 'deduction');

    const ssnitInfo: SsnitProfileInfo = {
      ssnitNumber: input.ssnitInfo.ssnitNumber.trim(),
      employeeContributionAmount: validateOptionalMoney(
        input.ssnitInfo.employeeContributionAmount,
        'SSNIT employee contribution'
      ),
      employerContributionAmount: validateOptionalMoney(
        input.ssnitInfo.employerContributionAmount,
        'SSNIT employer contribution'
      ),
      tier3VoluntaryAmount: validateOptionalMoney(
        input.ssnitInfo.tier3VoluntaryAmount,
        'Tier 3 voluntary contribution'
      ),
      notes: input.ssnitInfo.notes.trim(),
    };

    const payeInfo: PayeProfileInfo = {
      tinNumber: input.payeInfo.tinNumber.trim(),
      declaredMonthlyPaye: validateOptionalMoney(
        input.payeInfo.declaredMonthlyPaye,
        'Declared monthly PAYE'
      ),
      taxReliefAmount: validateOptionalMoney(
        input.payeInfo.taxReliefAmount,
        'PAYE tax relief'
      ),
      notes: input.payeInfo.notes.trim(),
    };

    const now = new Date().toISOString();
    const record: SalaryStructureRecord = {
      id: randomId(),
      effectiveDate,
      changeType: input.changeType,
      reason,
      department,
      jobTitle,
      employmentCategory,
      basicSalary,
      positionAllowance,
      otherAllowances,
      bonuses,
      specialEarnings,
      deductions,
      ssnitInfo,
      payeInfo,
      createdAt: now,
    };

    // Append immutably — never overwrite historical salary records
    const nextHistory = getSortedSalaryHistory([...session.vault.salaryHistory, record]);

    // Determine active structure as of referenceDateIso so current profile reflects active role
    const { active } = getEffectiveSalaryStructure(nextHistory, referenceDateIso);
    const activeRole = active ?? session.vault.profile;

    const nextVault: FinancialVaultData = {
      ...session.vault,
      profile: {
        ...session.vault.profile,
        department: activeRole.department || session.vault.profile.department,
        jobTitle: activeRole.jobTitle || session.vault.profile.jobTitle,
        employmentCategory:
          activeRole.employmentCategory || session.vault.profile.employmentCategory,
        updatedAt: now,
      },
      salaryHistory: nextHistory,
    };

    const encrypted = await encryptJson(nextVault, session.dekBytes);
    await this.db.saveEncryptedVault({
      accountId: session.accountId,
      schemaVersion: nextVault.schemaVersion,
      payload: encrypted,
      updatedAt: now,
    });

    return {
      session: {
        ...session,
        vault: nextVault,
      },
      created: record,
    };
  }
}

export const salaryService = new SalaryService();
