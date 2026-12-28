import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  Calendar,
  CheckCircle2,
  FileSpreadsheet,
  Lock,
  ShieldCheck,
  Wallet,
} from 'lucide-react';
import { authService } from '../../core/auth/authService';
import { APP_CONFIG, formatGHS, getCurrentPayrollPeriod } from '../../core/config/appConfig';
import {
  getEffectiveSalaryStructure,
  summarizeSalaryStructure,
} from '../../core/salary/salaryService';
import type { AppRoute, PlatformPersonality, UnlockedSession } from '../../core/types/domain';
import { Button, SurfaceCard } from '../../components/ui/Primitives';

interface StageOneWorkspaceProps {
  route: Exclude<AppRoute, 'account' | 'salary' | 'payslips' | 'calculator' | 'licensing'>;
  session: UnlockedSession;
  platform: PlatformPersonality;
  onNavigate: (route: AppRoute) => void;
}

const UPCOMING_STAGE_INFO: Record<
  Exclude<AppRoute, 'overview' | 'account' | 'salary' | 'payslips' | 'calculator' | 'licensing'>,
  { title: string; stage: string; summary: string; capabilities: string[] }
> = {
  forecast: {
    title: 'Take-Home Targets & Scenario Forecasting',
    stage: 'Scheduled for Stage 4',
    summary:
      'Track net salary progress against minimum and desired GH₵ targets with doughnut progress visualization and minimum, likely, and maximum scenarios.',
    capabilities: [
      'Net-earnings doughnut target visualization with red/yellow/green status',
      'What-if scenarios for overtime, leave, bonuses, and promotions',
      'Transparent forecast assumptions and historical trend analysis',
    ],
  },
};

