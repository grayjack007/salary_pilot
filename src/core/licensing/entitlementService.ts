import type { LicenseRecord, SubscriptionStatus, SubscriptionTier } from '../types/domain';
import {
  DEFAULT_COMMERCIAL_CATALOG,
  type CommercialCatalogConfig,
  type PlanEntitlementLimits,
  type SubscriptionPlanDefinition,
} from './subscriptionConfig';

export interface EvaluatedEntitlements {
  accountTier: SubscriptionTier;
  effectiveTier: SubscriptionTier;
  effectiveStatus: SubscriptionStatus;
  planDefinition: SubscriptionPlanDefinition;
  limits: PlanEntitlementLimits;
  isTrial: boolean;
  isGracePeriod: boolean;
  isExpiredOrCancelled: boolean;
  daysUntilExpiry: number | null;
  daysLeftInGrace: number | null;
  statusSummary: string;
  /**
   * User data rights invariants: NEVER restricted regardless of subscription expiry,
   * cancellation, or offline license failures.
   */
  dataRights: {
    canViewFinancialData: true;
    canCalculatePayroll: true;
    canExportEncryptedBackup: true;
    canExportReadableJson: true;
    canDeleteAccountData: true;
  };
}

export interface QuotaCheckResult {
  allowed: boolean;
  currentCount: number;
  maxAllowed: number | null;
  reason: string | null;
}

function diffDaysCeil(fromMs: number, toMs: number): number {
  return Math.max(0, Math.ceil((toMs - fromMs) / 86_400_000));
}

/**
 * Resolves effective subscription status, active feature entitlements, and immutable user data rights
 * from a LicenseRecord and CommercialCatalogConfig.
 */
export function evaluateEntitlements(
  license: LicenseRecord | null | undefined,
  catalog: CommercialCatalogConfig = DEFAULT_COMMERCIAL_CATALOG,
  nowMs: number = Date.now()
): EvaluatedEntitlements {
  const baseLicense: LicenseRecord = license ?? {
    accountId: '',
    tier: 'basic',
    billingCycle: 'monthly',
    status: 'active',
    updatedAt: new Date(nowMs).toISOString(),
  };

  let effectiveStatus: SubscriptionStatus = baseLicense.status;
  let effectiveTier: SubscriptionTier = baseLicense.tier;
  let daysUntilExpiry: number | null = null;
  let daysLeftInGrace: number | null = null;

  const expiresMs = baseLicense.expiresAt ? Date.parse(baseLicense.expiresAt) : Number.NaN;
  const trialEndsMs = baseLicense.trialEndsAt ? Date.parse(baseLicense.trialEndsAt) : Number.NaN;
  const graceEndsMs = baseLicense.graceEndsAt ? Date.parse(baseLicense.graceEndsAt) : Number.NaN;

  if (baseLicense.status === 'trial') {
    if (!Number.isNaN(trialEndsMs)) {
      if (nowMs <= trialEndsMs) {
        daysUntilExpiry = diffDaysCeil(nowMs, trialEndsMs);
      } else {
        effectiveStatus = 'expired';
      }
    }
  } else if (baseLicense.status === 'active' || baseLicense.status === 'grace_period') {
    if (!Number.isNaN(expiresMs)) {
      if (nowMs <= expiresMs) {
        effectiveStatus = 'active';
        daysUntilExpiry = diffDaysCeil(nowMs, expiresMs);
      } else if (!Number.isNaN(graceEndsMs) && nowMs <= graceEndsMs) {
        effectiveStatus = 'grace_period';
        daysLeftInGrace = diffDaysCeil(nowMs, graceEndsMs);
      } else if (baseLicense.tier !== 'basic') {
        effectiveStatus = 'expired';
      }
    } else if (baseLicense.status === 'grace_period' && !Number.isNaN(graceEndsMs)) {
      if (nowMs <= graceEndsMs) {
        daysLeftInGrace = diffDaysCeil(nowMs, graceEndsMs);
      } else if (baseLicense.tier !== 'basic') {
        effectiveStatus = 'expired';
      }
    }
  }

  const isExpiredOrCancelled =
    effectiveStatus === 'expired' || effectiveStatus === 'cancelled';

  // Expired or cancelled paid plans gracefully step down to Basic capabilities
  // while keeping Basic useful and preserving full access to view, export, and delete financial records.
  if (isExpiredOrCancelled && baseLicense.tier !== 'basic') {
    effectiveTier = 'basic';
  }

  const planDefinition = catalog.plans[effectiveTier];

  let statusSummary = `${catalog.plans[baseLicense.tier].name} plan active.`;
  if (effectiveStatus === 'trial') {
    statusSummary = `${catalog.plans[baseLicense.tier].name} trial active${
      daysUntilExpiry !== null ? ` (${daysUntilExpiry} day${daysUntilExpiry === 1 ? '' : 's'} remaining)` : ''
    }.`;
  } else if (effectiveStatus === 'grace_period') {
    statusSummary = `${catalog.plans[baseLicense.tier].name} is in renewal/offline grace period${
      daysLeftInGrace !== null ? ` (${daysLeftInGrace} day${daysLeftInGrace === 1 ? '' : 's'} remaining)` : ''
    }.`;
  } else if (effectiveStatus === 'expired') {
    statusSummary = `${catalog.plans[baseLicense.tier].name} subscription expired. Premium features are restricted to Basic, while all your encrypted salary records remain viewable and exportable.`;
  } else if (effectiveStatus === 'cancelled') {
    statusSummary = `${catalog.plans[baseLicense.tier].name} subscription cancelled. Your encrypted salary vault remains fully viewable, exportable, and deletable.`;
  }

  return {
    accountTier: baseLicense.tier,
    effectiveTier,
    effectiveStatus,
    planDefinition,
    limits: planDefinition.limits,
    isTrial: effectiveStatus === 'trial',
    isGracePeriod: effectiveStatus === 'grace_period',
    isExpiredOrCancelled,
    daysUntilExpiry,
    daysLeftInGrace,
    statusSummary,
    dataRights: {
      canViewFinancialData: true,
      canCalculatePayroll: true,
      canExportEncryptedBackup: true,
      canExportReadableJson: true,
      canDeleteAccountData: true,
    },
  };
}

