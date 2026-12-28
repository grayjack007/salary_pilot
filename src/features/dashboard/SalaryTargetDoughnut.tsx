import React from 'react';
import { formatGHS } from '../../core/config/appConfig';
import type { TargetDoughnutMetrics } from '../../core/forecast/forecastEngine';

interface SalaryTargetDoughnutProps {
  metrics: TargetDoughnutMetrics;
  hasSalaryStructure: boolean;
}

const TONE_STROKE: Record<TargetDoughnutMetrics['statusTone'], string> = {
  red: 'stroke-red-600 dark:stroke-red-500',
  yellow: 'stroke-yellow-500 dark:stroke-yellow-400',
  green: 'stroke-green-600 dark:stroke-green-500',
  blue: 'stroke-blue-700 dark:stroke-blue-500',
};

const TONE_TEXT: Record<TargetDoughnutMetrics['statusTone'], string> = {
  red: 'text-red-600 dark:text-red-400',
  yellow: 'text-yellow-700 dark:text-yellow-400',
  green: 'text-green-700 dark:text-green-400',
  blue: 'text-blue-700 dark:text-blue-400',
};

export const SalaryTargetDoughnut: React.FC<SalaryTargetDoughnutProps> = ({
  metrics,
  hasSalaryStructure,
}) => {
  const cx = 130;
  const cy = 130;
  const outerR = 96;
  const outerC = 2 * Math.PI * outerR;

  const innerR = 71;
  const innerC = 2 * Math.PI * innerR;

  const projectedSweepPct = metrics.minimumTarget !== null
    ? metrics.minimumTargetClampedPercent
    : hasSalaryStructure
      ? metrics.periodProgressPercent
      : 0;

  // Accrued-to-date confirmed pace portion within the minimum target scale
  const accruedRatioOfTarget =
    metrics.minimumTarget && metrics.minimumTarget > 0
      ? Math.min(
          projectedSweepPct,
          Math.max(0, (metrics.accruedToDateConfirmedPace / metrics.minimumTarget) * 100)
        )
      : metrics.periodProgressPercent;

  const projectedDashOffset = outerC * (1 - projectedSweepPct / 100);
  const accruedDashOffset = outerC * (1 - accruedRatioOfTarget / 100);

  const desiredSweepPct =
    metrics.desiredTarget !== null
      ? metrics.desiredTargetClampedPercent
      : metrics.periodProgressPercent;
  const desiredDashOffset = innerC * (1 - desiredSweepPct / 100);

  return (
    <div className="flex flex-col sm:flex-row items-center gap-6">
      {/* Responsive SVG Doughnut */}
      <div className="relative w-[220px] h-[220px] sm:w-[244px] sm:h-[244px] shrink-0">
        <svg
          viewBox="0 0 260 260"
          className="w-full h-full -rotate-90"
          role="img"
          aria-label={`Projected net salary ${formatGHS(metrics.projectedNet)}${
            metrics.minimumTargetPercent !== null
              ? `, ${metrics.minimumTargetPercent.toFixed(1)} percent of minimum target`
              : ''
          }`}
        >
          {/* Outer Track (Minimum Target 100%) */}
          <circle
            cx={cx}
            cy={cy}
            r={outerR}
            fill="none"
            strokeWidth={22}
            className="stroke-slate-200 dark:stroke-[#1E2E4D]"
          />

          {/* Full-Period Projected Net Arc (Soft Translucent) */}
          {projectedSweepPct > 0 && (
            <circle
              cx={cx}
              cy={cy}
              r={outerR}
              fill="none"
              strokeWidth={22}
              strokeLinecap="round"
              strokeDasharray={outerC}
              strokeDashoffset={projectedDashOffset}
              className={`${TONE_STROKE[metrics.statusTone]} opacity-35 transition-all duration-500`}
            />
          )}

          {/* Accrued-To-Date Confirmed Pace / Actual Verified Arc (Solid) */}
          {accruedRatioOfTarget > 0 && (
            <circle
              cx={cx}
              cy={cy}
              r={outerR}
              fill="none"
              strokeWidth={22}
              strokeLinecap="round"
              strokeDasharray={outerC}
              strokeDashoffset={
                metrics.actualVerifiedNet !== null ? projectedDashOffset : accruedDashOffset
              }
              className={`${TONE_STROKE[metrics.statusTone]} transition-all duration-500`}
            />
          )}

          {/* Inner Ring: Desired Target Achievement (Blue) or Period Progress */}
          <circle
            cx={cx}
            cy={cy}
            r={innerR}
            fill="none"
            strokeWidth={9}
            className="stroke-slate-100 dark:stroke-[#13203B]"
          />
          {desiredSweepPct > 0 && (
            <circle
              cx={cx}
              cy={cy}
              r={innerR}
              fill="none"
              strokeWidth={9}
              strokeLinecap="round"
              strokeDasharray={innerC}
              strokeDashoffset={desiredDashOffset}
              className="stroke-blue-700 dark:stroke-blue-400 transition-all duration-500"
            />
          )}
        </svg>

        {/* Center Metric Readout */}
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-6">
          <span className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
            {metrics.actualVerifiedNet !== null ? 'Verified Actual' : 'Projected Net'}
          </span>
          <span className="font-display font-bold text-xl sm:text-2xl text-slate-900 dark:text-white tabular-nums leading-tight mt-0.5">
            {formatGHS(metrics.actualVerifiedNet ?? metrics.projectedNet)}
          </span>
          {metrics.minimumTargetPercent !== null ? (
            <span
              className={`font-mono text-xs font-semibold tabular-nums mt-1 ${TONE_TEXT[metrics.statusTone]}`}
            >
              {metrics.minimumTargetPercent.toFixed(1)}% of min
            </span>
          ) : (
            <span className="text-xs text-blue-700 dark:text-blue-400 font-medium mt-1">
              Set target below
            </span>
          )}
        </div>
      </div>

      {/* Clear Semantic Legend & Target Breakdown */}
      <div className="flex-1 w-full space-y-3.5">
        <div>
          <p className={`text-sm font-semibold ${TONE_TEXT[metrics.statusTone]}`}>
            {metrics.statusLabel}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Based on projected net salary (never gross). Solid outer arc shows earned pace to date;
            full outer arc shows period projection.
          </p>
        </div>

        <div className="divide-y divide-slate-200 dark:divide-[#1E2E4D] text-sm">
          <div className="py-2 flex items-center justify-between gap-3">
            <span className="text-slate-600 dark:text-slate-400">Minimum Net Target</span>
            <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
              {metrics.minimumTarget !== null ? formatGHS(metrics.minimumTarget) : 'Not set'}
            </span>
          </div>

          <div className="py-2 flex items-center justify-between gap-3">
            <span className="text-slate-600 dark:text-slate-400">Remaining to Minimum</span>
            <span
              className={`font-mono font-semibold tabular-nums ${
                metrics.remainingToMinimum === 0
                  ? 'text-green-700 dark:text-green-400'
                  : 'text-slate-900 dark:text-white'
              }`}
            >
              {metrics.remainingToMinimum !== null
                ? metrics.remainingToMinimum === 0
                  ? 'Reached (GH₵0.00)'
                  : formatGHS(metrics.remainingToMinimum)
                : '—'}
            </span>
          </div>

          <div className="py-2 flex items-center justify-between gap-3">
            <span className="text-slate-600 dark:text-slate-400 inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-blue-700 dark:bg-blue-400 inline-block" />
              Desired Net Target
            </span>
            <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
              {metrics.desiredTarget !== null
                ? `${formatGHS(metrics.desiredTarget)} (${metrics.desiredTargetPercent?.toFixed(0)}%)`
                : 'Not set'}
            </span>
          </div>

          <div className="py-2 flex items-center justify-between gap-3">
            <span className="text-slate-600 dark:text-slate-400">Remaining to Desired</span>
            <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
              {metrics.remainingToDesired !== null
                ? metrics.remainingToDesired === 0
                  ? 'Reached (GH₵0.00)'
                  : formatGHS(metrics.remainingToDesired)
                : '—'}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
