import React, { useState } from 'react';
import { ChevronDown, ChevronUp, Info } from 'lucide-react';
import { formatGHS } from '../../core/config/appConfig';
import type {
  ForecastScenarioId,
  ForecastScenarioResult,
} from '../../core/forecast/forecastEngine';
import type { PlatformPersonality } from '../../core/types/domain';
import { Button, SurfaceCard } from '../../components/ui/Primitives';

interface ForecastScenarioCardsProps {
  scenarios: {
    minimum: ForecastScenarioResult;
    likely: ForecastScenarioResult;
    maximum: ForecastScenarioResult;
  };
  platform: PlatformPersonality;
}

const SCENARIO_TITLE_TONE: Record<ForecastScenarioId, string> = {
  minimum: 'text-slate-800 dark:text-slate-100',
  likely: 'text-blue-700 dark:text-blue-400',
  maximum: 'text-green-700 dark:text-green-400',
};

export const ForecastScenarioCards: React.FC<ForecastScenarioCardsProps> = ({
  scenarios,
  platform,
}) => {
  const [inspectedId, setInspectedId] = useState<ForecastScenarioId | null>(null);

  const ordered = [scenarios.minimum, scenarios.likely, scenarios.maximum];
  const inspectedScenario = inspectedId ? scenarios[inspectedId] : null;

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {ordered.map((sc) => {
          const isInspected = inspectedId === sc.id;
          return (
            <SurfaceCard
              key={sc.id}
              platform={platform}
              className={`p-5 flex flex-col justify-between gap-4 ${
                sc.id === 'likely'
                  ? 'ring-1 ring-blue-600/35 dark:ring-blue-400/35'
                  : ''
              }`}
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h4 className={`font-display font-bold text-base ${SCENARIO_TITLE_TONE[sc.id]}`}>
                      {sc.label} Forecast
                    </h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      {sc.description}
                    </p>
                  </div>
                </div>

                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Projected Net Salary</p>
                  <p className="font-display font-bold text-2xl tabular-nums text-slate-900 dark:text-white mt-0.5">
                    {formatGHS(sc.projectedNet)}
                  </p>
                </div>

                <div className="space-y-1.5 text-xs pt-2 border-t border-slate-200 dark:border-[#1E2E4D]">
                  <div className="flex justify-between">
                    <span className="text-slate-500 dark:text-slate-400">Projected Gross</span>
                    <span className="font-mono tabular-nums text-slate-900 dark:text-white">
                      {formatGHS(sc.projectedGross)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500 dark:text-slate-400">Overtime Included</span>
                    <span className="font-mono tabular-nums text-blue-700 dark:text-blue-400">
                      {formatGHS(sc.overtimeIncluded)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500 dark:text-slate-400">Bonuses Included</span>
                    <span className="font-mono tabular-nums text-slate-900 dark:text-white">
                      {formatGHS(sc.bonusesIncluded)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500 dark:text-slate-400">SSNIT &amp; PAYE</span>
                    <span className="font-mono tabular-nums text-red-600 dark:text-red-400">
                      −{formatGHS(sc.statutoryDeductions)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500 dark:text-slate-400">Other Deductions</span>
                    <span className="font-mono tabular-nums text-red-600 dark:text-red-400">
                      −{formatGHS(sc.otherDeductions)}
                    </span>
                  </div>
                </div>

                <div className="pt-2 border-t border-slate-200 dark:border-[#1E2E4D] space-y-1.5">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 flex items-center gap-1">
                    <Info className="w-3.5 h-3.5" />
                    <span>Assumptions</span>
                  </p>
                  <ul className="space-y-1 text-xs text-slate-600 dark:text-slate-300">
                    {sc.assumptions.map((a, idx) => (
                      <li key={idx} className="leading-snug">
                        • {a}
                      </li>
                    ))}
                  </ul>
                </div>
              </div>

              <Button
                type="button"
                variant={isInspected ? 'primary' : 'secondary'}
                size="sm"
                fullWidth
                platform={platform}
                onClick={() => setInspectedId(isInspected ? null : sc.id)}
              >
                <span>{isInspected ? 'Hide Breakdown' : 'Inspect Calculation'}</span>
                {isInspected ? (
                  <ChevronUp className="w-4 h-4" />
                ) : (
                  <ChevronDown className="w-4 h-4" />
                )}
              </Button>
            </SurfaceCard>
          );
        })}
      </div>

      {/* Expandable Full Calculation Breakdown Panel for Selected Scenario */}
      {inspectedScenario && (
        <SurfaceCard platform={platform} className="p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="font-display font-semibold text-base text-slate-900 dark:text-white">
                {inspectedScenario.label} Scenario — Full Engine Breakdown (
                {inspectedScenario.calculation.period.label})
              </h4>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Hourly basic rate: {formatGHS(inspectedScenario.calculation.hourlyBasicRate)}/hr ·{' '}
                {inspectedScenario.calculation.standardWorkingDays} working days ·{' '}
                {inspectedScenario.calculation.statutory.ruleSetLabel}
              </p>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              platform={platform}
              onClick={() => setInspectedId(null)}
            >
              Close Breakdown
            </Button>
          </div>

          {inspectedScenario.calculation.lineItems.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">
              No salary line items available yet. Add a salary profile to populate calculation rows.
            </p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-[#1E2E4D]">
              {inspectedScenario.calculation.lineItems.map((item) => {
                const isDed =
                  item.section === 'statutory' ||
                  item.section === 'deduction' ||
                  (item.section === 'attendance_leave' && item.amount > 0);
                return (
                  <div key={item.id} className="py-2.5 flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 dark:text-white">
                        {item.label}
                      </p>
                      <p className="text-xs font-mono text-slate-500 dark:text-slate-400 break-words">
                        {item.formula}
                      </p>
                    </div>
                    <span
                      className={`font-mono text-sm font-semibold tabular-nums whitespace-nowrap shrink-0 ${
                        item.certainty === 'informational'
                          ? 'text-slate-500 dark:text-slate-400'
                          : isDed
                            ? 'text-red-600 dark:text-red-400'
                            : 'text-slate-900 dark:text-white'
                      }`}
                    >
                      {isDed && item.amount > 0 ? '−' : ''}
                      {formatGHS(item.amount)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </SurfaceCard>
      )}
    </div>
  );
};
