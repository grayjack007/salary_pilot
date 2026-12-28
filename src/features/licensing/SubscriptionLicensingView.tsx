import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  CreditCard,
  Key,
  Laptop,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { evaluateEntitlements } from '../../core/licensing/entitlementService';
import {
  getOrRegisterLocalDeviceId,
  refreshOfflineLicenseOnline,
} from '../../core/licensing/offlineLicense';
import { defaultPaymentProvider, type GhanaPaymentChannel } from '../../core/licensing/paymentProvider';
import { formatPlanPrice } from '../../core/licensing/subscriptionConfig';
import { subscriptionService } from '../../core/licensing/subscriptionService';
import { appDatabase } from '../../core/db/database';
import type {
  PlatformPersonality,
  SubscriptionBillingCycle,
  SubscriptionTier,
  UnlockedSession,
} from '../../core/types/domain';
import { Button, SurfaceCard, TextInput } from '../../components/ui/Primitives';

interface SubscriptionLicensingViewProps {
  session: UnlockedSession;
  platform: PlatformPersonality;
  onSessionUpdated: (next: UnlockedSession) => void;
}

const PLAN_TIERS: SubscriptionTier[] = ['basic', 'pro', 'premium'];

export const SubscriptionLicensingView: React.FC<SubscriptionLicensingViewProps> = ({
  session,
  platform,
  onSessionUpdated,
}) => {
  const catalog = subscriptionService.getCatalog();
  const [selectedCycle, setSelectedCycle] = useState<SubscriptionBillingCycle>(
    session.license.billingCycle ?? 'monthly'
  );
  const [paymentChannel, setPaymentChannel] = useState<GhanaPaymentChannel>('mobile_money');
  const [offlineTokenInput, setOfflineTokenInput] = useState('');
  const [deviceLabel, setDeviceLabel] = useState('Primary Workstation / Phone');
  const [localDeviceId, setLocalDeviceId] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);

  useEffect(() => {
    getOrRegisterLocalDeviceId(appDatabase)
      .then(setLocalDeviceId)
      .catch(() => {});
  }, []);

  const entitlements = evaluateEntitlements(session.license, catalog);

  const updateLicenseOnSession = (nextLicense: UnlockedSession['license']) => {
    onSessionUpdated({
      ...session,
      license: nextLicense,
    });
  };

  const handleStartTrial = async (tier: 'pro' | 'premium') => {
    setFeedback(null);
    setBusy(true);
    try {
      const next = await subscriptionService.startTrial(
        session.accountId,
        tier,
        selectedCycle
      );
      updateLicenseOnSession(next);
      setFeedback({
        type: 'success',
        text: `${catalog.plans[tier].name} 14-day evaluation trial started cleanly in local licensing storage.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to start trial.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleSelectPlan = async (tier: SubscriptionTier) => {
    setFeedback(null);
    setBusy(true);
    try {
      if (tier === 'basic') {
        const next = await subscriptionService.changePlanTier(
          session.accountId,
          'basic',
          selectedCycle
        );
        updateLicenseOnSession(next);
        setFeedback({
          type: 'success',
          text: 'Switched to Basic plan. All your encrypted financial records remain fully accessible.',
        });
        return;
      }

      // Paid plans require verified payment via configured Ghanaian PSP adapter (never simulated)
      const outcome = await subscriptionService.verifyPaymentAndActivate({
        accountId: session.accountId,
        email: session.email,
        tier,
        billingCycle: selectedCycle,
        channel: paymentChannel,
      });
      updateLicenseOnSession(outcome.license);
      setFeedback({
        type: outcome.activated ? 'success' : 'info',
        text: outcome.message,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to update subscription plan.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleCancelSubscription = async () => {
    setFeedback(null);
    setBusy(true);
    try {
      const next = await subscriptionService.cancelSubscription(
        session.accountId,
        'Cancelled from Subscription & Licensing settings.'
      );
      updateLicenseOnSession(next);
      setFeedback({
        type: 'info',
        text: 'Subscription cancelled. Premium features are restricted to Basic limits while all encrypted salary data remains viewable and exportable.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to cancel subscription.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleApplyOfflineToken = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!offlineTokenInput.trim()) return;
    setFeedback(null);
    setBusy(true);
    try {
      const outcome = await subscriptionService.applyOfflineLicenseToken({
        accountId: session.accountId,
        email: session.email,
        token: offlineTokenInput.trim(),
        deviceLabel,
        platform,
      });
      updateLicenseOnSession(outcome.license);
      if (outcome.applied) {
        setOfflineTokenInput('');
        setFeedback({
          type: 'success',
          text: outcome.verification.reason,
        });
      } else {
        setFeedback({
          type: 'error',
          text: outcome.verification.reason,
        });
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Offline license verification failed.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleCheckOnlineRefresh = async () => {
    setFeedback(null);
    setBusy(true);
    try {
      const res = await refreshOfflineLicenseOnline({
        refreshEndpoint: null,
        accountId: session.accountId,
        deviceId: localDeviceId,
        currentToken: session.license.offlineToken ?? '',
      });
      setFeedback({ type: res.refreshed ? 'success' : 'info', text: res.message });
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveDevice = async (deviceId: string) => {
    setBusy(true);
    try {
      const next = await subscriptionService.removeRegisteredDevice(session.accountId, deviceId);
      updateLicenseOnSession(next);
      setFeedback({ type: 'info', text: 'Device removed from license registry.' });
    } finally {
      setBusy(false);
    }
  };

  const history = session.license.history ?? [];
  const registeredDevices = session.license.registeredDevices ?? [];

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="font-display font-bold text-2xl text-slate-900 dark:text-white">
            Subscriptions &amp; Offline Licensing
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Manage commercial entitlements, currency display ({catalog.currencySymbol}), registered devices, and signed offline license tokens.
          </p>
        </div>

        {/* Billing Cycle Selector */}
        <div className="inline-flex rounded-lg border border-slate-200 dark:border-[#1E2E4D] bg-white dark:bg-[#0B1324] p-1">
          {(['monthly', 'annual'] as const).map((cycle) => {
            const active = selectedCycle === cycle;
            return (
              <button
                key={cycle}
                type="button"
                onClick={() => setSelectedCycle(cycle)}
                className={`min-h-[36px] px-3.5 py-1.5 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                  active
                    ? 'bg-blue-700 text-white dark:bg-blue-600'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {cycle === 'monthly' ? 'Monthly Billing' : 'Annual Billing'}
              </button>
            );
          })}
        </div>
      </div>

      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`p-4 rounded-xl border text-sm flex items-center gap-2.5 ${
            feedback.type === 'error'
              ? 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800 text-red-700 dark:text-red-300'
              : feedback.type === 'success'
                ? 'bg-green-50 dark:bg-green-950/40 border-green-200 dark:border-green-800 text-green-800 dark:text-green-300'
                : 'bg-blue-50 dark:bg-blue-950/40 border-blue-200 dark:border-blue-800 text-blue-800 dark:text-blue-200'
          }`}
        >
          {feedback.type === 'error' ? (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Current Entitlement Summary */}
      <SurfaceCard platform={platform} className="p-6 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-blue-700 dark:text-blue-400" />
              <h3 className="font-display font-semibold text-lg text-slate-900 dark:text-white">
                Current Plan: {catalog.plans[entitlements.accountTier].name} (Effective:{' '}
                {entitlements.planDefinition.name})
              </h3>
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {entitlements.statusSummary}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Your encrypted salary vault ({session.vault.salaryHistory.length} structures,{' '}
              {session.vault.payslips.length} payslips) stays accessible for viewing, encrypted backup export, JSON export, and deletion regardless of plan status.
            </p>
          </div>

          <div className="flex flex-wrap gap-2 shrink-0">
            {entitlements.accountTier !== 'basic' &&
              entitlements.effectiveStatus !== 'cancelled' && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  platform={platform}
                  disabled={busy}
                  onClick={handleCancelSubscription}
                >
                  Cancel Plan
                </Button>
              )}
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-4 border-t border-slate-200 dark:border-[#1E2E4D] text-xs">
          <div>
            <span className="text-slate-500 dark:text-slate-400 block">Registered Device Limit</span>
            <span className="font-mono font-semibold text-sm text-slate-900 dark:text-white">
              {registeredDevices.length} / {entitlements.limits.maxDevices}
            </span>
          </div>
          <div>
            <span className="text-slate-500 dark:text-slate-400 block">Payslip Ledger Quota</span>
            <span className="font-mono font-semibold text-sm text-slate-900 dark:text-white">
              {session.vault.payslips.length} /{' '}
              {entitlements.limits.maxHistoricalPayslips ?? 'Unlimited'}
            </span>
          </div>
          <div>
            <span className="text-slate-500 dark:text-slate-400 block">Forecast Snapshots</span>
            <span className="font-mono font-semibold text-sm text-slate-900 dark:text-white">
              {(session.vault.forecastSnapshots ?? []).length} /{' '}
              {entitlements.limits.maxSavedForecastSnapshots ?? 'Unlimited'}
            </span>
          </div>
          <div>
            <span className="text-slate-500 dark:text-slate-400 block">AI Payslip OCR</span>
            <span className="font-mono font-semibold text-sm text-slate-900 dark:text-white">
              {entitlements.limits.aiPayslipExtraction ? 'Enabled' : 'Basic Manual/PDF'}
            </span>
          </div>
        </div>
      </SurfaceCard>

      {/* Plan Catalog Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {PLAN_TIERS.map((tier) => {
          const plan = catalog.plans[tier];
          const isCurrent = entitlements.accountTier === tier && !entitlements.isExpiredOrCancelled;
          const priceDisplay = formatPlanPrice(plan, selectedCycle, catalog);

          return (
            <SurfaceCard
              key={tier}
              platform={platform}
              className={`p-6 flex flex-col justify-between space-y-5 ${
                isCurrent ? 'ring-2 ring-blue-700 dark:ring-yellow-400' : ''
              }`}
            >
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="font-display font-bold text-lg text-slate-900 dark:text-white">
                      {plan.name}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {plan.tagline}
                    </p>
                  </div>
                </div>

                <div className="pt-2 border-t border-slate-200 dark:border-[#1E2E4D]">
                  <p className="font-mono font-bold text-base text-slate-900 dark:text-white tabular-nums">
                    {priceDisplay}
                  </p>
                  {!catalog.pricingFinalized && tier !== 'basic' && (
                    <p className="text-[11px] text-yellow-700 dark:text-yellow-400 mt-0.5">
                      Commercial GH₵ pricing is configurable and awaiting final confirmation.
                    </p>
                  )}
                </div>

                <ul className="space-y-2 text-xs text-slate-700 dark:text-slate-300">
                  {plan.highlights.map((item) => (
                    <li key={item} className="flex items-start gap-2">
                      <CheckCircle2 className="w-3.5 h-3.5 text-green-600 dark:text-green-400 shrink-0 mt-0.5" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="space-y-2 pt-2">
                {tier !== 'basic' && (
                  <Button
                    type="button"
                    variant="accent"
                    size="sm"
                    fullWidth
                    platform={platform}
                    disabled={busy}
                    onClick={() => handleStartTrial(tier)}
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Start {plan.trialDurationDays}-Day Trial</span>
                  </Button>
                )}
                <Button
                  type="button"
                  variant={isCurrent ? 'secondary' : 'primary'}
                  size="sm"
                  fullWidth
                  platform={platform}
                  disabled={busy}
                  onClick={() => handleSelectPlan(tier)}
                >
                  <CreditCard className="w-3.5 h-3.5" />
                  <span>
                    {tier === 'basic'
                      ? isCurrent
                        ? 'Current Free Plan'
                        : 'Use Basic Free Tier'
                      : 'Verify Payment & Activate'}
                  </span>
                </Button>
              </div>
            </SurfaceCard>
          );
        })}
      </div>

      {/* Ghanaian Payment Gateway Readiness & Offline License Section */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <SurfaceCard platform={platform} className="p-6 space-y-4">
          <div className="flex items-center gap-2.5">
            <CreditCard className="w-5 h-5 text-blue-700 dark:text-blue-400" />
            <h3 className="font-display font-semibold text-base text-slate-900 dark:text-white">
              Ghanaian Payment Provider Readiness
            </h3>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            Adapter: <span className="font-semibold">{defaultPaymentProvider.displayName}</span>
          </p>
          <p className="text-xs text-slate-600 dark:text-slate-300">
            Live mobile money, card, and bank transfer charges remain intentionally deactivated until verified Ghanaian payment provider credentials are configured on the server. No simulated production billing is performed.
          </p>

          <div className="space-y-1.5">
            <label
              htmlFor="ghana-channel-select"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300"
            >
              Preferred Checkout Channel (When Configured)
            </label>
            <select
              id="ghana-channel-select"
              value={paymentChannel}
              onChange={(e) => setPaymentChannel(e.target.value as GhanaPaymentChannel)}
              className="w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-[#24365C] bg-white dark:bg-[#0B1324] px-3 text-sm"
            >
              <option value="mobile_money">Ghana Mobile Money (MTN / Telecel / AT)</option>
              <option value="card">Debit / Credit Card (GHS)</option>
              <option value="bank_transfer">Ghana Bank Transfer</option>
            </select>
          </div>
        </SurfaceCard>

        {/* Signed Offline License Activation */}
        <SurfaceCard platform={platform} className="p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <Key className="w-5 h-5 text-blue-700 dark:text-blue-400" />
              <h3 className="font-display font-semibold text-base text-slate-900 dark:text-white">
                Offline Signed License Activation
              </h3>
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              platform={platform}
              disabled={busy}
              onClick={handleCheckOnlineRefresh}
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Sync Online</span>
            </Button>
          </div>

          <p className="text-xs text-slate-600 dark:text-slate-400">
            Verified locally using ECDSA P-256 public-key cryptography only (zero private keys embedded in client code), with monotonic clock-tamper detection and device limit checks.
          </p>

          <form onSubmit={handleApplyOfflineToken} className="space-y-3">
            <TextInput
              label="This Device Label"
              value={deviceLabel}
              onChange={(e) => setDeviceLabel(e.target.value)}
            />
            <div className="space-y-1.5">
              <label
                htmlFor="offline-token-input"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Signed License Token (SPG1....)
              </label>
              <textarea
                id="offline-token-input"
                rows={3}
                value={offlineTokenInput}
                onChange={(e) => setOfflineTokenInput(e.target.value)}
                placeholder="Paste signed SPG1.<payload>.<signature> token"
                className="w-full rounded-lg border border-slate-300 dark:border-[#24365C] bg-white dark:bg-[#0B1324] p-2.5 text-xs font-mono text-slate-900 dark:text-slate-100"
              />
            </div>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              platform={platform}
              disabled={busy || !offlineTokenInput.trim()}
            >
              Verify &amp; Apply Offline License
            </Button>
          </form>
        </SurfaceCard>
      </div>

      {/* Registered Devices & Subscription History */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <SurfaceCard platform={platform} className="p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Laptop className="w-4 h-4 text-blue-700 dark:text-blue-400" />
            <h3 className="font-display font-semibold text-base text-slate-900 dark:text-white">
              Registered Devices ({registeredDevices.length})
            </h3>
          </div>
          {localDeviceId && (
            <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">
              Local Device ID: {localDeviceId}
            </p>
          )}
          {registeredDevices.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              No offline license devices registered yet.
            </p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-[#1E2E4D]">
              {registeredDevices.map((dev) => (
                <div
                  key={dev.deviceId}
                  className="py-3 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-slate-900 dark:text-white truncate">
                      {dev.deviceLabel} ({dev.platform})
                    </p>
                    <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {dev.deviceId}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemoveDevice(dev.deviceId)}
                    aria-label={`Remove device ${dev.deviceLabel}`}
                    className="min-h-[34px] min-w-[34px] rounded-lg hover:bg-red-50 dark:hover:bg-red-950/30 flex items-center justify-center text-red-600 dark:text-red-400 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </SurfaceCard>

        <SurfaceCard platform={platform} className="p-6 space-y-4">
          <h3 className="font-display font-semibold text-base text-slate-900 dark:text-white">
            Subscription Audit History ({history.length})
          </h3>
          {history.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              No subscription changes recorded yet.
            </p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-[#1E2E4D] max-h-[260px] overflow-y-auto">
              {history.map((ev) => (
                <div key={ev.id} className="py-2.5 text-xs space-y-0.5">
                  <div className="flex items-center justify-between gap-2 font-medium">
                    <span className="text-slate-900 dark:text-white capitalize">
                      {ev.action.replace(/_/g, ' ')} · {ev.toTier} ({ev.billingCycle})
                    </span>
                    <span className="text-slate-500 dark:text-slate-400 font-mono">
                      {ev.timestamp.slice(0, 10)}
                    </span>
                  </div>
                  <p className="text-slate-600 dark:text-slate-400">{ev.notes}</p>
                </div>
              ))}
            </div>
          )}
        </SurfaceCard>
      </div>
    </div>
  );
};
