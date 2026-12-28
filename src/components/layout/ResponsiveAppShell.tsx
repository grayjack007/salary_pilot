import React from 'react';
import {
  Calculator,
  FileSpreadsheet,
  Home,
  Lock,
  ShieldCheck,
  TrendingUp,
  UserCheck,
  Wallet,
} from 'lucide-react';
import type {
  AppRoute,
  DeviceViewport,
  PlatformPersonality,
} from '../../core/types/domain';
import { UserAvatar } from '../ui/Primitives';

interface NavItem {
  id: AppRoute;
  label: string;
  mobileLabel: string;
  icon: React.FC<{ className?: string }>;
  stageTag?: string;
}

const NAV_ITEMS: NavItem[] = [
  { id: 'overview', label: 'Overview', mobileLabel: 'Home', icon: Home },
  { id: 'salary', label: 'Salary Profile', mobileLabel: 'Salary', icon: Wallet, stageTag: 'Stage 2' },
  { id: 'payslips', label: 'Payslips', mobileLabel: 'Payslips', icon: FileSpreadsheet, stageTag: 'Stage 2' },
  { id: 'calculator', label: 'Calculator', mobileLabel: 'Calculate', icon: Calculator, stageTag: 'Stage 3' },
  { id: 'forecast', label: 'Forecasting', mobileLabel: 'Forecast', icon: TrendingUp, stageTag: 'Stage 4' },
];

interface ResponsiveAppShellProps {
  activeRoute: AppRoute;
  onNavigate: (route: AppRoute) => void;
  viewport: DeviceViewport;
  platform: PlatformPersonality;
  fullName: string;
  jobTitle: string;
  avatarDataUrl: string | null;
  pinEnabled: boolean;
  onLockNow: () => void;
  children: React.ReactNode;
}

