import { randomId } from '../crypto/vaultCrypto';
import { SalaryPilotDatabase, appDatabase } from '../db/database';
import type {
  LicenseRecord,
  PlatformPersonality,
  RegisteredDeviceRecord,
  SubscriptionBillingCycle,
  SubscriptionHistoryEvent,
  SubscriptionTier,
} from '../types/domain';
import {
  checkAndAdvanceClockCheckpoint,
  getOrRegisterLocalDeviceId,
  verifySignedOfflineLicense,
  type OfflineLicenseVerificationResult,
} from './offlineLicense';
import {
  defaultPaymentProvider,
  type GhanaPaymentChannel,
  type PaymentCheckoutResult,
  type PaymentProviderAdapter,
  type PaymentVerificationResult,
} from './paymentProvider';
import {
  DEFAULT_COMMERCIAL_CATALOG,
  getTierRank,
  type CommercialCatalogConfig,
} from './subscriptionConfig';

const DAY_MS = 86_400_000;

function addDaysIso(fromMs: number, days: number): string {
  return new Date(fromMs + days * DAY_MS).toISOString();
}

function cycleDurationDays(cycle: SubscriptionBillingCycle): number {
  return cycle === 'annual' ? 365 : 30;
}

export interface PaymentActivationOutcome {
  activated: boolean;
  license: LicenseRecord;
  checkout: PaymentCheckoutResult | null;
  verification: PaymentVerificationResult | null;
  message: string;
}

export interface OfflineTokenApplicationOutcome {
  applied: boolean;
  license: LicenseRecord;
  verification: OfflineLicenseVerificationResult;
}

export class SubscriptionService {
  private readonly db: SalaryPilotDatabase;
  private readonly catalog: CommercialCatalogConfig;

  constructor(
    db: SalaryPilotDatabase = appDatabase,
    catalog: CommercialCatalogConfig = DEFAULT_COMMERCIAL_CATALOG
  ) {
    this.db = db;
    this.catalog = catalog;
  }

  getCatalog(): CommercialCatalogConfig {
    return this.catalog;
  }

  async getOrInitializeLicense(accountId: string, nowMs: number = Date.now()): Promise<LicenseRecord> {
    const existing = await this.db.getLicense(accountId);
    if (existing) {
      return existing;
    }

    const nowIso = new Date(nowMs).toISOString();
    const initial: LicenseRecord = {
      accountId,
      tier: 'basic',
      billingCycle: 'monthly',
      status: 'active',
      currency: this.catalog.currencyCode,
      startedAt: nowIso,
      expiresAt: null,
      graceEndsAt: null,
      trialEndsAt: null,
      cancelledAt: null,
      offlineToken: null,
      registeredDevices: [],
      history: [
        {
          id: randomId(),
          timestamp: nowIso,
          action: 'activated',
          toTier: 'basic',
          billingCycle: 'monthly',
          notes: 'Initialized Basic free tier.',
        },
      ],
      updatedAt: nowIso,
    };
    await this.db.saveLicense(initial);
    return initial;
  }

  private appendHistory(
    license: LicenseRecord,
    event: Omit<SubscriptionHistoryEvent, 'id'>
  ): SubscriptionHistoryEvent[] {
    const existing = license.history ?? [];
    return [
      {
        id: randomId(),
        ...event,
      },
      ...existing,
    ].slice(0, 100);
  }

  async startTrial(
    accountId: string,
    tier: 'pro' | 'premium',
    billingCycle: SubscriptionBillingCycle = 'monthly',
    nowMs: number = Date.now()
  ): Promise<LicenseRecord> {
    const current = await this.getOrInitializeLicense(accountId, nowMs);
    const plan = this.catalog.plans[tier];
    const trialDays = Math.max(1, plan.trialDurationDays || 14);
    const nowIso = new Date(nowMs).toISOString();
    const trialEndsAt = addDaysIso(nowMs, trialDays);

    const next: LicenseRecord = {
      ...current,
      tier,
      billingCycle,
      status: 'trial',
      currency: this.catalog.currencyCode,
      startedAt: nowIso,
      trialEndsAt,
      expiresAt: trialEndsAt,
      graceEndsAt: null,
      cancelledAt: null,
      history: this.appendHistory(current, {
        timestamp: nowIso,
        action: 'trial_started',
        fromTier: current.tier,
        toTier: tier,
        billingCycle,
        notes: `Started ${trialDays}-day ${plan.name} trial.`,
      }),
      updatedAt: nowIso,
    };
    await this.db.saveLicense(next);
    return next;
  }

