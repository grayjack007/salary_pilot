import React, { useMemo, useState } from 'react';
import { BookmarkCheck, Calendar, CheckCircle2 } from 'lucide-react';
import { formatGHS } from '../../core/config/appConfig';
import {
  buildDashboardForecastReport,
  buildHistoricalAnalytics,
  compareForecastVsActual,
  resolveActivePayrollMonth,
} from '../../core/forecast/forecastEngine';
import { payrollVaultService } from '../../core/payroll/payrollVaultService';
import {
  checkForecastSnapshotQuota,
  evaluateEntitlements,
} from '../../core/licensing/entitlementService';
import type { PlatformPersonality, UnlockedSession } from '../../core/types/domain';
import { Button, SurfaceCard, TextInput } from '../../components/ui/Primitives';
import { ForecastScenarioCards } from '../dashboard/ForecastScenarioCards';
import { ForecastVsActualCard } from '../dashboard/ForecastVsActualCard';
import { HistoricalAnalyticsChart } from '../dashboard/HistoricalAnalyticsChart';
import { SalaryTargetDoughnut } from '../dashboard/SalaryTargetDoughnut';
import type { QuickNavigateFn } from '../navigation/quickActions';

interface ForecastAnalyticsViewProps {
  session: UnlockedSession;
  platform: PlatformPersonality;
  onNavigate: QuickNavigateFn;
  onSessionUpdated: (next: UnlockedSession) => void;
}

