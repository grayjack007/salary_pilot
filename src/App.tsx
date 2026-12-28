import React, { useCallback, useEffect, useState } from 'react';
import { authService } from './core/auth/authService';
import { appDatabase } from './core/db/database';
import type { AppRoute, UnlockedSession } from './core/types/domain';
import { useThemeAndPlatform } from './design/hooks/useThemeAndPlatform';
import { ResponsiveAppShell } from './components/layout/ResponsiveAppShell';
import { AuthScreen } from './features/auth/AuthScreen';
import { PinUnlockScreen } from './features/auth/PinUnlockScreen';
import { AccountManagementView } from './features/workspace/AccountManagementView';
import { DashboardView } from './features/dashboard/DashboardView';
import { ForecastAnalyticsView } from './features/forecast/ForecastAnalyticsView';
import { SalaryProfileView } from './features/salary/SalaryProfileView';
import { PayslipManagerView } from './features/payslips/PayslipManagerView';
import { PayrollCalculatorView } from './features/calculator/PayrollCalculatorView';
import { SubscriptionLicensingView } from './features/licensing/SubscriptionLicensingView';
import { subscriptionService } from './core/licensing/subscriptionService';
import type { QuickNavigateFn, RouteNavigationIntent } from './features/navigation/quickActions';

type EntryScreenMode = 'loading' | 'auth' | 'pin_unlock' | 'workspace';

