import { roundMoney } from '../salary/salaryService';
import type { StatutoryRulePreferences } from '../types/domain';

export interface PayeTaxBand {
  label: string;
  sliceWidth: number; // Infinity for top bracket
  ratePercent: number;
}

export interface GhanaStatutoryRuleSet {
  id: 'gh-2024-act1111' | 'gh-2026-act1178';
  label: string;
  legalBasis: string;
  effectiveFrom: string; // YYYY-MM-DD
  effectiveTo: string | null; // YYYY-MM-DD or null if current
  employeeSsnitRatePercent: number;
  employerSsnitRatePercent: number;
  payeBands: PayeTaxBand[];
}

export interface PayeBandComputation {
  label: string;
  taxableSlice: number;
  ratePercent: number;
  taxAmount: number;
}

export interface SsnitCeilingRule {
  effectiveYear: number;
  effectiveFrom: string;
  maximumMonthlyInsurableBasic: number;
  minimumMonthlyInsurableFloor: number | null;
}

export const GHANA_SSNIT_INSURABLE_LIMITS: SsnitCeilingRule[] = [
  {
    effectiveYear: 2024,
    effectiveFrom: '2024-01-01',
    maximumMonthlyInsurableBasic: 52000,
    minimumMonthlyInsurableFloor: 490.05,
  },
  {
    effectiveYear: 2025,
    effectiveFrom: '2025-01-01',
    maximumMonthlyInsurableBasic: 61000,
    minimumMonthlyInsurableFloor: 495.5,
  },
  {
    effectiveYear: 2026,
    effectiveFrom: '2026-01-01',
    maximumMonthlyInsurableBasic: 69000,
    minimumMonthlyInsurableFloor: 587.8,
  },
];

export interface StatutoryDeductionResult {
  ruleSetId: string;
  ruleSetLabel: string;
  legalBasis: string;
  taxPaymentDateIso: string;
  ssnitBasisBasicSalary: number;
  ssnitInsurableCeiling: number | null;
  ssnitInsurableFloor: number | null;
  ssnitCeilingApplied: boolean;
  ssnitFloorApplied: boolean;
  employeeSsnitRatePercent: number;
  employerSsnitRatePercent: number;
  employeeSsnitAmount: number;
  employerSsnitAmount: number;
  tier3VoluntaryDeduction: number;
  taxReliefApplied: number;
  chargeableIncome: number;
  graduatedPayeAmount: number;
  bonusConcessionalTaxableSlice: number;
  bonusExcessPooledToPaye: number;
  bonusFinalTaxAmount: number;
  overtimeFinalTaxAmount: number;
  overtimePooledToPaye: number;
  payeAmount: number;
  payeBands: PayeBandComputation[];
}

/**
 * Verified official GRA PAYE and SSNIT (Act 766) statutory rule versions.
 */
