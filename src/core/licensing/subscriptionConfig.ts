import type {
  SubscriptionBillingCycle,
  SubscriptionTier,
} from '../types/domain';

export interface PlanEntitlementLimits {
  maxDevices: number;
  maxHistoricalPayslips: number | null; // null = unlimited
  maxSavedForecastSnapshots: number | null;
  maxDepartmentPolicies: number | null;
  aiPayslipExtraction: boolean;
  advancedForecastAnalytics: boolean;
  offlineLicenseSupported: boolean;
  prioritySupport: boolean;
}

export interface SubscriptionPlanDefinition {
  tier: SubscriptionTier;
  name: string;
  tagline: string;
  /**
   * Unconfirmed commercial prices remain null until configured by the business.
   * Never hardcode unconfirmed prices as finalized production rates.
   */
  monthlyPrice: number | null;
  annualPrice: number | null;
  trialDurationDays: number;
  gracePeriodDays: number;
  limits: PlanEntitlementLimits;
  highlights: string[];
}

export interface CommercialCatalogConfig {
  currencyCode: string;
  currencySymbol: string;
  pricingFinalized: boolean;
  plans: Record<SubscriptionTier, SubscriptionPlanDefinition>;
}

export const DEFAULT_COMMERCIAL_CATALOG: CommercialCatalogConfig = {
  currencyCode: 'GHS',
  currencySymbol: 'GH₵',
  pricingFinalized: false,
  plans: {
    basic: {
      tier: 'basic',
      name: 'Basic',
      tagline: 'Core personal salary tracking, Ghana payroll calculation & encrypted vault.',
      monthlyPrice: 0,
      annualPrice: 0,
      trialDurationDays: 0,
      gracePeriodDays: 7,
      limits: {
        maxDevices: 1,
        maxHistoricalPayslips: 12,
        maxSavedForecastSnapshots: 6,
        maxDepartmentPolicies: 3,
        aiPayslipExtraction: false,
        advancedForecastAnalytics: false,
        offlineLicenseSupported: false,
        prioritySupport: false,
      },
      highlights: [
        'Encrypted local AES-256-GCM financial vault',
        'Official Ghana SSNIT & GRA PAYE calculator',
        'Target doughnut chart & Minimum/Likely/Maximum forecast',
        'Manual & offline PDF/text payslip ledger (up to 12)',
        'Full encrypted backup export & account deletion anytime',
      ],
    },
    pro: {
      tier: 'pro',
      name: 'Pro',
      tagline: 'Unlimited payslip history, AI-assisted extraction & offline desktop/mobile licensing.',
      monthlyPrice: null,
      annualPrice: null,
      trialDurationDays: 14,
      gracePeriodDays: 7,
      limits: {
        maxDevices: 2,
        maxHistoricalPayslips: null,
        maxSavedForecastSnapshots: null,
        maxDepartmentPolicies: 10,
        aiPayslipExtraction: true,
        advancedForecastAnalytics: true,
        offlineLicenseSupported: true,
        prioritySupport: false,
      },
      highlights: [
        'Everything in Basic plus unlimited payslips & forecast snapshots',
        'Consented AI-assisted payslip extraction (PDF/JPG/PNG)',
        'Up to 10 custom department shift & overtime policies',
        'Signed offline license support across 2 registered devices',
      ],
    },
    premium: {
      tier: 'premium',
      name: 'Premium',
      tagline: 'Multi-device commercial tier with unlimited policies & priority onboarding.',
      monthlyPrice: null,
      annualPrice: null,
      trialDurationDays: 14,
      gracePeriodDays: 14,
      limits: {
        maxDevices: 5,
        maxHistoricalPayslips: null,
        maxSavedForecastSnapshots: null,
        maxDepartmentPolicies: null,
        aiPayslipExtraction: true,
        advancedForecastAnalytics: true,
        offlineLicenseSupported: true,
        prioritySupport: true,
      },
      highlights: [
        'Everything in Pro across up to 5 registered devices',
        'Unlimited employer department & employee-category schedules',
        '14-day offline & renewal grace period',
        'Priority technical support',
      ],
    },
  },
};

export function createCommercialCatalog(
  overrides?: Partial<{
    currencyCode: string;
    currencySymbol: string;
    pricingFinalized: boolean;
    planPrices: Partial<
      Record<SubscriptionTier, { monthlyPrice: number | null; annualPrice: number | null }>
    >;
  }>
): CommercialCatalogConfig {
  const base = structuredClone(DEFAULT_COMMERCIAL_CATALOG);
  if (!overrides) return base;
  if (overrides.currencyCode) base.currencyCode = overrides.currencyCode;
  if (overrides.currencySymbol) base.currencySymbol = overrides.currencySymbol;
  if (typeof overrides.pricingFinalized === 'boolean') {
    base.pricingFinalized = overrides.pricingFinalized;
  }
  if (overrides.planPrices) {
    for (const tier of ['basic', 'pro', 'premium'] as const) {
      const p = overrides.planPrices[tier];
      if (p) {
        base.plans[tier].monthlyPrice = p.monthlyPrice;
        base.plans[tier].annualPrice = p.annualPrice;
      }
    }
  }
  return base;
}

export function formatPlanPrice(
  plan: SubscriptionPlanDefinition,
  cycle: SubscriptionBillingCycle,
  catalog: CommercialCatalogConfig
): string {
  const price = cycle === 'annual' ? plan.annualPrice : plan.monthlyPrice;
  if (price === null) {
    return 'Pricing pending confirmation';
  }
  if (price === 0) {
    return `${catalog.currencySymbol}0.00 / ${cycle === 'annual' ? 'year' : 'month'}`;
  }
  const formatted = new Intl.NumberFormat('en-GH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(price);
  return `${catalog.currencySymbol}${formatted} / ${cycle === 'annual' ? 'year' : 'month'}`;
}

export function getTierRank(tier: SubscriptionTier): number {
  switch (tier) {
    case 'basic':
      return 0;
    case 'pro':
      return 1;
    case 'premium':
      return 2;
  }
}