export default function App() {
  const {
    preferences,
    viewport,
    activePlatform,
    setTheme,
    setPlatformOverride,
  } = useThemeAndPlatform();

  const [mode, setMode] = useState<EntryScreenMode>('loading');
  const [session, setSession] = useState<UnlockedSession | null>(null);
  const [lastAccountId, setLastAccountId] = useState<string | undefined>(undefined);
  const [activeRoute, setActiveRoute] = useState<AppRoute>('overview');
  const [navIntent, setNavIntent] = useState<RouteNavigationIntent | null>(null);
  const [pinEnabledForSession, setPinEnabledForSession] = useState(false);

  const handleNavigateWithIntent: QuickNavigateFn = useCallback((route, intent) => {
    setNavIntent(intent ?? null);
    setActiveRoute(route);
  }, []);

  const checkStartupRoute = useCallback(async () => {
    try {
      await appDatabase.ensureReady();
      const accounts = await authService.listAccountSummaries();
      const pinAccount = accounts.find((a) => a.pinEnabled);
      if (pinAccount) {
        setLastAccountId(pinAccount.id);
        setMode('pin_unlock');
      } else {
        setMode('auth');
      }
    } catch {
      setMode('auth');
    }
  }, []);

  useEffect(() => {
    checkStartupRoute();
  }, [checkStartupRoute]);

  const refreshPinStatus = useCallback(async (accountId: string) => {
    try {
      const summary = await authService.getAccountSecuritySummary(accountId);
      setPinEnabledForSession(summary.pinEnabled);
    } catch {
      setPinEnabledForSession(false);
    }
  }, []);

  const handleAuthenticated = useCallback(
    (unlocked: UnlockedSession) => {
      setSession(unlocked);
      setLastAccountId(unlocked.accountId);
      setActiveRoute('overview');
      setMode('workspace');
      refreshPinStatus(unlocked.accountId);
      subscriptionService
        .refreshLicenseStatusFromClock(unlocked.accountId)
        .then((refreshed) => {
          setSession((prev) =>
            prev && prev.accountId === unlocked.accountId
              ? { ...prev, license: refreshed }
              : prev
          );
        })
        .catch(() => {});
    },
    [refreshPinStatus]
  );

  const handleLockApp = useCallback(() => {
    if (!session) return;
    // Wipe in-memory key bytes before dropping session
    session.dekBytes.fill(0);
    setLastAccountId(session.accountId);
    setSession(null);
    setMode('pin_unlock');
  }, [session]);

  const handleLogout = useCallback(() => {
    if (session) {
      session.dekBytes.fill(0);
    }
    setSession(null);
    setPinEnabledForSession(false);
    setActiveRoute('overview');
    setMode('auth');
  }, [session]);

  const handleAccountDeleted = useCallback(() => {
    if (session) {
      session.dekBytes.fill(0);
    }
    setSession(null);
    setLastAccountId(undefined);
    setPinEnabledForSession(false);
    setActiveRoute('overview');
    setMode('auth');
  }, [session]);

  // Keep PIN lock status synced when returning from Account settings
  useEffect(() => {
    if (session) {
      refreshPinStatus(session.accountId);
    }
  }, [session, activeRoute, refreshPinStatus]);

  // Inactivity auto-lock when 6-digit PIN is active
  useEffect(() => {
    if (mode !== 'workspace' || !session || !pinEnabledForSession) return;
    const timeoutMs = Math.max(1, preferences.autoLockMinutes) * 60_000;
    let timer = window.setTimeout(handleLockApp, timeoutMs);

    const resetTimer = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(handleLockApp, timeoutMs);
    };

    const events = ['pointerdown', 'keydown', 'scroll'];
    for (const evt of events) {
      window.addEventListener(evt, resetTimer, { passive: true });
    }
    return () => {
      window.clearTimeout(timer);
      for (const evt of events) {
        window.removeEventListener(evt, resetTimer);
      }
    };
  }, [mode, session, pinEnabledForSession, preferences.autoLockMinutes, handleLockApp]);

  if (mode === 'loading') {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-[#070D19] flex items-center justify-center p-6">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-blue-700 dark:bg-blue-600 flex items-center justify-center text-yellow-300 font-display font-bold text-base">
            SP
          </div>
          <span className="font-display font-semibold text-base text-slate-800 dark:text-slate-200">
            Initializing SalaryPilot Ghana...
          </span>
        </div>
      </div>
    );
  }

  if (mode === 'pin_unlock') {
    return (
      <PinUnlockScreen
        platform={activePlatform}
        preferredAccountId={lastAccountId}
        onUnlocked={handleAuthenticated}
        onUsePasswordInstead={() => setMode('auth')}
      />
    );
  }

  if (mode === 'auth' || !session) {
    return (
      <AuthScreen
        theme={preferences.theme}
        onChangeTheme={setTheme}
        platform={activePlatform}
        onAuthenticated={handleAuthenticated}
        onSwitchToPinUnlock={() => setMode('pin_unlock')}
      />
    );
  }

  return (
    <ResponsiveAppShell
      activeRoute={activeRoute}
      onNavigate={(r) => handleNavigateWithIntent(r)}
      viewport={viewport}
      platform={activePlatform}
      fullName={session.vault.profile.fullName}
      jobTitle={session.vault.profile.jobTitle}
      avatarDataUrl={session.vault.profile.avatarDataUrl}
      pinEnabled={pinEnabledForSession}
      onLockNow={handleLockApp}
    >
      {activeRoute === 'account' ? (
        <AccountManagementView
          session={session}
          platform={activePlatform}
          platformOverride={preferences.platformOverride}
          theme={preferences.theme}
          onChangeTheme={setTheme}
          onChangePlatformOverride={setPlatformOverride}
          onSessionUpdated={setSession}
          onOpenLicensing={() => handleNavigateWithIntent('licensing')}
          onLogout={handleLogout}
          onAccountDeleted={handleAccountDeleted}
        />
      ) : activeRoute === 'licensing' ? (
        <SubscriptionLicensingView
          session={session}
          platform={activePlatform}
          onSessionUpdated={setSession}
        />
      ) : activeRoute === 'salary' ? (
        <SalaryProfileView
          session={session}
          platform={activePlatform}
          onSessionUpdated={setSession}
          navigationIntent={navIntent}
        />
      ) : activeRoute === 'payslips' ? (
        <PayslipManagerView
          session={session}
          platform={activePlatform}
          onSessionUpdated={setSession}
        />
      ) : activeRoute === 'calculator' ? (
        <PayrollCalculatorView
          session={session}
          platform={activePlatform}
          onSessionUpdated={setSession}
          navigationIntent={navIntent}
        />
      ) : activeRoute === 'forecast' ? (
        <ForecastAnalyticsView
          session={session}
          platform={activePlatform}
          onNavigate={handleNavigateWithIntent}
          onSessionUpdated={setSession}
        />
      ) : (
        <DashboardView
          session={session}
          platform={activePlatform}
          onNavigate={handleNavigateWithIntent}
          onSessionUpdated={setSession}
        />
      )}
    </ResponsiveAppShell>
  );
}