export const GHANA_STATUTORY_RULE_SETS: GhanaStatutoryRuleSet[] = [
  {
    id: 'gh-2024-act1111',
    label: 'Ghana PAYE 2024–Aug 2026 (Act 1111)',
    legalBasis: 'Income Tax (Amendment) (No. 2) Act, 2023 (Act 1111) & National Pensions Act 766',
    effectiveFrom: '2024-01-01',
    effectiveTo: '2026-08-31',
    employeeSsnitRatePercent: 5.5,
    employerSsnitRatePercent: 13.0,
    payeBands: [
      { label: 'First GH₵490.00', sliceWidth: 490.0, ratePercent: 0 },
      { label: 'Next GH₵110.00', sliceWidth: 110.0, ratePercent: 5 },
      { label: 'Next GH₵130.00', sliceWidth: 130.0, ratePercent: 10 },
      { label: 'Next GH₵3,166.67', sliceWidth: 3166.67, ratePercent: 17.5 },
      { label: 'Next GH₵16,000.00', sliceWidth: 16000.0, ratePercent: 25 },
      { label: 'Next GH₵30,520.00', sliceWidth: 30520.0, ratePercent: 30 },
      { label: 'Exceeding GH₵50,416.67', sliceWidth: Number.POSITIVE_INFINITY, ratePercent: 35 },
    ],
  },
  {
    id: 'gh-2026-act1178',
    label: 'Ghana PAYE Sep 2026–Present (Act 1178)',
    legalBasis: 'Income Tax (Amendment) Act, 2026 (Act 1178) & National Pensions Act 766',
    effectiveFrom: '2026-09-01',
    effectiveTo: null,
    employeeSsnitRatePercent: 5.5,
    employerSsnitRatePercent: 13.0,
    payeBands: [
      { label: 'First GH₵588.00', sliceWidth: 588.0, ratePercent: 0 },
      { label: 'Next GH₵80.00', sliceWidth: 80.0, ratePercent: 5 },
      { label: 'Next GH₵100.00', sliceWidth: 100.0, ratePercent: 10 },
      { label: 'Next GH₵2,900.00', sliceWidth: 2900.0, ratePercent: 17.5 },
      { label: 'Next GH₵16,000.00', sliceWidth: 16000.0, ratePercent: 25 },
      { label: 'Next GH₵30,332.00', sliceWidth: 30332.0, ratePercent: 30 },
      { label: 'Exceeding GH₵50,000.00', sliceWidth: Number.POSITIVE_INFINITY, ratePercent: 35 },
    ],
  },
];

export function resolveSsnitCeilingForDate(referenceDateIso: string): SsnitCeilingRule {
  const sorted = [...GHANA_SSNIT_INSURABLE_LIMITS].sort((a, b) =>
    a.effectiveFrom.localeCompare(b.effectiveFrom)
  );
  let matched = sorted[0];
  for (const rule of sorted) {
    if (referenceDateIso >= rule.effectiveFrom) {
      matched = rule;
    }
  }
  return matched;
}

export function resolveStatutoryRuleSet(
  referenceDateIso: string,
  preferredId: StatutoryRulePreferences['activeRuleVersionId'] = 'auto_by_date'
): GhanaStatutoryRuleSet {
  if (preferredId !== 'auto_by_date') {
    const explicit = GHANA_STATUTORY_RULE_SETS.find((r) => r.id === preferredId);
    if (explicit) return explicit;
  }

  const matched = GHANA_STATUTORY_RULE_SETS.find(
    (rule) =>
      referenceDateIso >= rule.effectiveFrom &&
      (rule.effectiveTo === null || referenceDateIso <= rule.effectiveTo)
  );
  return matched ?? GHANA_STATUTORY_RULE_SETS[GHANA_STATUTORY_RULE_SETS.length - 1];
}

export function calculateGhanaPayeFromBands(
  chargeableIncome: number,
  ruleSet: GhanaStatutoryRuleSet
): { totalPaye: number; bands: PayeBandComputation[] } {
  let remaining = Math.max(0, chargeableIncome);
  const bands: PayeBandComputation[] = [];
  let total = 0;

  for (const band of ruleSet.payeBands) {
    if (remaining <= 0) {
      bands.push({
        label: band.label,
        taxableSlice: 0,
        ratePercent: band.ratePercent,
        taxAmount: 0,
      });
      continue;
    }

    const slice = Number.isFinite(band.sliceWidth)
      ? Math.min(remaining, band.sliceWidth)
      : remaining;
    const tax = roundMoney((slice * band.ratePercent) / 100);
    total = roundMoney(total + tax);
    remaining = roundMoney(remaining - slice);

    bands.push({
      label: band.label,
      taxableSlice: roundMoney(slice),
      ratePercent: band.ratePercent,
      taxAmount: tax,
    });
  }

  return { totalPaye: total, bands };
}

