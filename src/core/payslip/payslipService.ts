import { encryptJson, randomId } from '../crypto/vaultCrypto';
import { SalaryPilotDatabase, appDatabase } from '../db/database';
import {
  getSalaryStructureForMonth,
  roundMoney,
  summarizeSalaryStructure,
  validateNonNegativeMoney,
} from '../salary/salaryService';
import type {
  FinancialVaultData,
  PayslipExtractedFields,
  PayslipFileFormat,
  PayslipRecord,
  SalaryStructureRecord,
  UnlockedSession,
} from '../types/domain';

export interface SavePayslipInput {
  fileName: string;
  fileFormat: PayslipFileFormat;
  fileSizeBytes: number;
  previewDataUrl: string | null;
  extractedDraft: PayslipExtractedFields;
  verifiedData: PayslipExtractedFields;
  notes?: string;
}

export interface PayslipComparisonResult {
  payslipId: string;
  payPeriodMonth: string;
  linkedStructureId: string | null;
  linkedStructureEffectiveDate: string | null;
  expectedBasic: number | null;
  actualBasic: number;
  basicVariance: number | null;
  expectedBaselineGross: number | null;
  actualGross: number;
  grossVariance: number | null;
  expectedBaselineNet: number | null;
  actualNet: number;
  netVariance: number | null;
  overtimeEarnings: number;
  overtimeHours: number;
}

export interface MonthlyPayslipTrendPoint {
  payPeriodMonth: string;
  basicSalary: number;
  grossSalary: number;
  netSalary: number;
  overtimeEarnings: number;
  totalDeductions: number;
  netChangeFromPrevious: number | null;
}

export function validatePayslipFields(
  fields: PayslipExtractedFields
): PayslipExtractedFields {
  const month = fields.payPeriodMonth.trim();
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) {
    throw new Error('Payroll month must be selected in YYYY-MM format.');
  }

  const basicSalary = validateNonNegativeMoney(fields.basicSalary, 'Basic salary');
  const allowancesTotal = validateNonNegativeMoney(fields.allowancesTotal, 'Allowances');
  const bonusesTotal = validateNonNegativeMoney(fields.bonusesTotal, 'Bonuses');
  const overtimeHours = validateNonNegativeMoney(fields.overtimeHours, 'Overtime hours');
  const overtimeEarnings = validateNonNegativeMoney(
    fields.overtimeEarnings,
    'Overtime earnings'
  );
  const grossSalary = validateNonNegativeMoney(fields.grossSalary, 'Gross salary');
  const ssnitDeduction = validateNonNegativeMoney(fields.ssnitDeduction, 'SSNIT');
  const payeDeduction = validateNonNegativeMoney(fields.payeDeduction, 'PAYE');
  const otherDeductions = validateNonNegativeMoney(
    fields.otherDeductions,
    'Other deductions'
  );
  const netSalary = validateNonNegativeMoney(fields.netSalary, 'Net salary');

  if (grossSalary > 0 && netSalary > grossSalary) {
    throw new Error('Net salary cannot exceed gross salary.');
  }

  return {
    ...fields,
    payPeriodMonth: month,
    payPeriodLabel: fields.payPeriodLabel.trim() || month,
    employerName: fields.employerName.trim(),
    basicSalary,
    allowancesTotal,
    bonusesTotal,
    overtimeHours,
    overtimeEarnings,
    grossSalary,
    ssnitDeduction,
    payeDeduction,
    otherDeductions,
    netSalary,
  };
}

export function comparePayslipToStructure(
  payslip: PayslipRecord,
  salaryHistory: SalaryStructureRecord[]
): PayslipComparisonResult {
  const linked =
    (payslip.linkedSalaryStructureId
      ? salaryHistory.find((s) => s.id === payslip.linkedSalaryStructureId)
      : null) ?? getSalaryStructureForMonth(salaryHistory, payslip.verifiedData.payPeriodMonth);

  const summary = linked ? summarizeSalaryStructure(linked) : null;
  const actual = payslip.verifiedData;

  return {
    payslipId: payslip.id,
    payPeriodMonth: actual.payPeriodMonth,
    linkedStructureId: linked?.id ?? null,
    linkedStructureEffectiveDate: linked?.effectiveDate ?? null,
    expectedBasic: summary ? summary.basicSalary : null,
    actualBasic: actual.basicSalary,
    basicVariance: summary ? roundMoney(actual.basicSalary - summary.basicSalary) : null,
    expectedBaselineGross: summary ? summary.declaredGrossEarnings : null,
    actualGross: actual.grossSalary,
    grossVariance: summary
      ? roundMoney(actual.grossSalary - summary.declaredGrossEarnings)
      : null,
    expectedBaselineNet:
      payslip.forecastedNetReference ?? (summary ? summary.declaredBaselineNet : null),
    actualNet: actual.netSalary,
    netVariance:
      payslip.forecastedNetReference !== null
        ? roundMoney(actual.netSalary - payslip.forecastedNetReference)
        : summary
          ? roundMoney(actual.netSalary - summary.declaredBaselineNet)
          : null,
    overtimeEarnings: actual.overtimeEarnings,
    overtimeHours: actual.overtimeHours,
  };
}

