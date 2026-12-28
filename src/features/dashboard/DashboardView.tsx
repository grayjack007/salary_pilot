import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BookmarkCheck,
  CalendarClock,
  CheckCircle2,
  Clock,
  FilePlus2,
  History,
  MinusCircle,
  PlusCircle,
  SlidersHorizontal,
  Target,
  Upload,
  UserCheck,
  Wallet,
} from 'lucide-react';
import { formatGHS } from '../../core/config/appConfig';
import {
  buildDashboardForecastReport,
  buildHistoricalAnalytics,
  compareForecastVsActual,
} from '../../core/forecast/forecastEngine';
import { payrollVaultService } from '../../core/payroll/payrollVaultService';
import type { PlatformPersonality, UnlockedSession } from '../../core/types/domain';
import { Button, SurfaceCard, TextInput } from '../../components/ui/Primitives';
import type { QuickNavigateFn } from '../navigation/quickActions';
import { ForecastScenarioCards } from './ForecastScenarioCards';
import { ForecastVsActualCard } from './ForecastVsActualCard';
import { HistoricalAnalyticsChart } from './HistoricalAnalyticsChart';
import { SalaryTargetDoughnut } from './SalaryTargetDoughnut';

interface DashboardViewProps {
  session: UnlockedSession;
  platform: PlatformPersonality;
  onNavigate: QuickNavigateFn;
  onSessionUpdated: (next: UnlockedSession) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  session,
  platform,
  onNavigate,
  onSessionUpdated,
}) => {
  const { vault } = session;

  const report = useMemo(
    () =>
      buildDashboardForecastReport({
        salaryHistory: vault.salaryHistory,
        employerConfig: vault.employerConfig,
        department: vault.profile.department,
        employmentCategory: vault.profile.employmentCategory,
        overtimeRecords: vault.overtimeRecords,
        attendanceRecords: vault.attendanceRecords,
        bonuses: vault.bonuses,
        deductions: vault.deductions,
        payslips: vault.payslips,
        forecastSnapshots: vault.forecastSnapshots,
        targets: vault.targets,
        lastUpdatedAt: vault.lastUpdatedAt ?? null,
      }),
    [vault]
  );

  // Target editor state
  const [editingTargets, setEditingTargets] = useState(
    vault.targets.minimumNetTarget === null
  );
  const [minTargetText, setMinTargetText] = useState(
    vault.targets.minimumNetTarget !== null ? String(vault.targets.minimumNetTarget) : ''
  );
  const [desiredTargetText, setDesiredTargetText] = useState(
    vault.targets.desiredNetTarget !== null ? String(vault.targets.desiredNetTarget) : ''
  );

  // Historical analytics range state
  const [historyRange, setHistoryRange] = useState<'all' | '3m' | '6m' | 'year'>('all');
  const [historyYear, setHistoryYear] = useState('');
  const [selectedHistoryMonth, setSelectedHistoryMonth] = useState<string | null>(null);

  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  const analytics = useMemo(
    () =>
      buildHistoricalAnalytics({
        payslips: vault.payslips,
        forecastSnapshots: vault.forecastSnapshots,
        range: historyRange,
        yearFilter: historyYear || undefined,
      }),
    [vault.payslips, vault.forecastSnapshots, historyRange, historyYear]
  );

  const inspectedComparison = useMemo(() => {
    if (!selectedHistoryMonth) return report.latestActualComparison;
    const slip = vault.payslips.find(
      (p) => p.verifiedData.payPeriodMonth === selectedHistoryMonth
    );
    if (!slip) return report.latestActualComparison;
    return compareForecastVsActual({
      payslip: slip,
      forecastSnapshots: vault.forecastSnapshots,
      salaryHistory: vault.salaryHistory,
      employerConfig: vault.employerConfig,
      overtimeRecords: vault.overtimeRecords,
      attendanceRecords: vault.attendanceRecords,
      bonuses: vault.bonuses,
      deductions: vault.deductions,
    });
  }, [selectedHistoryMonth, vault, report.latestActualComparison]);

  const handleSaveTargets = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setBusy(true);
    try {
      const minVal = minTargetText.trim() ? Number.parseFloat(minTargetText) : null;
      const desiredVal = desiredTargetText.trim() ? Number.parseFloat(desiredTargetText) : null;
      if (minVal !== null && (!Number.isFinite(minVal) || minVal < 0)) {
        throw new Error('Minimum target must be a valid GH₵ amount.');
      }
      if (desiredVal !== null && (!Number.isFinite(desiredVal) || desiredVal < 0)) {
        throw new Error('Desired target must be a valid GH₵ amount.');
      }
      const next = await payrollVaultService.saveNetTargets(session, {
        minimumNetTarget: minVal,
        desiredNetTarget: desiredVal,
      });
      onSessionUpdated(next);
      setEditingTargets(false);
      setFeedback({ type: 'success', text: 'Monthly net salary targets saved to encrypted vault.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save targets.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveSnapshot = async () => {
    setFeedback(null);
    setBusy(true);
    try {
      const { likely, minimum, maximum } = report.scenarios;
      const { session: next } = await payrollVaultService.appendForecastSnapshot(session, {
        payrollMonth: report.payrollMonth,
        minimumNet: minimum.projectedNet,
        likelyNet: likely.projectedNet,
        maximumNet: maximum.projectedNet,
        likelyGross: likely.projectedGross,
        likelyOvertime: likely.overtimeIncluded,
        likelyBonuses: likely.bonusesIncluded,
        likelyStatutoryTotal: likely.statutoryDeductions,
        likelyOtherDeductions: likely.otherDeductions,
        assumptions: likely.assumptions,
      });
      onSessionUpdated(next);
      setFeedback({
        type: 'success',
        text: `Forecast snapshot saved for ${report.payrollMonth}. Previous snapshots remain preserved.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save forecast snapshot.',
      });
    } finally {
      setBusy(false);
    }
  };

  const quickActions = [
    {
      label: 'Record Overtime',
      icon: Clock,
      onClick: () => onNavigate('calculator', { calcSubTab: 'overtime', nonce: Date.now() }),
    },
    {
      label: 'Record Attendance',
      icon: UserCheck,
      onClick: () =>
        onNavigate('calculator', {
          calcSubTab: 'attendance',
          attendanceKind: 'attendance',
          nonce: Date.now(),
        }),
    },
    {
      label: 'Apply / Log Leave',
      icon: CalendarClock,
      onClick: () =>
        onNavigate('calculator', {
          calcSubTab: 'attendance',
          attendanceKind: 'leave',
          nonce: Date.now(),
        }),
    },
    {
      label: 'Add Bonus',
      icon: PlusCircle,
      onClick: () => onNavigate('calculator', { calcSubTab: 'adjustments', nonce: Date.now() }),
    },
    {
      label: 'Add Deduction',
      icon: MinusCircle,
      onClick: () => onNavigate('calculator', { calcSubTab: 'adjustments', nonce: Date.now() }),
    },
    {
      label: 'Upload Payslip',
      icon: Upload,
      onClick: () => onNavigate('payslips', { nonce: Date.now() }),
    },
    {
      label: 'Update Salary',
      icon: Wallet,
      onClick: () => onNavigate('salary', { salarySection: 'update', nonce: Date.now() }),
    },
    {
      label: 'Salary History',
      icon: History,
      onClick: () => onNavigate('salary', { salarySection: 'history', nonce: Date.now() }),
    },
  ];

  const lastUpdatedLabel = report.lastUpdatedAt
    ? new Date(report.lastUpdatedAt).toLocaleString('en-GH', {
        dateStyle: 'medium',
        timeStyle: 'short',
      })
    : 'Not yet modified';

  const { progress, doughnut, earningsDistinction } = report;

  return (
    <div className="space-y-6">
      {/* Compact Payroll Cycle Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
            {vault.profile.department || 'Department not set'}
            <span aria-hidden="true" className="mx-2">·</span>
            <span>{vault.profile.jobTitle || vault.profile.employmentCategory}</span>
            <span aria-hidden="true" className="mx-2">·</span>
            <span className="font-mono">{progress.period.label}</span>
          </p>
          <h2 className="font-display font-bold text-2xl sm:text-3xl text-slate-900 dark:text-white mt-0.5">
            Welcome, {vault.profile.fullName}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {progress.daysRemaining} day{progress.daysRemaining === 1 ? '' : 's'} remaining in cycle (
            {progress.progressPercent.toFixed(0)}% elapsed)
            <span aria-hidden="true" className="mx-2">·</span>
            <span>Last updated {lastUpdatedLabel}</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            platform={platform}
            disabled={busy}
            onClick={handleSaveSnapshot}
          >
            <BookmarkCheck className="w-4 h-4" />
            <span>Save Forecast Snapshot</span>
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            platform={platform}
            onClick={() => onNavigate('forecast')}
          >
            <span>Forecasting Studio</span>
            <ArrowRight className="w-4 h-4" />
          </Button>
        </div>
      </div>

      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`p-4 rounded-xl border text-sm flex items-center gap-2.5 ${
            feedback.type === 'error'
              ? 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800 text-red-700 dark:text-red-300'
              : 'bg-green-50 dark:bg-green-950/40 border-green-200 dark:border-green-800 text-green-800 dark:text-green-300'
          }`}
        >
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Primary Hero Row: Target Doughnut (7 cols) + Earnings Distinction (5 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <SurfaceCard platform={platform} className="lg:col-span-7 p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Target className="w-5 h-5 text-blue-700 dark:text-blue-400" />
              <h3 className="font-display font-semibold text-lg text-slate-900 dark:text-white">
                Net Salary Target Progress ({report.payrollMonth})
              </h3>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              platform={platform}
              onClick={() => setEditingTargets((v) => !v)}
            >
              <SlidersHorizontal className="w-4 h-4" />
              <span>{editingTargets ? 'Cancel' : 'Edit Targets'}</span>
            </Button>
          </div>

          <SalaryTargetDoughnut
            metrics={doughnut}
            hasSalaryStructure={Boolean(report.scenarios.likely.calculation.activeStructure)}
          />

          {editingTargets && (
            <form
              onSubmit={handleSaveTargets}
              className="pt-4 border-t border-slate-200 dark:border-[#1E2E4D] grid grid-cols-1 sm:grid-cols-3 gap-3 items-end"
            >
              <TextInput
                label="Minimum Net Target (GH₵)"
                type="number"
                min="0"
                step="0.01"
                placeholder="e.g. 3200"
                value={minTargetText}
                onChange={(e) => setMinTargetText(e.target.value)}
              />
              <TextInput
                label="Desired Net Target (GH₵)"
                type="number"
                min="0"
                step="0.01"
                placeholder="e.g. 4200"
                value={desiredTargetText}
                onChange={(e) => setDesiredTargetText(e.target.value)}
              />
              <Button type="submit" variant="primary" platform={platform} disabled={busy}>
                Save Targets
              </Button>
            </form>
          )}
        </SurfaceCard>

        {/* Explicit Actual vs Projected vs Confirmed vs Estimated vs Hypothetical */}
        <SurfaceCard platform={platform} className="lg:col-span-5 p-6 space-y-4">
          <div>
            <h3 className="font-display font-semibold text-lg text-slate-900 dark:text-white">
              Actual vs. Projected Net Earnings
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Projected figures are never shown as money already earned.
            </p>
          </div>

          <div className="divide-y divide-slate-200 dark:divide-[#1E2E4D] text-sm">
            <div className="py-2.5 flex items-center justify-between gap-3">
              <div>
                <p className="font-medium text-slate-900 dark:text-white">
                  Actual Payslip Recorded
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {earningsDistinction.hasVerifiedPayslip
                    ? `Verified payslip saved for ${report.payrollMonth}`
                    : 'No verified payslip uploaded yet for this period'}
                </p>
              </div>
              <span className="font-mono font-bold tabular-nums text-green-700 dark:text-green-400">
                {earningsDistinction.actualVerifiedNet !== null
                  ? formatGHS(earningsDistinction.actualVerifiedNet)
                  : 'Pending'}
              </span>
            </div>

            <div className="py-2.5 flex items-center justify-between gap-3">
              <div>
                <p className="font-medium text-slate-900 dark:text-white">
                  Confirmed Pace to Date
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {progress.daysElapsed} of {progress.totalDays} cycle days elapsed
                </p>
              </div>
              <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                {formatGHS(earningsDistinction.accruedToDateConfirmedPace)}
              </span>
            </div>

            <div className="py-2.5 flex items-center justify-between gap-3">
              <div>
                <p className="font-medium text-slate-900 dark:text-white">
                  Confirmed Full-Period Net
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Confirmed structure, confirmed OT, confirmed deductions
                </p>
              </div>
              <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                {formatGHS(earningsDistinction.confirmedProjectedNet)}
              </span>
            </div>

            <div className="py-2.5 flex items-center justify-between gap-3">
              <div>
                <p className="font-medium text-blue-700 dark:text-blue-400">
                  Projected Net (Likely)
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Expected take-home for {progress.period.startDateIso} to {progress.period.endDateIso}
                </p>
              </div>
              <span className="font-mono font-bold tabular-nums text-blue-700 dark:text-blue-400">
                {formatGHS(earningsDistinction.projectedNet)}
              </span>
            </div>

            <div className="py-2.5 flex items-center justify-between gap-3">
              <div>
                <p className="font-medium text-slate-700 dark:text-slate-300">
                  Estimated Deductions
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Pending estimated items factored into Minimum
                </p>
              </div>
              <span className="font-mono tabular-nums text-yellow-700 dark:text-yellow-400">
                −{formatGHS(earningsDistinction.estimatedDeductionsImpact)}
              </span>
            </div>

            <div className="py-2.5 flex items-center justify-between gap-3">
              <div>
                <p className="font-medium text-slate-700 dark:text-slate-300">
                  Hypothetical / Unconfirmed
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  +{formatGHS(earningsDistinction.unconfirmedOvertimePotential)} planned OT · −
                  {formatGHS(earningsDistinction.hypotheticalDeductionsImpact)} what-if ded.
                </p>
              </div>
              <span className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                Excluded from Likely
              </span>
            </div>
          </div>
        </SurfaceCard>
      </div>

      {/* Transparent Accuracy & Policy Warnings */}
      {report.warnings.length > 0 && (
        <div className="p-4 rounded-xl bg-yellow-50 dark:bg-yellow-950/30 border border-yellow-300 dark:border-yellow-700/60 space-y-1.5">
          {report.warnings.map((w, idx) => (
            <p
              key={idx}
              className="text-xs text-yellow-900 dark:text-yellow-200 flex items-start gap-2"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{w}</span>
            </p>
          ))}
        </div>
      )}

      {/* Quick Actions */}
      <SurfaceCard platform={platform} className="p-5 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-display font-semibold text-base text-slate-900 dark:text-white">
            Quick Actions
          </h3>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Jump directly to active payroll workflows
          </span>
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-8 gap-2.5">
          {quickActions.map((qa) => {
            const Icon = qa.icon;
            return (
              <button
                key={qa.label}
                type="button"
                onClick={qa.onClick}
                className={`min-h-[68px] p-3 border border-slate-200 dark:border-[#1E2E4D] bg-slate-50/70 dark:bg-[#0B1324] hover:border-blue-600 dark:hover:border-blue-500 hover:bg-blue-50/60 dark:hover:bg-[#13203B] transition-colors flex flex-col items-center justify-center gap-1.5 text-center cursor-pointer ${
                  platform === 'android'
                    ? 'rounded-2xl'
                    : platform === 'ios'
                      ? 'rounded-xl'
                      : 'rounded-lg'
                }`}
              >
                <Icon className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                <span className="text-xs font-medium text-slate-800 dark:text-slate-200 leading-tight">
                  {qa.label}
                </span>
              </button>
            );
          })}
        </div>
      </SurfaceCard>

      {/* Three Forecast Scenarios */}
      <div className="space-y-3">
        <div>
          <h3 className="font-display font-semibold text-lg text-slate-900 dark:text-white">
            Monthly Salary Forecast Scenarios
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Every scenario runs directly through the Ghana payroll calculation engine with explicit assumptions.
          </p>
        </div>
        <ForecastScenarioCards scenarios={report.scenarios} platform={platform} />
      </div>

      {/* Historical Salary Analytics + Forecast vs Actual */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <SurfaceCard platform={platform} className="lg:col-span-7 p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display font-semibold text-lg text-slate-900 dark:text-white">
                Historical Salary Analytics
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Verified payslip trends and saved forecast comparisons
              </p>
            </div>

            {vault.payslips.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Filter historical period"
                  value={historyRange}
                  onChange={(e) => {
                    const next = e.target.value as 'all' | '3m' | '6m' | 'year';
                    setHistoryRange(next);
                    if (next === 'year' && !historyYear && analytics.availableYears[0]) {
                      setHistoryYear(analytics.availableYears[0]);
                    }
                  }}
                  className="min-h-[36px] rounded-lg border border-slate-300 dark:border-[#24365C] bg-white dark:bg-[#0B1324] px-2.5 text-xs"
                >
                  <option value="all">All Verified Months</option>
                  <option value="3m">Last 3 Months</option>
                  <option value="6m">Last 6 Months</option>
                  <option value="year">By Year</option>
                </select>

                {historyRange === 'year' && analytics.availableYears.length > 0 && (
                  <select
                    aria-label="Select historical year"
                    value={historyYear || analytics.availableYears[0]}
                    onChange={(e) => setHistoryYear(e.target.value)}
                    className="min-h-[36px] rounded-lg border border-slate-300 dark:border-[#24365C] bg-white dark:bg-[#0B1324] px-2.5 text-xs"
                  >
                    {analytics.availableYears.map((yr) => (
                      <option key={yr} value={yr}>
                        {yr}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            )}
          </div>

          <HistoricalAnalyticsChart
            analytics={analytics}
            platform={platform}
            selectedMonth={selectedHistoryMonth}
            onSelectMonth={setSelectedHistoryMonth}
            onUploadPayslip={() => onNavigate('payslips')}
          />
        </SurfaceCard>

        <div className="lg:col-span-5 space-y-4">
          <ForecastVsActualCard comparison={inspectedComparison} platform={platform} />
          {vault.payslips.length === 0 && (
            <SurfaceCard platform={platform} className="p-5 flex items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <FilePlus2 className="w-4 h-4 text-blue-700 dark:text-blue-400 shrink-0 mt-0.5" />
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  Save a forecast snapshot now, then upload your payslip at month-end to unlock automatic variance explanations.
                </p>
              </div>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                platform={platform}
                onClick={() => onNavigate('payslips')}
              >
                Upload
              </Button>
            </SurfaceCard>
          )}
        </div>
      </div>
    </div>
  );
};