export const ForecastAnalyticsView: React.FC<ForecastAnalyticsViewProps> = ({
  session,
  platform,
  onNavigate,
  onSessionUpdated,
}) => {
  const { vault } = session;
  const [payrollMonth, setPayrollMonth] = useState(() =>
    resolveActivePayrollMonth(new Date(), vault.employerConfig)
  );
  const [historyRange, setHistoryRange] = useState<'all' | '3m' | '6m' | 'year'>('all');
  const [historyYear, setHistoryYear] = useState('');
  const [selectedComparisonMonth, setSelectedComparisonMonth] = useState<string>(
    vault.payslips[0]?.verifiedData.payPeriodMonth ?? ''
  );

  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  const report = useMemo(
    () =>
      buildDashboardForecastReport({
        payrollMonthOverride: payrollMonth,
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
    [payrollMonth, vault]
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

  const activeSlip =
    vault.payslips.find((p) => p.verifiedData.payPeriodMonth === selectedComparisonMonth) ??
    vault.payslips[0] ??
    null;

  const comparison = useMemo(() => {
    if (!activeSlip) return null;
    return compareForecastVsActual({
      payslip: activeSlip,
      forecastSnapshots: vault.forecastSnapshots,
      salaryHistory: vault.salaryHistory,
      employerConfig: vault.employerConfig,
      overtimeRecords: vault.overtimeRecords,
      attendanceRecords: vault.attendanceRecords,
      bonuses: vault.bonuses,
      deductions: vault.deductions,
    });
  }, [activeSlip, vault]);

  const savedSnapshots = vault.forecastSnapshots ?? [];
  const entitlements = evaluateEntitlements(session.license);
  const snapshotQuota = checkForecastSnapshotQuota(entitlements, savedSnapshots.length);

  const handleSaveSnapshot = async () => {
    setFeedback(null);
    if (!snapshotQuota.allowed) {
      setFeedback({
        type: 'error',
        text: snapshotQuota.reason ?? 'Forecast snapshot limit reached on your current plan.',
      });
      return;
    }
    setBusy(true);
    try {
      const { minimum, likely, maximum } = report.scenarios;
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
        text: `Forecast snapshot saved for ${report.payrollMonth}. Earlier forecasts remain preserved.`,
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

  return (
    <div className="space-y-6">
      {/* Studio Header & Month Selector */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h2 className="font-display font-bold text-2xl text-slate-900 dark:text-white">
            Forecasting &amp; Historical Analytics
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            {report.progress.period.label}
            <span aria-hidden="true" className="mx-2">·</span>
            <span>{report.progress.daysRemaining} days remaining</span>
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <div className="w-44">
            <TextInput
              label="Forecast Month"
              type="month"
              value={payrollMonth}
              onChange={(e) => setPayrollMonth(e.target.value)}
            />
          </div>
          <Button
            type="button"
            variant="primary"
            platform={platform}
            disabled={busy}
            onClick={handleSaveSnapshot}
          >
            <BookmarkCheck className="w-4 h-4" />
            <span>Save Snapshot</span>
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

      {/* Target Ring + Scenarios */}
      <SurfaceCard platform={platform} className="p-6">
        <SalaryTargetDoughnut
          metrics={report.doughnut}
          hasSalaryStructure={Boolean(report.scenarios.likely.calculation.activeStructure)}
        />
      </SurfaceCard>

      <ForecastScenarioCards scenarios={report.scenarios} platform={platform} />

      {/* Historical Analytics Summary + Chart */}
      <SurfaceCard platform={platform} className="p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="font-display font-semibold text-lg text-slate-900 dark:text-white">
              Historical Earnings &amp; Deductions Trends
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Select a period range or click a month bar to inspect forecast-vs-actual variance.
            </p>
          </div>

          {vault.payslips.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Historical range"
                value={historyRange}
                onChange={(e) => setHistoryRange(e.target.value as 'all' | '3m' | '6m' | 'year')}
                className="min-h-[38px] rounded-lg border border-slate-300 dark:border-[#24365C] bg-white dark:bg-[#0B1324] px-3 text-xs"
              >
                <option value="all">All Verified Payslips</option>
                <option value="3m">Last 3 Months</option>
                <option value="6m">Last 6 Months</option>
                <option value="year">Filter by Year</option>
              </select>
              {historyRange === 'year' && analytics.availableYears.length > 0 && (
                <select
                  aria-label="Filter year"
                  value={historyYear || analytics.availableYears[0]}
                  onChange={(e) => setHistoryYear(e.target.value)}
                  className="min-h-[38px] rounded-lg border border-slate-300 dark:border-[#24365C] bg-white dark:bg-[#0B1324] px-3 text-xs"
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

        {analytics.hasData && (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4 p-4 rounded-xl bg-slate-50 dark:bg-[#0B1324] border border-slate-200 dark:border-[#1E2E4D] text-xs">
            <div>
              <span className="text-slate-500 dark:text-slate-400 block">Avg Monthly Gross</span>
              <span className="font-mono font-bold text-sm tabular-nums">
                {formatGHS(analytics.averageGross)}
              </span>
            </div>
            <div>
              <span className="text-slate-500 dark:text-slate-400 block">Avg Monthly Net</span>
              <span className="font-mono font-bold text-sm tabular-nums text-green-700 dark:text-green-400">
                {formatGHS(analytics.averageNet)}
              </span>
            </div>
            <div>
              <span className="text-slate-500 dark:text-slate-400 block">Total PAYE Paid</span>
              <span className="font-mono font-bold text-sm tabular-nums text-red-600 dark:text-red-400">
                {formatGHS(analytics.totalPaye)}
              </span>
            </div>
            <div>
              <span className="text-slate-500 dark:text-slate-400 block">Total SSNIT Paid</span>
              <span className="font-mono font-bold text-sm tabular-nums">
                {formatGHS(analytics.totalSsnit)}
              </span>
            </div>
            <div>
              <span className="text-slate-500 dark:text-slate-400 block">Total Overtime</span>
              <span className="font-mono font-bold text-sm tabular-nums text-blue-700 dark:text-blue-400">
                {formatGHS(analytics.totalOvertimeEarnings)}
              </span>
            </div>
            <div>
              <span className="text-slate-500 dark:text-slate-400 block">Avg Forecast Gap</span>
              <span className="font-mono font-bold text-sm tabular-nums">
                {analytics.averageForecastAccuracyGap !== null
                  ? formatGHS(analytics.averageForecastAccuracyGap)
                  : '—'}
              </span>
            </div>
          </div>
        )}

        <HistoricalAnalyticsChart
          analytics={analytics}
          platform={platform}
          selectedMonth={selectedComparisonMonth || null}
          onSelectMonth={setSelectedComparisonMonth}
          onUploadPayslip={() => onNavigate('payslips')}
        />
      </SurfaceCard>

      {/* Forecast vs Actual + Preserved Snapshots History */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 space-y-3">
          {vault.payslips.length > 1 && (
            <div className="flex items-center justify-end gap-2">
              <label
                htmlFor="compare-month-select"
                className="text-xs font-medium text-slate-600 dark:text-slate-400"
              >
                Compare Payslip Period:
              </label>
              <select
                id="compare-month-select"
                value={activeSlip?.verifiedData.payPeriodMonth ?? ''}
                onChange={(e) => setSelectedComparisonMonth(e.target.value)}
                className="min-h-[36px] rounded-lg border border-slate-300 dark:border-[#24365C] bg-white dark:bg-[#0B1324] px-3 text-xs"
              >
                {vault.payslips.map((p) => (
                  <option key={p.id} value={p.verifiedData.payPeriodMonth}>
                    {p.verifiedData.payPeriodMonth} ({formatGHS(p.verifiedData.netSalary)})
                  </option>
                ))}
              </select>
            </div>
          )}
          <ForecastVsActualCard comparison={comparison} platform={platform} />
        </div>

        <SurfaceCard platform={platform} className="lg:col-span-5 p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-blue-700 dark:text-blue-400" />
            <h3 className="font-display font-semibold text-base text-slate-900 dark:text-white">
              Preserved Forecast Snapshots ({savedSnapshots.length})
            </h3>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Snapshots are append-only so earlier monthly forecasts are never overwritten after payslips arrive.
          </p>

          {savedSnapshots.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400 py-4">
              No forecast snapshots saved yet. Click Save Snapshot above to archive a monthly forecast.
            </p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-[#1E2E4D] max-h-[320px] overflow-y-auto">
              {savedSnapshots.map((snap) => (
                <div key={snap.id} className="py-3 space-y-1 text-xs">
                  <div className="flex items-center justify-between font-medium">
                    <span className="font-mono text-slate-900 dark:text-white">
                      {snap.payrollMonth}
                    </span>
                    <span className="text-slate-500 dark:text-slate-400">
                      {new Date(snap.capturedAt).toLocaleString('en-GH', {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      })}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-3 font-mono tabular-nums text-slate-600 dark:text-slate-300">
                    <span>Min {formatGHS(snap.minimumNet)}</span>
                    <span className="text-blue-700 dark:text-blue-400 font-semibold">
                      Likely {formatGHS(snap.likelyNet)}
                    </span>
                    <span className="text-green-700 dark:text-green-400">
                      Max {formatGHS(snap.maximumNet)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </SurfaceCard>
      </div>
    </div>
  );
};