  async activatePlan(
    accountId: string,
    tier: SubscriptionTier,
    billingCycle: SubscriptionBillingCycle,
    options?: {
      notes?: string;
      nowMs?: number;
    }
  ): Promise<LicenseRecord> {
    const nowMs = options?.nowMs ?? Date.now();
    const current = await this.getOrInitializeLicense(accountId, nowMs);
    const plan = this.catalog.plans[tier];
    const nowIso = new Date(nowMs).toISOString();
    const expiresAt = tier === 'basic' ? null : addDaysIso(nowMs, cycleDurationDays(billingCycle));
    const graceEndsAt =
      tier === 'basic' || !expiresAt
        ? null
        : addDaysIso(Date.parse(expiresAt), plan.gracePeriodDays);

    const next: LicenseRecord = {
      ...current,
      tier,
      billingCycle,
      status: 'active',
      currency: this.catalog.currencyCode,
      startedAt: nowIso,
      expiresAt,
      graceEndsAt,
      trialEndsAt: null,
      cancelledAt: null,
      history: this.appendHistory(current, {
        timestamp: nowIso,
        action: 'activated',
        fromTier: current.tier,
        toTier: tier,
        billingCycle,
        notes: options?.notes ?? `Activated ${plan.name} (${billingCycle}).`,
      }),
      updatedAt: nowIso,
    };
    await this.db.saveLicense(next);
    return next;
  }

  async renewPlan(accountId: string, nowMs: number = Date.now()): Promise<LicenseRecord> {
    const current = await this.getOrInitializeLicense(accountId, nowMs);
    const plan = this.catalog.plans[current.tier];
    const nowIso = new Date(nowMs).toISOString();

    if (current.tier === 'basic') {
      const next: LicenseRecord = {
        ...current,
        status: 'active',
        updatedAt: nowIso,
      };
      await this.db.saveLicense(next);
      return next;
    }

    const baseAnchorMs =
      current.expiresAt && Date.parse(current.expiresAt) > nowMs
        ? Date.parse(current.expiresAt)
        : nowMs;
    const expiresAt = addDaysIso(baseAnchorMs, cycleDurationDays(current.billingCycle));
    const graceEndsAt = addDaysIso(Date.parse(expiresAt), plan.gracePeriodDays);

    const next: LicenseRecord = {
      ...current,
      status: 'active',
      expiresAt,
      graceEndsAt,
      trialEndsAt: null,
      cancelledAt: null,
      history: this.appendHistory(current, {
        timestamp: nowIso,
        action: 'renewed',
        fromTier: current.tier,
        toTier: current.tier,
        billingCycle: current.billingCycle,
        notes: `Renewed ${plan.name} (${current.billingCycle}) through ${expiresAt.slice(0, 10)}.`,
      }),
      updatedAt: nowIso,
    };
    await this.db.saveLicense(next);
    return next;
  }

  async changePlanTier(
    accountId: string,
    targetTier: SubscriptionTier,
    targetCycle: SubscriptionBillingCycle,
    nowMs: number = Date.now()
  ): Promise<LicenseRecord> {
    const current = await this.getOrInitializeLicense(accountId, nowMs);
    const prevRank = getTierRank(current.tier);
    const nextRank = getTierRank(targetTier);
    const action = nextRank >= prevRank ? 'upgraded' : 'downgraded';
    const plan = this.catalog.plans[targetTier];
    const nowIso = new Date(nowMs).toISOString();

    const expiresAt =
      targetTier === 'basic' ? null : addDaysIso(nowMs, cycleDurationDays(targetCycle));
    const graceEndsAt =
      targetTier === 'basic' || !expiresAt
        ? null
        : addDaysIso(Date.parse(expiresAt), plan.gracePeriodDays);

    const next: LicenseRecord = {
      ...current,
      tier: targetTier,
      billingCycle: targetCycle,
      status: 'active',
      currency: this.catalog.currencyCode,
      expiresAt,
      graceEndsAt,
      trialEndsAt: null,
      cancelledAt: null,
      history: this.appendHistory(current, {
        timestamp: nowIso,
        action,
        fromTier: current.tier,
        toTier: targetTier,
        billingCycle: targetCycle,
        notes: `${action === 'upgraded' ? 'Upgraded' : 'Downgraded'} from ${current.tier} to ${targetTier} (${targetCycle}).`,
      }),
      updatedAt: nowIso,
    };
    await this.db.saveLicense(next);
    return next;
  }

  async cancelSubscription(
    accountId: string,
    reason: string = 'Cancelled by user.',
    nowMs: number = Date.now()
  ): Promise<LicenseRecord> {
    const current = await this.getOrInitializeLicense(accountId, nowMs);
    const nowIso = new Date(nowMs).toISOString();

    const next: LicenseRecord = {
      ...current,
      status: 'cancelled',
      cancelledAt: nowIso,
      history: this.appendHistory(current, {
        timestamp: nowIso,
        action: 'cancelled',
        fromTier: current.tier,
        toTier: current.tier,
        billingCycle: current.billingCycle,
        notes: reason,
      }),
      updatedAt: nowIso,
    };
    await this.db.saveLicense(next);
    return next;
  }