export function buildMonthlyPayslipTrends(
  payslips: PayslipRecord[]
): MonthlyPayslipTrendPoint[] {
  const sorted = [...payslips].sort((a, b) =>
    a.verifiedData.payPeriodMonth.localeCompare(b.verifiedData.payPeriodMonth)
  );

  return sorted.map((p, index) => {
    const d = p.verifiedData;
    const prev = index > 0 ? sorted[index - 1].verifiedData : null;
    const totalDeductions = roundMoney(
      d.ssnitDeduction + d.payeDeduction + d.otherDeductions
    );
    return {
      payPeriodMonth: d.payPeriodMonth,
      basicSalary: d.basicSalary,
      grossSalary: d.grossSalary,
      netSalary: d.netSalary,
      overtimeEarnings: d.overtimeEarnings,
      totalDeductions,
      netChangeFromPrevious: prev ? roundMoney(d.netSalary - prev.netSalary) : null,
    };
  });
}

export class PayslipService {
  private readonly db: SalaryPilotDatabase;

  constructor(db: SalaryPilotDatabase = appDatabase) {
    this.db = db;
  }

  async saveVerifiedPayslip(
    session: UnlockedSession,
    input: SavePayslipInput
  ): Promise<{ session: UnlockedSession; saved: PayslipRecord }> {
    const verified = validatePayslipFields(input.verifiedData);
    const now = new Date().toISOString();

    const linkedStructure = getSalaryStructureForMonth(
      session.vault.salaryHistory,
      verified.payPeriodMonth
    );
    const baselineSummary = linkedStructure
      ? summarizeSalaryStructure(linkedStructure)
      : null;

    const matchingSnapshot = (session.vault.forecastSnapshots ?? []).find(
      (s) => s.payrollMonth === verified.payPeriodMonth
    );

    const record: PayslipRecord = {
      id: randomId(),
      fileName: input.fileName.trim() || 'manual-payslip',
      fileFormat: input.fileFormat,
      fileSizeBytes: Math.max(0, Math.round(input.fileSizeBytes)),
      previewDataUrl: input.previewDataUrl,
      extractedDraft: input.extractedDraft,
      verifiedData: verified,
      userConfirmedAt: now,
      linkedSalaryStructureId: linkedStructure?.id ?? null,
      forecastedNetReference: matchingSnapshot
        ? matchingSnapshot.likelyNet
        : baselineSummary
          ? baselineSummary.declaredBaselineNet
          : null,
      notes: (input.notes ?? '').trim(),
      createdAt: now,
      updatedAt: now,
    };

    const nextPayslips = [...session.vault.payslips, record].sort((a, b) =>
      b.verifiedData.payPeriodMonth.localeCompare(a.verifiedData.payPeriodMonth)
    );

    const nextVault: FinancialVaultData = {
      ...session.vault,
      payslips: nextPayslips,
      lastUpdatedAt: now,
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
      saved: record,
    };
  }

  async updateVerifiedPayslip(
    session: UnlockedSession,
    payslipId: string,
    updatedFields: PayslipExtractedFields,
    notes?: string
  ): Promise<UnlockedSession> {
    const verified = validatePayslipFields(updatedFields);
    const now = new Date().toISOString();
    const linkedStructure = getSalaryStructureForMonth(
      session.vault.salaryHistory,
      verified.payPeriodMonth
    );
    const baselineSummary = linkedStructure
      ? summarizeSalaryStructure(linkedStructure)
      : null;

    let found = false;
    const nextPayslips = session.vault.payslips.map((p) => {
      if (p.id !== payslipId) return p;
      found = true;
      return {
        ...p,
        verifiedData: verified,
        linkedSalaryStructureId: linkedStructure?.id ?? p.linkedSalaryStructureId,
        forecastedNetReference: baselineSummary
          ? baselineSummary.declaredBaselineNet
          : p.forecastedNetReference,
        notes: notes !== undefined ? notes.trim() : p.notes,
        userConfirmedAt: now,
        updatedAt: now,
      };
    });

    if (!found) {
      throw new Error('Payslip record not found.');
    }

    const nextVault: FinancialVaultData = {
      ...session.vault,
      payslips: nextPayslips.sort((a, b) =>
        b.verifiedData.payPeriodMonth.localeCompare(a.verifiedData.payPeriodMonth)
      ),
      lastUpdatedAt: now,
    };

    const encrypted = await encryptJson(nextVault, session.dekBytes);
    await this.db.saveEncryptedVault({
      accountId: session.accountId,
      schemaVersion: nextVault.schemaVersion,
      payload: encrypted,
      updatedAt: now,
    });

    return {
      ...session,
      vault: nextVault,
    };
  }

  async deletePayslip(session: UnlockedSession, payslipId: string): Promise<UnlockedSession> {
    const now = new Date().toISOString();
    const nextPayslips = session.vault.payslips.filter((p) => p.id !== payslipId);
    const nextVault: FinancialVaultData = {
      ...session.vault,
      payslips: nextPayslips,
      lastUpdatedAt: now,
    };

    const encrypted = await encryptJson(nextVault, session.dekBytes);
    await this.db.saveEncryptedVault({
      accountId: session.accountId,
      schemaVersion: nextVault.schemaVersion,
      payload: encrypted,
      updatedAt: now,
    });

    return {
      ...session,
      vault: nextVault,
    };
  }
}

export const payslipService = new PayslipService();