export function calculateGhanaStatutoryDeductions(params: {
  basicSalary: number;
  taxableCashEarnings: number;
  referenceDateIso: string;
  preferences: StatutoryRulePreferences;
  tier3VoluntaryAmount?: number;
  taxReliefAmount?: number;
  /** Optional bonus total in period for Act 896 / L.I. 2244 15%-annual-basic 5% final tax check. */
  bonusAmountInPeriod?: number;
  /** Optional prior cumulative qualifying bonuses already taxed in the same assessment year. */
  priorAnnualBonusesInYear?: number;
  /** Optional overtime total in period for junior-staff 5%/10% rule when enabled. */
  overtimeAmountInPeriod?: number;
  /** Optional explicit regular taxable cash earnings excluding bonuses and overtime. */
  regularCashEarningsBeforeBonusAndOvertime?: number;
}): StatutoryDeductionResult {
  const ruleSet = resolveStatutoryRuleSet(
    params.referenceDateIso,
    params.preferences.activeRuleVersionId
  );

  const empSsnitRate =
    params.preferences.customEmployeeSsnitRatePercent ?? ruleSet.employeeSsnitRatePercent;
  const erSsnitRate =
    params.preferences.customEmployerSsnitRatePercent ?? ruleSet.employerSsnitRatePercent;

  const rawBasic = Math.max(0, roundMoney(params.basicSalary));
  const limitRule = resolveSsnitCeilingForDate(params.referenceDateIso);
  const applyLimits = params.preferences.applySsnitInsurableCeiling !== false;
  let ssnitBasis = rawBasic;
  let ssnitCeilingApplied = false;
  let ssnitFloorApplied = false;

  if (applyLimits && rawBasic > 0) {
    if (rawBasic > limitRule.maximumMonthlyInsurableBasic) {
      ssnitBasis = limitRule.maximumMonthlyInsurableBasic;
      ssnitCeilingApplied = true;
    } else if (
      limitRule.minimumMonthlyInsurableFloor !== null &&
      rawBasic < limitRule.minimumMonthlyInsurableFloor
    ) {
      ssnitBasis = limitRule.minimumMonthlyInsurableFloor;
      ssnitFloorApplied = true;
    }
  }

  const employeeSsnitAmount = params.preferences.useOfficialGhanaStatutoryEngine
    ? roundMoney((ssnitBasis * empSsnitRate) / 100)
    : 0;
  const employerSsnitAmount = params.preferences.useOfficialGhanaStatutoryEngine
    ? roundMoney((ssnitBasis * erSsnitRate) / 100)
    : 0;

  const tier3VoluntaryDeduction = Math.max(0, roundMoney(params.tier3VoluntaryAmount ?? 0));
  const taxReliefApplied = Math.max(0, roundMoney(params.taxReliefAmount ?? 0));

  // Optional GRA Act 896 / L.I. 2244 Concessional Bonus Final Tax (5% up to 15% of annual basic)
  const periodBonus = Math.max(0, roundMoney(params.bonusAmountInPeriod ?? 0));
  let bonusConcessionalTaxableSlice = 0;
  let bonusExcessPooledToPaye = 0;
  let bonusFinalTaxAmount = 0;

  if (
    params.preferences.useOfficialGhanaStatutoryEngine &&
    params.preferences.enablePayeTaxCalculation &&
    params.preferences.includeOvertimeAndBonusInTaxablePay &&
    params.preferences.useConcessionalBonusTaxRule &&
    periodBonus > 0
  ) {
    const annualBasicThreshold = roundMoney(rawBasic * 12 * 0.15);
    const remainingBonusAllowance = Math.max(
      0,
      roundMoney(annualBasicThreshold - (params.priorAnnualBonusesInYear ?? 0))
    );
    bonusConcessionalTaxableSlice = Math.min(periodBonus, remainingBonusAllowance);
    bonusExcessPooledToPaye = roundMoney(periodBonus - bonusConcessionalTaxableSlice);
    bonusFinalTaxAmount = roundMoney(bonusConcessionalTaxableSlice * 0.05);
  }

  // Optional GRA Qualifying Junior Staff Overtime Tax (5% up to 50% basic, 10% excess when annual income <= GH₵18,000)
  const periodOvertime = Math.max(0, roundMoney(params.overtimeAmountInPeriod ?? 0));
  let overtimeRemovedFromMainPaye = 0;
  let overtimeFinalTaxAmount = 0;
  let overtimePooledToPaye = params.preferences.includeOvertimeAndBonusInTaxablePay
    ? periodOvertime
    : 0;

  const regularMonthlyIncome =
    params.regularCashEarningsBeforeBonusAndOvertime !== undefined
      ? Math.max(0, roundMoney(params.regularCashEarningsBeforeBonusAndOvertime))
      : params.preferences.includeOvertimeAndBonusInTaxablePay
        ? roundMoney(Math.max(0, params.taxableCashEarnings - periodBonus - periodOvertime))
        : Math.max(0, roundMoney(params.taxableCashEarnings));

  const annualizedRegularIncome = roundMoney(regularMonthlyIncome * 12);
  if (
    params.preferences.useOfficialGhanaStatutoryEngine &&
    params.preferences.enablePayeTaxCalculation &&
    params.preferences.includeOvertimeAndBonusInTaxablePay &&
    params.preferences.isQualifyingJuniorStaffOvertime &&
    periodOvertime > 0 &&
    annualizedRegularIncome <= 18000
  ) {
    const fiftyPctBasic = roundMoney(rawBasic * 0.5);
    const sliceAt5 = Math.min(periodOvertime, fiftyPctBasic);
    const excessAt10 = roundMoney(periodOvertime - sliceAt5);
    overtimeFinalTaxAmount = roundMoney(sliceAt5 * 0.05 + excessAt10 * 0.1);
    overtimeRemovedFromMainPaye = periodOvertime;
    overtimePooledToPaye = 0;
  }

  // Subtract separately-taxed final-tax bonus & junior-staff overtime from pooled PAYE cash earnings
  const pooledCashEarnings = params.preferences.includeOvertimeAndBonusInTaxablePay
    ? Math.max(
        0,
        roundMoney(
          params.taxableCashEarnings - bonusConcessionalTaxableSlice - overtimeRemovedFromMainPaye
        )
      )
    : regularMonthlyIncome;

  // Employee SSNIT & approved Tier 3/relief reduce chargeable income before PAYE
  const chargeableIncome = Math.max(
    0,
    roundMoney(
      pooledCashEarnings -
        employeeSsnitAmount -
        tier3VoluntaryDeduction -
        taxReliefApplied
    )
  );

  const payeComputed =
    params.preferences.useOfficialGhanaStatutoryEngine &&
    params.preferences.enablePayeTaxCalculation
      ? calculateGhanaPayeFromBands(chargeableIncome, ruleSet)
      : { totalPaye: 0, bands: [] };

  const totalIncomeTax = roundMoney(
    payeComputed.totalPaye + bonusFinalTaxAmount + overtimeFinalTaxAmount
  );

  return {
    ruleSetId: ruleSet.id,
    ruleSetLabel: ruleSet.label,
    legalBasis: ruleSet.legalBasis,
    taxPaymentDateIso: params.referenceDateIso,
    ssnitBasisBasicSalary: ssnitBasis,
    ssnitInsurableCeiling: applyLimits ? limitRule.maximumMonthlyInsurableBasic : null,
    ssnitInsurableFloor: applyLimits ? limitRule.minimumMonthlyInsurableFloor : null,
    ssnitCeilingApplied,
    ssnitFloorApplied,
    employeeSsnitRatePercent: empSsnitRate,
    employerSsnitRatePercent: erSsnitRate,
    employeeSsnitAmount,
    employerSsnitAmount,
    tier3VoluntaryDeduction,
    taxReliefApplied,
    chargeableIncome,
    graduatedPayeAmount: payeComputed.totalPaye,
    bonusConcessionalTaxableSlice,
    bonusExcessPooledToPaye,
    bonusFinalTaxAmount,
    overtimeFinalTaxAmount,
    overtimePooledToPaye,
    payeAmount: totalIncomeTax,
    payeBands: payeComputed.bands,
  };
}