  /**
   * Transitions active/trial subscriptions into grace_period or expired based on current time
   * without touching any encrypted financial vault records.
   */
  async refreshLicenseStatusFromClock(
    accountId: string,
    nowMs: number = Date.now()
  ): Promise<LicenseRecord> {
    const current = await this.getOrInitializeLicense(accountId, nowMs);
    const nowIso = new Date(nowMs).toISOString();

    if (current.tier === 'basic' && !current.expiresAt) {
      return current;
    }

    let nextStatus = current.status;
    if (current.status === 'trial' && current.trialEndsAt) {
      if (nowMs > Date.parse(current.trialEndsAt)) {
        nextStatus = 'expired';
      }
    } else if (
      (current.status === 'active' || current.status === 'grace_period') &&
      current.expiresAt
    ) {
      const expMs = Date.parse(current.expiresAt);
      const graceMs = current.graceEndsAt ? Date.parse(current.graceEndsAt) : expMs;
      if (nowMs > graceMs) {
        nextStatus = 'expired';
      } else if (nowMs > expMs) {
        nextStatus = 'grace_period';
      }
    }

    if (nextStatus === current.status) {
      return current;
    }

    const action = nextStatus === 'grace_period' ? 'grace_entered' : 'expired';
    const next: LicenseRecord = {
      ...current,
      status: nextStatus,
      history: this.appendHistory(current, {
        timestamp: nowIso,
        action,
        fromTier: current.tier,
        toTier: current.tier,
        billingCycle: current.billingCycle,
        notes:
          nextStatus === 'grace_period'
            ? 'Subscription term ended; entered renewal grace period.'
            : 'Subscription and grace period ended.',
      }),
      updatedAt: nowIso,
    };
    await this.db.saveLicense(next);
    return next;
  }

  /**
   * Attempts checkout + verification through the configured Ghanaian PaymentProviderAdapter.
   * With default UnconfiguredGhanaPaymentProvider, transparently refuses simulated charges.
   */
  async verifyPaymentAndActivate(params: {
    accountId: string;
    email: string;
    tier: SubscriptionTier;
    billingCycle: SubscriptionBillingCycle;
    channel: GhanaPaymentChannel;
    paymentReference?: string;
    adapter?: PaymentProviderAdapter;
    nowMs?: number;
  }): Promise<PaymentActivationOutcome> {
    const adapter = params.adapter ?? defaultPaymentProvider;
    const nowMs = params.nowMs ?? Date.now();
    const current = await this.getOrInitializeLicense(params.accountId, nowMs);
    const plan = this.catalog.plans[params.tier];
    const price =
      params.billingCycle === 'annual' ? plan.annualPrice : plan.monthlyPrice;

    if (!adapter.isConfigured) {
      const checkout = await adapter.initiateCheckout({
        accountId: params.accountId,
        email: params.email,
        tier: params.tier,
        billingCycle: params.billingCycle,
        currency: this.catalog.currencyCode,
        amount: price ?? 0,
        channel: params.channel,
      });
      return {
        activated: false,
        license: current,
        checkout,
        verification: null,
        message: checkout.message,
      };
    }

    if (price === null) {
      return {
        activated: false,
        license: current,
        checkout: null,
        verification: null,
        message:
          'Commercial pricing for this tier is not yet finalized in subscription configuration.',
      };
    }

    let reference = params.paymentReference?.trim() || '';
    let checkout: PaymentCheckoutResult | null = null;
    if (!reference) {
      checkout = await adapter.initiateCheckout({
        accountId: params.accountId,
        email: params.email,
        tier: params.tier,
        billingCycle: params.billingCycle,
        currency: this.catalog.currencyCode,
        amount: price,
        channel: params.channel,
      });
      if (!checkout.initiated || !checkout.reference) {
        return {
          activated: false,
          license: current,
          checkout,
          verification: null,
          message: checkout.message,
        };
      }
      reference = checkout.reference;
    }

    const verification = await adapter.verifyTransaction(reference);
    if (!verification.verified) {
      return {
        activated: false,
        license: current,
        checkout,
        verification,
        message: verification.message,
      };
    }

    const nowIso = new Date(nowMs).toISOString();
    const expiresAt =
      params.tier === 'basic'
        ? null
        : addDaysIso(nowMs, cycleDurationDays(params.billingCycle));
    const graceEndsAt =
      params.tier === 'basic' || !expiresAt
        ? null
        : addDaysIso(Date.parse(expiresAt), plan.gracePeriodDays);

    const next: LicenseRecord = {
      ...current,
      tier: params.tier,
      billingCycle: params.billingCycle,
      status: 'active',
      currency: verification.currency || this.catalog.currencyCode,
      startedAt: nowIso,
      expiresAt,
      graceEndsAt,
      trialEndsAt: null,
      cancelledAt: null,
      history: this.appendHistory(current, {
        timestamp: nowIso,
        action: 'payment_verified',
        fromTier: current.tier,
        toTier: params.tier,
        billingCycle: params.billingCycle,
        notes: `Verified payment ref ${verification.reference} via ${adapter.displayName}.`,
      }),
      updatedAt: nowIso,
    };
    await this.db.saveLicense(next);

    return {
      activated: true,
      license: next,
      checkout,
      verification,
      message: `Payment verified and ${plan.name} activated.`,
    };
  }