export const ResponsiveAppShell: React.FC<ResponsiveAppShellProps> = ({
  activeRoute,
  onNavigate,
  viewport,
  platform,
  fullName,
  jobTitle,
  avatarDataUrl,
  pinEnabled,
  onLockNow,
  children,
}) => {
  const currentNav =
    NAV_ITEMS.find((n) => n.id === activeRoute) ??
    (activeRoute === 'account'
      ? { id: 'account', label: 'Account & Security', mobileLabel: 'Account', icon: UserCheck }
      : activeRoute === 'licensing'
        ? { id: 'licensing', label: 'Plans & License', mobileLabel: 'Plans', icon: ShieldCheck }
        : NAV_ITEMS[0]);

  // Platform personality touches:
  // - Android: bold active surface highlight, rounded-2xl nav pills
  // - iOS: sleek translucent bar, subtle hairline borders
  // - Windows: structured desktop navigation rail with crisp 8px geometry
  const navItemShape =
    platform === 'android'
      ? 'rounded-2xl'
      : platform === 'ios'
        ? 'rounded-xl'
        : 'rounded-lg';

  const mobileBarStyle =
    platform === 'ios'
      ? 'bg-white/88 dark:bg-[#0B1324]/88 backdrop-blur-md'
      : 'bg-white dark:bg-[#0B1324]';

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-slate-50 dark:bg-[#070D19] text-slate-900 dark:text-slate-100">
      {/* Desktop Sidebar (>=1024px) & Tablet Rail (768px-1023px) */}
      {viewport !== 'mobile' && (
        <aside
          aria-label="Primary navigation"
          className={`shrink-0 border-r border-slate-200 dark:border-[#1E2E4D] bg-white dark:bg-[#0B1324] flex flex-col justify-between transition-all ${
            viewport === 'tablet' ? 'w-[80px] items-center py-5 px-2' : 'w-[256px] p-5'
          }`}
        >
          <div className="space-y-6 w-full">
            {/* Brand Wordmark */}
            <button
              type="button"
              onClick={() => onNavigate('overview')}
              className={`flex items-center gap-3 text-left w-full cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 rounded-lg ${
                viewport === 'tablet' ? 'justify-center' : 'px-2 py-1'
              }`}
            >
              <div className="w-9 h-9 rounded-lg bg-blue-700 dark:bg-blue-600 flex items-center justify-center text-yellow-300 font-display font-bold text-base shrink-0">
                SP
              </div>
              {viewport === 'desktop' && (
                <div className="min-w-0">
                  <span className="block font-display font-bold text-base tracking-tight text-slate-900 dark:text-white whitespace-nowrap">
                    SalaryPilot Ghana
                  </span>
                </div>
              )}
            </button>

            {/* Nav Items */}
            <nav className="space-y-1.5 w-full">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeRoute === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => onNavigate(item.id)}
                    title={viewport === 'tablet' ? item.label : undefined}
                    className={`w-full min-h-[44px] flex items-center gap-3 px-3 py-2.5 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${navItemShape} ${
                      viewport === 'tablet' ? 'justify-center px-0' : ''
                    } ${
                      active
                        ? 'bg-blue-700 text-white dark:bg-blue-600'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#13203B] hover:text-slate-900 dark:hover:text-white'
                    }`}
                  >
                    <Icon className="w-5 h-5 shrink-0" />
                    {viewport === 'desktop' && (
                      <span className="flex-1 text-left truncate">{item.label}</span>
                    )}
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Licensing & Account Trigger at Bottom of Sidebar */}
          <div className="pt-4 border-t border-slate-200 dark:border-[#1E2E4D] w-full space-y-2">
            <button
              type="button"
              onClick={() => onNavigate('licensing')}
              title={viewport === 'tablet' ? 'Plans & License' : undefined}
              className={`w-full min-h-[42px] flex items-center gap-3 px-3 py-2 text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${navItemShape} ${
                viewport === 'tablet' ? 'justify-center px-0' : ''
              } ${
                activeRoute === 'licensing'
                  ? 'bg-blue-700 text-white dark:bg-blue-600'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#13203B] hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <ShieldCheck className="w-5 h-5 shrink-0" />
              {viewport === 'desktop' && (
                <span className="flex-1 text-left truncate">Plans &amp; License</span>
              )}
            </button>

            <button
              type="button"
              onClick={() => onNavigate('account')}
              title={viewport === 'tablet' ? `${fullName} — Account & Security` : undefined}
              className={`w-full min-h-[48px] flex items-center gap-3 p-2 transition-colors cursor-pointer ${navItemShape} ${
                viewport === 'tablet' ? 'justify-center' : ''
              } ${
                activeRoute === 'account'
                  ? 'bg-blue-50 dark:bg-[#152442] text-blue-800 dark:text-blue-200'
                  : 'hover:bg-slate-100 dark:hover:bg-[#13203B]'
              }`}
            >
              <UserAvatar fullName={fullName} avatarDataUrl={avatarDataUrl} size="sm" />
              {viewport === 'desktop' && (
                <div className="min-w-0 flex-1 text-left">
                  <p className="text-sm font-medium text-slate-900 dark:text-white truncate">
                    {fullName}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                    {jobTitle || 'Account & Security'}
                  </p>
                </div>
              )}
            </button>
          </div>
        </aside>
      )}

      {/* Main Column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar (Clean 3-zone header: Title / Context — Action + Profile Avatar) */}
        <header
          className={`sticky top-0 z-30 border-b border-slate-200 dark:border-[#1E2E4D] ${mobileBarStyle} px-4 sm:px-6 lg:px-8 h-14 flex items-center justify-between gap-4 pt-safe`}
        >
          <div className="flex items-center gap-3 min-w-0">
            {viewport === 'mobile' && (
              <div className="w-8 h-8 rounded-lg bg-blue-700 dark:bg-blue-600 flex items-center justify-center text-yellow-300 font-display font-bold text-xs shrink-0">
                SP
              </div>
            )}
            <h1 className="font-display font-semibold text-base sm:text-lg text-slate-900 dark:text-white truncate">
              {currentNav.label}
            </h1>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            {viewport === 'mobile' && (
              <button
                type="button"
                onClick={() => onNavigate('licensing')}
                aria-label="Open plans and licensing"
                className={`min-h-[38px] min-w-[38px] px-2.5 rounded-lg border text-xs font-medium inline-flex items-center justify-center cursor-pointer ${
                  activeRoute === 'licensing'
                    ? 'border-blue-700 bg-blue-700 text-white dark:bg-blue-600'
                    : 'border-slate-200 dark:border-[#24365C] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#13203B]'
                }`}
              >
                <ShieldCheck className="w-4 h-4" />
              </button>
            )}
            {pinEnabled && (
              <button
                type="button"
                onClick={onLockNow}
                className="min-h-[38px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-[#24365C] text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#13203B] inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>Lock</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => onNavigate('account')}
              aria-label="Open account management"
              className="min-h-[40px] min-w-[40px] rounded-full flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 dark:focus-visible:ring-yellow-400 cursor-pointer"
            >
              <UserAvatar fullName={fullName} avatarDataUrl={avatarDataUrl} size="sm" />
            </button>
          </div>
        </header>

        {/* Scrollable Content Viewport */}
        <main
          className={`flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 ${
            viewport === 'mobile' ? 'pb-24' : 'pb-10'
          }`}
        >
          {children}
        </main>
      </div>

      {/* Mobile Bottom Tab Bar (<768px) — compact 56px height to respect <=15% sticky surface cap */}
      {viewport === 'mobile' && (
        <nav
          aria-label="Mobile bottom navigation"
          className={`fixed bottom-0 left-0 right-0 z-40 border-t border-slate-200 dark:border-[#1E2E4D] ${mobileBarStyle} pb-safe`}
        >
          <div className="grid grid-cols-5 h-14 items-center">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeRoute === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate(item.id)}
                  className={`h-full flex flex-col items-center justify-center gap-0.5 cursor-pointer transition-colors ${
                    active
                      ? 'text-blue-700 dark:text-yellow-400 font-semibold'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  <Icon className="w-5 h-5" />
                  <span className="text-[11px] leading-none whitespace-nowrap">
                    {item.mobileLabel}
                  </span>
                </button>
              );
            })}
          </div>
        </nav>
      )}
    </div>
  );
};
