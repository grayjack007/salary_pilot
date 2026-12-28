import React from 'react';
import { ArrowRightLeft, FileCheck2 } from 'lucide-react';
import { formatGHS } from '../../core/config/appConfig';
import type { ForecastVsActualComparison } from '../../core/forecast/forecastEngine';
import type { PlatformPersonality } from '../../core/types/domain';
import { SurfaceCard } from '../../components/ui/Primitives';

interface ForecastVsActualCardProps {
  comparison: ForecastVsActualComparison | null;
  platform: PlatformPersonality;
}

function formatDiff(diff: number): string {
  if (Math.abs(diff) < 0.005) return 'GH₵0.00';
  const sign = diff > 0 ? '+' : '−';
  return `${sign}${formatGHS(Math.abs(diff))}`;
}

export const ForecastVsActualCard: React.FC<ForecastVsActualCardProps> = ({
  comparison,
  platform,
}) => {
  if (!comparison) {
    return (
      <SurfaceCard platform={platform} className="p-6 space-y-2">
        <div className="flex items-center gap-2 text-blue-700 dark:text-blue-400">
          <ArrowRightLeft className="w-4 h-4" />
          <h3 className="font-display font-semibold text-base text-slate-900 dark:text-white">
            Forecast vs. Actual Payslip Audit
          </h3>
        </div>
        <p className="text-sm text-slate-600 dark:text-slate-400">
          Once you upload and verify a monthly payslip, SalaryPilot Ghana automatically compares it
          against your preserved forecast snapshot and explains every variance.
        </p>
      </SurfaceCard>
    );
  }

  const rows = [
    {
      label: 'Net Salary',
      forecast: comparison.forecastNet,
      actual: comparison.actualNet,
      diff: comparison.netDifference,
      bold: true,
    },
    {
      label: 'Gross Earnings',
      forecast: comparison.forecastGross,
      actual: comparison.actualGross,
      diff: comparison.grossDifference,
      bold: false,
    },
    {
      label: 'Overtime Earnings',
      forecast: comparison.forecastOvertime,
      actual: comparison.actualOvertime,
      diff: comparison.overtimeDifference,
      bold: false,
    },
    {
      label: 'Bonus Earnings',
      forecast: comparison.forecastBonuses,
      actual: comparison.actualBonuses,
      diff: comparison.bonusesDifference,
      bold: false,
    },
    {
      label: 'Statutory (SSNIT + PAYE)',
      forecast: comparison.forecastStatutory,
      actual: comparison.actualStatutory,
      diff: comparison.statutoryDifference,
      bold: false,
      invertColor: true,
    },
    {
      label: 'Other Deductions',
      forecast: comparison.forecastOtherDeductions,
      actual: comparison.actualOtherDeductions,
      diff: comparison.otherDeductionsDifference,
      bold: false,
      invertColor: true,
    },
  ];

  return (
    <SurfaceCard platform={platform} className="p-6 space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-2">
            <FileCheck2 className="w-4 h-4 text-blue-700 dark:text-blue-400" />
            <h3 className="font-display font-semibold text-base text-slate-900 dark:text-white">
              Forecast vs. Actual ({comparison.payPeriodMonth})
            </h3>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {comparison.source === 'saved_snapshot' && comparison.snapshotCapturedAt
              ? `Compared against preserved forecast snapshot from ${new Date(
                  comparison.snapshotCapturedAt
                ).toLocaleDateString('en-GH')}`
              : 'Compared against effective-dated baseline payroll forecast'}
          </p>
        </div>

        <div className="text-right">
          <span className="text-xs text-slate-500 dark:text-slate-400 block">Net Variance</span>
          <span
            className={`font-mono font-bold text-base tabular-nums ${
              comparison.netDifference > 0
                ? 'text-green-700 dark:text-green-400'
                : comparison.netDifference < 0
                  ? 'text-red-600 dark:text-red-400'
                  : 'text-slate-900 dark:text-white'
            }`}
          >
            {formatDiff(comparison.netDifference)}
          </span>
        </div>
      </div>

      {/* Comparison Table */}
      <div className="overflow-x-auto">
        <table className="w-full text-xs sm:text-sm">
          <thead>
            <tr className="border-b border-slate-200 dark:border-[#1E2E4D] text-slate-500 dark:text-slate-400 text-left">
              <th className="py-2 font-medium">Component</th>
              <th className="py-2 font-medium text-right">Forecast</th>
              <th className="py-2 font-medium text-right">Actual</th>
              <th className="py-2 font-medium text-right">Difference</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-[#1E2E4D]">
            {rows.map((r) => {
              const positiveIsGood = !r.invertColor;
              const diffCls =
                Math.abs(r.diff) < 0.01
                  ? 'text-slate-500 dark:text-slate-400'
                  : (r.diff > 0) === positiveIsGood
                    ? 'text-green-700 dark:text-green-400'
                    : 'text-red-600 dark:text-red-400';

              return (
                <tr key={r.label} className={r.bold ? 'font-semibold' : ''}>
                  <td className="py-2 text-slate-800 dark:text-slate-200">{r.label}</td>
                  <td className="py-2 text-right font-mono tabular-nums text-slate-600 dark:text-slate-300">
                    {formatGHS(r.forecast)}
                  </td>
                  <td className="py-2 text-right font-mono tabular-nums text-slate-900 dark:text-white">
                    {formatGHS(r.actual)}
                  </td>
                  <td className={`py-2 text-right font-mono tabular-nums ${diffCls}`}>
                    {formatDiff(r.diff)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Plain-language Explanations */}
      <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#0B1324] border border-slate-200 dark:border-[#1E2E4D] space-y-1.5">
        <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
          Why Actual Differed From Forecast
        </p>
        <ul className="space-y-1 text-xs text-slate-600 dark:text-slate-300">
          {comparison.explanations.map((line, i) => (
            <li key={i}>• {line}</li>
          ))}
        </ul>
      </div>
    </SurfaceCard>
  );
};