  /**
   * Verifies a signed SPG1 offline license token using public key ONLY, checks clock checkpoints
   * and device limits, and updates the isolated `licensing` store (never touching `financial_vault`).
   */
  async applyOfflineLicenseToken(params: {
    accountId: string;
    email: string;
    token: string;
    deviceLabel?: string;
    platform?: PlatformPersonality | 'web';
    publicKeyJwk?: JsonWebKey;
    nowMs?: number;
  }): Promise<OfflineTokenApplicationOutcome> {
    const nowMs = params.nowMs ?? Date.now();
    const current = await this.getOrInitializeLicense(params.accountId, nowMs);
    const deviceId = await getOrRegisterLocalDeviceId(this.db);
    const clock = await checkAndAdvanceClockCheckpoint(this.db, nowMs);

    const existingDevices = current.registeredDevices ?? [];
    const verification = await verifySignedOfflineLicense({
      token: params.token,
      accountId: params.accountId,
      email: params.email,
      deviceId,
      registeredDeviceIds: existingDevices.map((d) => d.deviceId),
      publicKeyJwk: params.publicKeyJwk,
      nowMs,
      clockTamperDetected: clock.tampered,
    });

    const nowIso = new Date(nowMs).toISOString();

    if (!verification.ok || !verification.payload) {
      if (verification.status === 'expired' && current.offlineToken === params.token.trim()) {
        const expiredLicense: LicenseRecord = {
          ...current,
          status: 'expired',
          history: this.appendHistory(current, {
            timestamp: nowIso,
            action: 'expired',
            fromTier: current.tier,
            toTier: current.tier,
            billingCycle: current.billingCycle,
            notes: verification.reason,
          }),
          updatedAt: nowIso,
        };
        await this.db.saveLicense(expiredLicense);
        return {
          applied: false,
          license: expiredLicense,
          verification,
        };
      }

      return {
        applied: false,
        license: current,
        verification,
      };
    }

    const payload = verification.payload;
    const updatedDevices: RegisteredDeviceRecord[] = existingDevices.some(
      (d) => d.deviceId === deviceId
    )
      ? existingDevices.map((d) =>
          d.deviceId === deviceId ? { ...d, lastSeenAt: nowIso } : d
        )
      : [
          ...existingDevices,
          {
            deviceId,
            deviceLabel: params.deviceLabel?.trim() || 'This Device',
            platform: params.platform ?? 'web',
            registeredAt: nowIso,
            lastSeenAt: nowIso,
          },
        ];

    const next: LicenseRecord = {
      ...current,
      tier: payload.tier,
      billingCycle: payload.billingCycle,
      status: verification.status === 'grace_period' ? 'grace_period' : 'active',
      currency: this.catalog.currencyCode,
      startedAt: payload.issuedAt,
      expiresAt: payload.expiresAt,
      graceEndsAt: verification.graceEndsAt,
      trialEndsAt: null,
      cancelledAt: null,
      offlineToken: params.token.trim(),
      registeredDevices: updatedDevices,
      history: this.appendHistory(current, {
        timestamp: nowIso,
        action: 'offline_license_applied',
        fromTier: current.tier,
        toTier: payload.tier,
        billingCycle: payload.billingCycle,
        notes: `Verified signed offline license (${payload.tokenId}) on device ${deviceId}.`,
      }),
      updatedAt: nowIso,
    };

    await this.db.saveLicense(next);
    return {
      applied: true,
      license: next,
      verification,
    };
  }

  async removeRegisteredDevice(accountId: string, deviceId: string): Promise<LicenseRecord> {
    const current = await this.getOrInitializeLicense(accountId);
    const nowIso = new Date().toISOString();
    const next: LicenseRecord = {
      ...current,
      registeredDevices: (current.registeredDevices ?? []).filter(
        (d) => d.deviceId !== deviceId
      ),
      updatedAt: nowIso,
    };
    await this.db.saveLicense(next);
    return next;
  }
}

export const subscriptionService = new SubscriptionService();
