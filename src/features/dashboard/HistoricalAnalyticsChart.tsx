import React, { useState } from 'react';
import { FileSpreadsheet, Upload } from 'lucide-react';
import { formatGHS } from '../../core/config/appConfig';
import type {
  HistoricalAnalyticsPoint,
  HistoricalAnalyticsSummary,
} from '../../core/forecast/forecastEngine';
import type { PlatformPersonality } from '../../core/types/domain';
import { Button, SurfaceCard } from '../../components/ui/Primitives';

export type AnalyticsMetricView = 'earnings_vs_forecast' | 'deductions' | 'overtime_bonuses';

interface HistoricalAnalyticsChartProps {
  analytics: HistoricalAnalyticsSummary;
  platform: PlatformPersonality;
  selectedMonth: string | null;
  onSelectMonth: (month: string) => void;
  onUploadPayslip: () => void;
}

export const HistoricalAnalyticsChart: React.FC<HistoricalAnalyticsChartProps> = ({
  analytics,
  platform,
  selectedMonth,
  onSelectMonth,
  onUploadPayslip,
}) => {
  const [metricView, setMetricView] = useState<AnalyticsMetricView>('earnings_vs_forecast');
  const [hoveredMonth, setHoveredMonth] = useState<string | null>(null);

  if (!analytics.hasData) {
    return (
      <SurfaceCard platform={platform} className="p-6 sm:p-8 text-center space-y-3">
        <div className="w-11 h-11 rounded-xl bg-blue-50 dark:bg-[#13203B] text-blue-700 dark:text-blue-400 mx-auto flex items-center justify-center">
          <FileSpreadsheet className="w-5 h-5" />
        </div>
        <h3 className="font-display font-semibold text-base text-slate-900 dark:text-white">
          No Verified Historical Payslips Yet
        </h3>
        <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
          Upload and verify your past monthly payslips (PDF, JPG, or PNG) to view real monthly gross,
          net, PAYE, SSNIT, overtime, bonus, and forecast-vs-actual trends.
        </p>
        <div className="pt-1">
          <Button
            type="button"
            variant="primary"
            size="sm"
            platform={platform}
            onClick={onUploadPayslip}
          >
            <Upload className="w-4 h-4" />
            <span>Upload Payslips</span>
          </Button>
        </div>
      </SurfaceCard>
    );
  }

  const points = analytics.points;
  const activePoint: HistoricalAnalyticsPoint =
    points.find((p) => p.payPeriodMonth === (hoveredMonth ?? selectedMonth)) ??
    points[points.length - 1];

  const chartWidth = Math.max(520, points.length * 92);
  const chartHeight = 230;
  const padLeft = 64;
  const padRight = 24;
  const padTop = 20;
  const padBottom = 38;
  const innerW = chartWidth - padLeft - padRight;
  const innerH = chartHeight - padTop - padBottom;

  const maxValue = Math.max(
    100,
    ...points.flatMap((p) => {
      if (metricView === 'earnings_vs_forecast') {
        return [p.grossSalary, p.netSalary, p.forecastedNet ?? 0];
      }
      if (metricView === 'deductions') {
        return [p.payeDeduction, p.ssnitDeduction, p.otherDeductions];
      }
      return [p.overtimeEarnings, p.bonusesTotal];
    })
  );

  const scaleY = (v: number) => padTop + innerH - (Math.max(0, v) / maxValue) * innerH;
  const groupWidth = innerW / points.length;

  const forecastLineCoords = points
    .map((p, idx) => {
      if (p.forecastedNet === null) return null;
      const x = padLeft + idx * groupWidth + groupWidth / 2;
      const y = scaleY(p.forecastedNet);
      return `${x},${y}`;
    })
    .filter(Boolean)
    .join(' ');

  return (
    <div className="space-y-4">
      {/* Metric Toggle Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-[#0B1324] border border-slate-200 dark:border-[#1E2E4D]">
          {(
            [
              { id: 'earnings_vs_forecast', label: 'Gross, Net & Forecast' },
              { id: 'deductions', label: 'PAYE, SSNIT & Other' },
              { id: 'overtime_bonuses', label: 'Overtime & Bonuses' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setMetricView(tab.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                metricView === tab.id
                  ? 'bg-blue-700 text-white dark:bg-blue-600'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Legend */}
        <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 dark:text-slate-400">
          {metricView === 'earnings_vs_forecast' && (
            <>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-blue-700 dark:bg-blue-500" />
                Gross
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-green-600 dark:bg-green-500" />
                Actual Net
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-0.5 bg-yellow-500 dark:bg-yellow-400" />
                Forecast Net
              </span>
            </>
          )}
          {metricView === 'deductions' && (
            <>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-red-600 dark:bg-red-500" />
                PAYE
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-blue-600 dark:bg-blue-400" />
                SSNIT
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-yellow-500 dark:bg-yellow-400" />
                Other
              </span>
            </>
          )}
          {metricView === 'overtime_bonuses' && (
            <>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-blue-700 dark:bg-blue-500" />
                Overtime
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm bg-yellow-500 dark:bg-yellow-400" />
                Bonuses
              </span>
            </>
          )}
        </div>
      </div>

      {/* Scrollable Responsive SVG Chart */}
      <div className="overflow-x-auto">
        <svg
          viewBox={`0 0 ${chartWidth} ${chartHeight}`}
          className="w-full min-w-[460px] h-[230px]"
          role="img"
          aria-label="Historical monthly salary trends chart"
        >
          {/* Horizontal grid ticks */}
          {[0, 0.25, 0.5, 0.75, 1].map((t) => {
            const val = maxValue * t;
            const y = scaleY(val);
            return (
              <g key={t}>
                <line
                  x1={padLeft}
                  y1={y}
                  x2={chartWidth - padRight}
                  y2={y}
                  strokeWidth={1}
                  className="stroke-slate-200 dark:stroke-[#1E2E4D]"
                />
                <text
                  x={padLeft - 8}
                  y={y + 4}
                  textAnchor="end"
                  className="fill-slate-500 dark:fill-slate-400 text-[10px] font-mono"
                >
                  {val >= 1000 ? `${(val / 1000).toFixed(1)}k` : Math.round(val)}
                </text>
              </g>
            );
          })}

          {/* Grouped Bars */}
          {points.map((p, idx) => {
            const cx = padLeft + idx * groupWidth + groupWidth / 2;
            const isSelected = p.payPeriodMonth === activePoint.payPeriodMonth;
            const barW = Math.min(20, Math.max(10, groupWidth * 0.24));

            const series =
              metricView === 'earnings_vs_forecast'
                ? [
                    {
                      key: 'gross',
                      val: p.grossSalary,
                      cls: 'fill-blue-700 dark:fill-blue-500',
                    },
                    {
                      key: 'net',
                      val: p.netSalary,
                      cls: 'fill-green-600 dark:fill-green-500',
                    },
                  ]
                : metricView === 'deductions'
                  ? [
                      {
                        key: 'paye',
                        val: p.payeDeduction,
                        cls: 'fill-red-600 dark:fill-red-500',
                      },
                      {
                        key: 'ssnit',
                        val: p.ssnitDeduction,
                        cls: 'fill-blue-600 dark:fill-blue-400',
                      },
                      {
                        key: 'other',
                        val: p.otherDeductions,
                        cls: 'fill-yellow-500 dark:fill-yellow-400',
                      },
                    ]
                  : [
                      {
                        key: 'ot',
                        val: p.overtimeEarnings,
                        cls: 'fill-blue-700 dark:fill-blue-500',
                      },
                      {
                        key: 'bonus',
                        val: p.bonusesTotal,
                        cls: 'fill-yellow-500 dark:fill-yellow-400',
                      },
                    ];

            const totalBarsW = series.length * barW + (series.length - 1) * 4;
            const startX = cx - totalBarsW / 2;

            return (
              <g
                key={p.payslipId}
                className="cursor-pointer"
                onMouseEnter={() => setHoveredMonth(p.payPeriodMonth)}
                onMouseLeave={() => setHoveredMonth(null)}
                onClick={() => onSelectMonth(p.payPeriodMonth)}
              >
                {isSelected && (
                  <rect
                    x={padLeft + idx * groupWidth + 4}
                    y={padTop}
                    width={groupWidth - 8}
                    height={innerH}
                    rx={8}
                    className="fill-blue-50/70 dark:fill-[#13203B]/70"
                  />
                )}

                {series.map((s, sIdx) => {
                  const y = scaleY(s.val);
                  const h = Math.max(2, padTop + innerH - y);
                  return (
                    <rect
                      key={s.key}
                      x={startX + sIdx * (barW + 4)}
                      y={y}
                      width={barW}
                      height={h}
                      rx={3}
                      className={`${s.cls} transition-all duration-300`}
                    />
                  );
                })}

                <text
                  x={cx}
                  y={chartHeight - 12}
                  textAnchor="middle"
                  className={`text-[11px] font-mono ${
                    isSelected
                      ? 'fill-blue-700 dark:fill-yellow-400 font-semibold'
                      : 'fill-slate-600 dark:fill-slate-400'
                  }`}
                >
                  {p.payPeriodMonth}
                </text>
              </g>
            );
          })}

          {/* Forecast Net Line Overlay */}
          {metricView === 'earnings_vs_forecast' && forecastLineCoords && (
            <>
              <polyline
                fill="none"
                strokeWidth={2.5}
                points={forecastLineCoords}
                className="stroke-yellow-500 dark:stroke-yellow-400"
              />
              {points.map((p, idx) => {
                if (p.forecastedNet === null) return null;
                const cx = padLeft + idx * groupWidth + groupWidth / 2;
                const cy = scaleY(p.forecastedNet);
                return (
                  <circle
                    key={`fc-${p.payslipId}`}
                    cx={cx}
                    cy={cy}
                    r={4}
                    className="fill-yellow-500 dark:fill-yellow-400 stroke-white dark:stroke-[#0B1324]"
                    strokeWidth={1.5}
                  />
                );
              })}
            </>
          )}
        </svg>
      </div>

      {/* Selected / Inspected Period Detail Strip */}
      <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#0B1324] border border-slate-200 dark:border-[#1E2E4D] grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3 text-xs">
        <div>
          <span className="block text-slate-500 dark:text-slate-400">Period</span>
          <span className="font-mono font-semibold text-slate-900 dark:text-white">
            {activePoint.payPeriodMonth}
          </span>
        </div>
        <div>
          <span className="block text-slate-500 dark:text-slate-400">Gross</span>
          <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
            {formatGHS(activePoint.grossSalary)}
          </span>
        </div>
        <div>
          <span className="block text-slate-500 dark:text-slate-400">Actual Net</span>
          <span className="font-mono font-semibold tabular-nums text-green-700 dark:text-green-400">
            {formatGHS(activePoint.netSalary)}
          </span>
        </div>
        <div>
          <span className="block text-slate-500 dark:text-slate-400">Forecast Net</span>
          <span className="font-mono font-semibold tabular-nums text-yellow-700 dark:text-yellow-400">
            {activePoint.forecastedNet !== null ? formatGHS(activePoint.forecastedNet) : '—'}
          </span>
        </div>
        <div>
          <span className="block text-slate-500 dark:text-slate-400">PAYE / SSNIT</span>
          <span className="font-mono font-semibold tabular-nums text-red-600 dark:text-red-400">
            {formatGHS(activePoint.payeDeduction)} / {formatGHS(activePoint.ssnitDeduction)}
          </span>
        </div>
        <div>
          <span className="block text-slate-500 dark:text-slate-400">Overtime</span>
          <span className="font-mono font-semibold tabular-nums text-blue-700 dark:text-blue-400">
            {formatGHS(activePoint.overtimeEarnings)}
          </span>
        </div>
        <div>
          <span className="block text-slate-500 dark:text-slate-400">Bonuses</span>
          <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
            {formatGHS(activePoint.bonusesTotal)}
          </span>
        </div>
      </div>
    </div>
  );
};