export function checkPayslipQuota(
  entitlements: EvaluatedEntitlements,
  currentPayslipCount: number
): QuotaCheckResult {
  const maxAllowed = entitlements.limits.maxHistoricalPayslips;
  if (maxAllowed === null || currentPayslipCount < maxAllowed) {
    return {
      allowed: true,
      currentCount: currentPayslipCount,
      maxAllowed,
      reason: null,
    };
  }
  return {
    allowed: false,
    currentCount: currentPayslipCount,
    maxAllowed,
    reason: `${entitlements.planDefinition.name} includes up to ${maxAllowed} stored payslips. Existing payslips remain viewable and exportable; upgrade to Pro or Premium for unlimited payslip history.`,
  };
}

export function checkForecastSnapshotQuota(
  entitlements: EvaluatedEntitlements,
  currentSnapshotCount: number
): QuotaCheckResult {
  const maxAllowed = entitlements.limits.maxSavedForecastSnapshots;
  if (maxAllowed === null || currentSnapshotCount < maxAllowed) {
    return {
      allowed: true,
      currentCount: currentSnapshotCount,
      maxAllowed,
      reason: null,
    };
  }
  return {
    allowed: false,
    currentCount: currentSnapshotCount,
    maxAllowed,
    reason: `${entitlements.planDefinition.name} includes up to ${maxAllowed} preserved forecast snapshots. Existing snapshots remain preserved; upgrade to Pro or Premium for unlimited snapshots.`,
  };
}

export function checkDepartmentPolicyQuota(
  entitlements: EvaluatedEntitlements,
  currentDepartmentCount: number
): QuotaCheckResult {
  const maxAllowed = entitlements.limits.maxDepartmentPolicies;
  if (maxAllowed === null || currentDepartmentCount <= maxAllowed) {
    return {
      allowed: true,
      currentCount: currentDepartmentCount,
      maxAllowed,
      reason: null,
    };
  }
  return {
    allowed: false,
    currentCount: currentDepartmentCount,
    maxAllowed,
    reason: `${entitlements.planDefinition.name} supports up to ${maxAllowed} custom department schedules. Upgrade to Pro or Premium for expanded employer department policies.`,
  };
}

export function checkAiPayslipExtractionEntitlement(
  entitlements: EvaluatedEntitlements
): { allowed: boolean; reason: string | null } {
  if (entitlements.limits.aiPayslipExtraction) {
    return { allowed: true, reason: null };
  }
  return {
    allowed: false,
    reason:
      'AI-assisted payslip OCR is a Pro/Premium feature. You can still upload PDF/JPG/PNG payslips, extract offline PDF text, paste text, or verify figures manually on Basic.',
  };
}