export const StageOneWorkspace: React.FC<StageOneWorkspaceProps> = ({
  route,
  session,
  platform,
  onNavigate,
}) => {
  const [pinEnabled, setPinEnabled] = useState(false);
  const [biometricEnabled, setBiometricEnabled] = useState(false);

  useEffect(() => {
    authService.getAccountSecuritySummary(session.accountId).then((summary) => {
      setPinEnabled(summary.pinEnabled);
      setBiometricEnabled(summary.biometricEnabled);
    });
  }, [session.accountId]);

  const { profile, employerConfig, salaryHistory, payslips } = session.vault;
  const payrollWindow = getCurrentPayrollPeriod(
    new Date(),
    employerConfig.payrollPeriodStartDay,
    employerConfig.payrollPeriodEndDay
  );
  const { active: activeStructure } = getEffectiveSalaryStructure(salaryHistory);
  const salarySummary = activeStructure ? summarizeSalaryStructure(activeStructure) : null;
  const latestPayslip = payslips[0] ?? null;

  if (route !== 'overview') {
    const info = UPCOMING_STAGE_INFO[route];
    return (
      <SurfaceCard platform={platform} className="p-6 sm:p-8 max-w-3xl space-y-5">
        <div className="space-y-1.5">
          <p className="text-xs font-semibold text-blue-700 dark:text-yellow-400">
            {info.stage}
          </p>
          <h2 className="font-display font-bold text-2xl text-slate-900 dark:text-white">
            {info.title}
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            {info.summary}
          </p>
        </div>

        <ul className="space-y-2.5 border-t border-slate-200 dark:border-[#1E2E4D] pt-4">
          {info.capabilities.map((cap) => (
            <li
              key={cap}
              className="flex items-start gap-2.5 text-sm text-slate-700 dark:text-slate-300"
            >
              <CheckCircle2 className="w-4 h-4 text-blue-700 dark:text-blue-400 shrink-0 mt-0.5" />
              <span>{cap}</span>
            </li>
          ))}
        </ul>

        <div className="pt-2">
          <Button
            type="button"
            variant="secondary"
            platform={platform}
            onClick={() => onNavigate('overview')}
          >
            Back to Overview
          </Button>
        </div>
      </SurfaceCard>
    );
  }

  const securityChecklist = [
    {
      label: 'Encrypted Local Vault',
      statusText: 'AES-256-GCM active',
      ready: true,
    },
    {
      label: 'Email Verification',
      statusText: session.emailVerified ? 'Verified' : 'Pending verification',
      ready: session.emailVerified,
    },
    {
      label: '6-Digit Application PIN',
      statusText: pinEnabled ? 'Enabled' : 'Not set',
      ready: pinEnabled,
    },
    {
      label: 'Device Biometrics',
      statusText: biometricEnabled ? 'Enrolled' : 'Optional',
      ready: biometricEnabled,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Greeting & Active Cycle Banner */}
      <SurfaceCard platform={platform} className="p-6 sm:p-7">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-5">
          <div className="space-y-1.5">
            <p className="text-sm text-slate-600 dark:text-slate-400">
              {profile.department || 'Department not set'}
              <span aria-hidden="true" className="mx-2">·</span>
              <span>{profile.jobTitle || profile.employmentCategory}</span>
              {profile.employeeId && (
                <>
                  <span aria-hidden="true" className="mx-2">·</span>
                  <span className="font-mono">{profile.employeeId}</span>
                </>
              )}
            </p>
            <h2 className="font-display font-bold text-2xl sm:text-3xl text-slate-900 dark:text-white">
              Welcome, {profile.fullName}
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Your encrypted salary vault is unlocked and ready on this device.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <Button
              type="button"
              variant="primary"
              platform={platform}
              onClick={() => onNavigate(activeStructure ? 'calculator' : 'salary')}
            >
              <span>{activeStructure ? 'Calculate Salary' : 'Set Up Salary Profile'}</span>
              <ArrowRight className="w-4 h-4" />
            </Button>
            <Button
              type="button"
              variant="secondary"
              platform={platform}
              onClick={() => onNavigate('salary')}
            >
              <span>Salary Profile</span>
            </Button>
            <Button
              type="button"
              variant="secondary"
              platform={platform}
              onClick={() => onNavigate('payslips')}
            >
              <span>{payslips.length > 0 ? 'Payslips' : 'Upload Payslips'}</span>
            </Button>
          </div>
        </div>
      </SurfaceCard>

      {/* Primary Two-Column Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Salary Structure & Payslip Summary */}
        <SurfaceCard platform={platform} className="lg:col-span-7 p-6 space-y-5">
          <div className="flex items-center gap-2.5">
            <Calendar className="w-5 h-5 text-blue-700 dark:text-blue-400" />
            <h3 className="font-display font-semibold text-lg text-slate-900 dark:text-white">
              Salary &amp; Payslip Summary
            </h3>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
            <div className="py-3 border-t border-slate-200 dark:border-[#1E2E4D]">
              <p className="text-xs text-slate-500 dark:text-slate-400">Active Payroll Window</p>
              <p className="font-display font-semibold text-base text-slate-900 dark:text-white tabular-nums mt-0.5">
                {payrollWindow.label}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {payrollWindow.salaryMonthLabel} · {APP_CONFIG.currencyCode} ({APP_CONFIG.currencySymbol})
              </p>
            </div>

            <div className="py-3 border-t border-slate-200 dark:border-[#1E2E4D]">
              <p className="text-xs text-slate-500 dark:text-slate-400">Active Basic / Declared Gross</p>
              {salarySummary && activeStructure ? (
                <>
                  <p className="font-display font-semibold text-base text-slate-900 dark:text-white tabular-nums mt-0.5">
                    {formatGHS(salarySummary.basicSalary)} / {formatGHS(salarySummary.declaredGrossEarnings)}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Effective {activeStructure.effectiveDate} · {salaryHistory.length} record{salaryHistory.length === 1 ? '' : 's'}
                  </p>
                </>
              ) : (
                <>
                  <p className="font-display font-semibold text-base text-slate-900 dark:text-white mt-0.5">
                    Not configured
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Add your salary structure to begin tracking
                  </p>
                </>
              )}
            </div>
          </div>

          <div className="pt-3 border-t border-slate-200 dark:border-[#1E2E4D] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              {latestPayslip ? (
                <FileSpreadsheet className="w-4 h-4 text-green-700 dark:text-green-400 shrink-0 mt-0.5" />
              ) : (
                <Wallet className="w-4 h-4 text-yellow-600 dark:text-yellow-400 shrink-0 mt-0.5" />
              )}
              <p className="text-xs text-slate-600 dark:text-slate-300">
                {latestPayslip
                  ? `${payslips.length} verified payslip${payslips.length === 1 ? '' : 's'} stored. Latest (${latestPayslip.verifiedData.payPeriodMonth}) net pay: ${formatGHS(latestPayslip.verifiedData.netSalary)}.`
                  : 'Upload 3–6 months of historical payslips (PDF, JPG, PNG) to compare actual earnings against your salary structure.'}
              </p>
            </div>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              platform={platform}
              onClick={() => onNavigate('payslips')}
            >
              {latestPayslip ? 'View Ledger' : 'Upload Payslips'}
            </Button>
          </div>
        </SurfaceCard>

        {/* Account & Security Readiness */}
        <SurfaceCard platform={platform} className="lg:col-span-5 p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="w-5 h-5 text-blue-700 dark:text-blue-400" />
              <h3 className="font-display font-semibold text-lg text-slate-900 dark:text-white">
                Security Readiness
              </h3>
            </div>
          </div>

          <div className="divide-y divide-slate-200 dark:divide-[#1E2E4D]">
            {securityChecklist.map((item) => (
              <div key={item.label} className="py-3 flex items-center justify-between gap-3">
                <span className="text-sm font-medium text-slate-800 dark:text-slate-200">
                  {item.label}
                </span>
                <span
                  className={`text-xs font-medium inline-flex items-center gap-1.5 ${
                    item.ready
                      ? 'text-green-700 dark:text-green-400'
                      : 'text-yellow-700 dark:text-yellow-400'
                  }`}
                >
                  {item.ready ? (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  ) : (
                    <Lock className="w-3.5 h-3.5" />
                  )}
                  <span>{item.statusText}</span>
                </span>
              </div>
            ))}
          </div>

          <Button
            type="button"
            variant="secondary"
            fullWidth
            platform={platform}
            onClick={() => onNavigate('account')}
          >
            Review Security Settings
          </Button>
        </SurfaceCard>
      </div>
    </div>
  );
};
