import React, { useEffect, useState } from 'react';
import {
  ArrowUpRight,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  History,
  Plus,
  Trash2,
  Wallet,
} from 'lucide-react';
import { formatGHS } from '../../core/config/appConfig';
import {
  getEffectiveSalaryStructure,
  resolveComponentAmount,
  salaryService,
  summarizeSalaryStructure,
} from '../../core/salary/salaryService';
import type {
  PercentageBasis,
  PlatformPersonality,
  SalaryChangeType,
  SalaryComponentCategory,
  SalaryComponentItem,
  SalaryComponentValueMode,
  SalaryStructureRecord,
  UnlockedSession,
} from '../../core/types/domain';
import { Button, SurfaceCard, TextInput } from '../../components/ui/Primitives';
import type { RouteNavigationIntent } from '../navigation/quickActions';

interface SalaryProfileViewProps {
  session: UnlockedSession;
  platform: PlatformPersonality;
  onSessionUpdated: (next: UnlockedSession) => void;
  navigationIntent?: RouteNavigationIntent | null;
}

interface DraftComponent {
  id: string;
  name: string;
  category: SalaryComponentCategory;
  mode: SalaryComponentValueMode;
  amountText: string;
  percentageText: string;
  percentageAppliesTo: PercentageBasis;
}

const EMPLOYMENT_CATEGORIES = [
  'Permanent Staff',
  'Production-Line Staff',
  'Warehouse Issuing Officer',
  'Contract Staff',
  'Management',
];

function toDraftComponents(items: SalaryComponentItem[]): DraftComponent[] {
  return items.map((item) => ({
    id: item.id,
    name: item.name,
    category: item.category,
    mode: item.mode,
    amountText: String(item.amount),
    percentageText: item.percentageValue !== undefined ? String(item.percentageValue) : '',
    percentageAppliesTo: item.percentageAppliesTo ?? 'basic',
  }));
}

function parseDraftComponents(
  drafts: DraftComponent[],
  basicSalary: number,
  grossEstimate: number
): Array<Omit<SalaryComponentItem, 'id'> & { id?: string }> {
  return drafts
    .filter((d) => d.name.trim() !== '')
    .map((d) => {
      if (d.mode === 'percentage') {
        const pct = Number.parseFloat(d.percentageText || '0');
        const basis = d.percentageAppliesTo === 'gross' ? grossEstimate : basicSalary;
        const resolved = Math.round(((basis * pct) / 100) * 100) / 100;
        return {
          id: d.id,
          name: d.name.trim(),
          category: d.category,
          mode: 'percentage' as const,
          amount: Number.isFinite(resolved) ? Math.max(0, resolved) : 0,
          percentageValue: Number.isFinite(pct) ? pct : 0,
          percentageAppliesTo: d.percentageAppliesTo,
        };
      }
      const amt = Number.parseFloat(d.amountText || '0');
      return {
        id: d.id,
        name: d.name.trim(),
        category: d.category,
        mode: 'fixed' as const,
        amount: Number.isFinite(amt) ? amt : -1,
      };
    });
}

function formatChangeType(type: SalaryChangeType): string {
  switch (type) {
    case 'initial':
      return 'Initial Salary Structure';
    case 'increment':
      return 'Salary Increment';
    case 'promotion':
      return 'Promotion';
    case 'adjustment':
      return 'Structure Adjustment';
  }
}

export const SalaryProfileView: React.FC<SalaryProfileViewProps> = ({
  session,
  platform,
  onSessionUpdated,
  navigationIntent,
}) => {
  const { salaryHistory, profile } = session.vault;
  const { active, upcoming, chronological } = getEffectiveSalaryStructure(salaryHistory);

  const [formOpen, setFormOpen] = useState(salaryHistory.length === 0);
  const [expandedHistoryId, setExpandedHistoryId] = useState<string | null>(null);

  useEffect(() => {
    if (!navigationIntent?.salarySection) return;
    if (navigationIntent.salarySection === 'update') {
      setFormOpen(true);
    } else if (navigationIntent.salarySection === 'history') {
      setFormOpen(false);
      const el = document.getElementById('salary-history-section');
      el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }, [navigationIntent]);

  // Form state initialized from active structure or profile
  const [changeType, setChangeType] = useState<SalaryChangeType>(
    salaryHistory.length === 0 ? 'initial' : 'increment'
  );
  const [effectiveDate, setEffectiveDate] = useState(new Date().toISOString().slice(0, 10));
  const [reason, setReason] = useState(
    salaryHistory.length === 0 ? 'Initial employment salary setup' : ''
  );
  const [department, setDepartment] = useState(active?.department || profile.department);
  const [jobTitle, setJobTitle] = useState(active?.jobTitle || profile.jobTitle);
  const [employmentCategory, setEmploymentCategory] = useState(
    active?.employmentCategory || profile.employmentCategory || 'Permanent Staff'
  );

  const [basicSalaryText, setBasicSalaryText] = useState(
    active ? String(active.basicSalary) : ''
  );
  const [positionAllowanceText, setPositionAllowanceText] = useState(
    active ? String(active.positionAllowance) : '0'
  );

  const [otherAllowances, setOtherAllowances] = useState<DraftComponent[]>(
    active ? toDraftComponents(active.otherAllowances) : []
  );
  const [bonuses, setBonuses] = useState<DraftComponent[]>(
    active ? toDraftComponents(active.bonuses) : []
  );
  const [specialEarnings, setSpecialEarnings] = useState<DraftComponent[]>(
    active ? toDraftComponents(active.specialEarnings) : []
  );
  const [deductions, setDeductions] = useState<DraftComponent[]>(
    active ? toDraftComponents(active.deductions) : []
  );

  // SSNIT & PAYE optional user-declared fields
  const [ssnitNumber, setSsnitNumber] = useState(active?.ssnitInfo.ssnitNumber ?? '');
  const [ssnitEmployeeText, setSsnitEmployeeText] = useState(
    active?.ssnitInfo.employeeContributionAmount !== null &&
      active?.ssnitInfo.employeeContributionAmount !== undefined
      ? String(active.ssnitInfo.employeeContributionAmount)
      : ''
  );
  const [ssnitEmployerText, setSsnitEmployerText] = useState(
    active?.ssnitInfo.employerContributionAmount !== null &&
      active?.ssnitInfo.employerContributionAmount !== undefined
      ? String(active.ssnitInfo.employerContributionAmount)
      : ''
  );
  const [tier3Text, setTier3Text] = useState(
    active?.ssnitInfo.tier3VoluntaryAmount !== null &&
      active?.ssnitInfo.tier3VoluntaryAmount !== undefined
      ? String(active.ssnitInfo.tier3VoluntaryAmount)
      : ''
  );

  const [tinNumber, setTinNumber] = useState(active?.payeInfo.tinNumber ?? '');
  const [declaredPayeText, setDeclaredPayeText] = useState(
    active?.payeInfo.declaredMonthlyPaye !== null &&
      active?.payeInfo.declaredMonthlyPaye !== undefined
      ? String(active.payeInfo.declaredMonthlyPaye)
      : ''
  );
  const [taxReliefText, setTaxReliefText] = useState(
    active?.payeInfo.taxReliefAmount !== null &&
      active?.payeInfo.taxReliefAmount !== undefined
      ? String(active.payeInfo.taxReliefAmount)
      : ''
  );

  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  const openChangeForm = (presetType: SalaryChangeType) => {
    const latest = chronological[chronological.length - 1] ?? active;
    setChangeType(presetType);
    setEffectiveDate(new Date().toISOString().slice(0, 10));
    setReason('');
    setDepartment(latest?.department || profile.department);
    setJobTitle(latest?.jobTitle || profile.jobTitle);
    setEmploymentCategory(
      latest?.employmentCategory || profile.employmentCategory || 'Permanent Staff'
    );
    setBasicSalaryText(latest ? String(latest.basicSalary) : '');
    setPositionAllowanceText(latest ? String(latest.positionAllowance) : '0');
    setOtherAllowances(latest ? toDraftComponents(latest.otherAllowances) : []);
    setBonuses(latest ? toDraftComponents(latest.bonuses) : []);
    setSpecialEarnings(latest ? toDraftComponents(latest.specialEarnings) : []);
    setDeductions(latest ? toDraftComponents(latest.deductions) : []);
    setSsnitNumber(latest?.ssnitInfo.ssnitNumber ?? '');
    setSsnitEmployeeText(
      latest?.ssnitInfo.employeeContributionAmount !== null &&
        latest?.ssnitInfo.employeeContributionAmount !== undefined
        ? String(latest.ssnitInfo.employeeContributionAmount)
        : ''
    );
    setSsnitEmployerText(
      latest?.ssnitInfo.employerContributionAmount !== null &&
        latest?.ssnitInfo.employerContributionAmount !== undefined
        ? String(latest.ssnitInfo.employerContributionAmount)
        : ''
    );
    setTier3Text(
      latest?.ssnitInfo.tier3VoluntaryAmount !== null &&
        latest?.ssnitInfo.tier3VoluntaryAmount !== undefined
        ? String(latest.ssnitInfo.tier3VoluntaryAmount)
        : ''
    );
    setTinNumber(latest?.payeInfo.tinNumber ?? '');
    setDeclaredPayeText(
      latest?.payeInfo.declaredMonthlyPaye !== null &&
        latest?.payeInfo.declaredMonthlyPaye !== undefined
        ? String(latest.payeInfo.declaredMonthlyPaye)
        : ''
    );
    setTaxReliefText(
      latest?.payeInfo.taxReliefAmount !== null &&
        latest?.payeInfo.taxReliefAmount !== undefined
        ? String(latest.payeInfo.taxReliefAmount)
        : ''
    );
    setFeedback(null);
    setFormOpen(true);
  };

  const addDraftComponent = (
    setter: React.Dispatch<React.SetStateAction<DraftComponent[]>>,
    category: SalaryComponentCategory
  ) => {
    setter((prev) => [
      ...prev,
      {
        id: `${category}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        name: '',
        category,
        mode: 'fixed',
        amountText: '0',
        percentageText: '0',
        percentageAppliesTo: 'basic',
      },
    ]);
  };

  const updateDraftComponent = (
    setter: React.Dispatch<React.SetStateAction<DraftComponent[]>>,
    id: string,
    patch: Partial<DraftComponent>
  ) => {
    setter((prev) => prev.map((item) => (item.id === id ? { ...item, ...patch } : item)));
  };

  const removeDraftComponent = (
    setter: React.Dispatch<React.SetStateAction<DraftComponent[]>>,
    id: string
  ) => {
    setter((prev) => prev.filter((item) => item.id !== id));
  };

  const parseOptionalNumber = (raw: string): number | null => {
    const t = raw.trim();
    if (!t) return null;
    const n = Number.parseFloat(t);
    return Number.isNaN(n) ? Number.NaN : n;
  };

  const handleSaveStructure = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setBusy(true);
    try {
      const basicSalary = Number.parseFloat(basicSalaryText);
      const positionAllowance = Number.parseFloat(positionAllowanceText || '0');
      const baseGross =
        (Number.isFinite(basicSalary) ? basicSalary : 0) +
        (Number.isFinite(positionAllowance) ? positionAllowance : 0);

      const result = await salaryService.recordSalaryStructure(session, {
        effectiveDate,
        changeType,
        reason,
        department,
        jobTitle,
        employmentCategory,
        basicSalary,
        positionAllowance,
        otherAllowances: parseDraftComponents(otherAllowances, basicSalary || 0, baseGross),
        bonuses: parseDraftComponents(bonuses, basicSalary || 0, baseGross),
        specialEarnings: parseDraftComponents(specialEarnings, basicSalary || 0, baseGross),
        deductions: parseDraftComponents(deductions, basicSalary || 0, baseGross),
        ssnitInfo: {
          ssnitNumber,
          employeeContributionAmount: parseOptionalNumber(ssnitEmployeeText),
          employerContributionAmount: parseOptionalNumber(ssnitEmployerText),
          tier3VoluntaryAmount: parseOptionalNumber(tier3Text),
          notes: '',
        },
        payeInfo: {
          tinNumber,
          declaredMonthlyPaye: parseOptionalNumber(declaredPayeText),
          taxReliefAmount: parseOptionalNumber(taxReliefText),
          notes: '',
        },
      });

      onSessionUpdated(result.session);
      setFormOpen(false);
      setFeedback({
        type: 'success',
        text: `Saved ${formatChangeType(result.created.changeType).toLowerCase()} effective ${result.created.effectiveDate}. Historical records were preserved.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save salary structure.',
      });
    } finally {
      setBusy(false);
    }
  };

  const renderComponentEditor = (
    title: string,
    hint: string,
    items: DraftComponent[],
    setter: React.Dispatch<React.SetStateAction<DraftComponent[]>>,
    category: SalaryComponentCategory,
    placeholderName: string
  ) => (
    <div className="space-y-3 pt-4 border-t border-slate-200 dark:border-[#1E2E4D]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-sm font-semibold text-slate-900 dark:text-white">{title}</h4>
          <p className="text-xs text-slate-500 dark:text-slate-400">{hint}</p>
        </div>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          platform={platform}
          onClick={() => addDraftComponent(setter, category)}
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Add Item</span>
        </Button>
      </div>

      {items.length > 0 && (
        <div className="space-y-2.5">
          {items.map((item) => (
            <div
              key={item.id}
              className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end p-3 rounded-lg bg-slate-50 dark:bg-[#0B1324] border border-slate-200 dark:border-[#1E2E4D]"
            >
              <div className="sm:col-span-4">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Label
                </label>
                <input
                  type="text"
                  placeholder={placeholderName}
                  value={item.name}
                  onChange={(e) =>
                    updateDraftComponent(setter, item.id, { name: e.target.value })
                  }
                  className="w-full min-h-[40px] rounded-lg border border-slate-300 dark:border-[#24365C] bg-white dark:bg-[#111C33] px-3 text-sm"
                />
              </div>

              <div className="sm:col-span-3">
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                  Basis
                </label>
                <select
                  value={item.mode}
                  onChange={(e) =>
                    updateDraftComponent(setter, item.id, {
                      mode: e.target.value as SalaryComponentValueMode,
                    })
                  }
                  className="w-full min-h-[40px] rounded-lg border border-slate-300 dark:border-[#24365C] bg-white dark:bg-[#111C33] px-2.5 text-sm"
                >
                  <option value="fixed">Fixed (GH₵)</option>
                  <option value="percentage">Percentage (%)</option>
                </select>
              </div>

              {item.mode === 'fixed' ? (
                <div className="sm:col-span-4">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                    Amount (GH₵)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={item.amountText}
                    onChange={(e) =>
                      updateDraftComponent(setter, item.id, { amountText: e.target.value })
                    }
                    className="w-full min-h-[40px] rounded-lg border border-slate-300 dark:border-[#24365C] bg-white dark:bg-[#111C33] px-3 text-sm font-mono tabular-nums"
                  />
                </div>
              ) : (
                <>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Rate (%)
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={item.percentageText}
                      onChange={(e) =>
                        updateDraftComponent(setter, item.id, {
                          percentageText: e.target.value,
                        })
                      }
                      className="w-full min-h-[40px] rounded-lg border border-slate-300 dark:border-[#24365C] bg-white dark:bg-[#111C33] px-2.5 text-sm font-mono tabular-nums"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1">
                      Applies To
                    </label>
                    <select
                      value={item.percentageAppliesTo}
                      onChange={(e) =>
                        updateDraftComponent(setter, item.id, {
                          percentageAppliesTo: e.target.value as PercentageBasis,
                        })
                      }
                      className="w-full min-h-[40px] rounded-lg border border-slate-300 dark:border-[#24365C] bg-white dark:bg-[#111C33] px-2 text-xs"
                    >
                      <option value="basic">Basic</option>
                      <option value="gross">Gross</option>
                    </select>
                  </div>
                </>
              )}

              <div className="sm:col-span-1 flex justify-end">
                <button
                  type="button"
                  aria-label={`Remove ${item.name || 'item'}`}
                  onClick={() => removeDraftComponent(setter, item.id)}
                  className="min-h-[40px] min-w-[40px] rounded-lg border border-slate-200 dark:border-[#24365C] flex items-center justify-center text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );

  const activeSummary = active ? summarizeSalaryStructure(active) : null;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display font-bold text-2xl text-slate-900 dark:text-white">
            Salary Profile &amp; History
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Manage effective-dated salary structures, allowances, bonuses, deductions, SSNIT, and PAYE declarations.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {salaryHistory.length === 0 ? (
            <Button
              type="button"
              variant="primary"
              platform={platform}
              onClick={() => openChangeForm('initial')}
            >
              <Plus className="w-4 h-4" />
              <span>Create Salary Profile</span>
            </Button>
          ) : (
            <>
              <Button
                type="button"
                variant="primary"
                platform={platform}
                onClick={() => openChangeForm('increment')}
              >
                <ArrowUpRight className="w-4 h-4" />
                <span>Record Increment</span>
              </Button>
              <Button
                type="button"
                variant="accent"
                platform={platform}
                onClick={() => openChangeForm('promotion')}
              >
                <Plus className="w-4 h-4" />
                <span>Record Promotion</span>
              </Button>
            </>
          )}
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

      {/* Active Salary Structure Summary */}
      {active && activeSummary ? (
        <SurfaceCard platform={platform} className="p-6 space-y-5">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-[#1E2E4D]">
            <div>
              <p className="text-xs font-medium text-blue-700 dark:text-yellow-400">
                Active Structure
                <span aria-hidden="true" className="mx-1.5">·</span>
                <span>Effective {active.effectiveDate}</span>
                <span aria-hidden="true" className="mx-1.5">·</span>
                <span>{formatChangeType(active.changeType)}</span>
              </p>
              <h3 className="font-display font-bold text-xl text-slate-900 dark:text-white mt-0.5">
                {active.jobTitle || 'Role not specified'}
                {active.department ? ` — ${active.department}` : ''}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {active.employmentCategory}
                <span aria-hidden="true" className="mx-1.5">·</span>
                <span>{active.reason}</span>
              </p>
            </div>
            <div className="text-left md:text-right">
              <p className="text-xs text-slate-500 dark:text-slate-400">Declared Baseline Gross</p>
              <p className="font-display font-bold text-2xl text-slate-900 dark:text-white tabular-nums">
                {formatGHS(activeSummary.declaredGrossEarnings)}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4">
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Basic Salary</p>
              <p className="text-base font-semibold tabular-nums text-slate-900 dark:text-white">
                {formatGHS(activeSummary.basicSalary)}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Position Allowance</p>
              <p className="text-base font-semibold tabular-nums text-slate-900 dark:text-white">
                {formatGHS(activeSummary.positionAllowance)}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Other Allowances</p>
              <p className="text-base font-semibold tabular-nums text-slate-900 dark:text-white">
                {formatGHS(activeSummary.otherAllowancesTotal)}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Bonuses &amp; Special</p>
              <p className="text-base font-semibold tabular-nums text-slate-900 dark:text-white">
                {formatGHS(activeSummary.bonusesTotal + activeSummary.specialEarningsTotal)}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Declared Deductions</p>
              <p className="text-base font-semibold tabular-nums text-red-600 dark:text-red-400">
                {formatGHS(activeSummary.declaredTotalDeductions)}
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Baseline Net</p>
              <p className="text-base font-semibold tabular-nums text-green-700 dark:text-green-400">
                {formatGHS(activeSummary.declaredBaselineNet)}
              </p>
            </div>
          </div>

          {!activeSummary.hasDeclaredStatutoryDeductions && (
            <p className="text-xs text-slate-500 dark:text-slate-400 pt-2 border-t border-slate-200 dark:border-[#1E2E4D]">
              SSNIT and PAYE amounts reflect only your entered figures. Automated Ghanaian statutory tax calculation connects in Stage 3.
            </p>
          )}
        </SurfaceCard>
      ) : (
        !formOpen && (
          <SurfaceCard platform={platform} className="p-8 text-center space-y-3">
            <Wallet className="w-8 h-8 text-blue-700 dark:text-blue-400 mx-auto" />
            <h3 className="font-display font-semibold text-lg text-slate-900 dark:text-white">
              No Salary Profile Recorded Yet
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto">
              Create your initial salary structure to establish your basic salary, allowances, bonuses, and statutory identifiers in encrypted local storage.
            </p>
            <Button
              type="button"
              variant="primary"
              platform={platform}
              onClick={() => openChangeForm('initial')}
            >
              Create Salary Profile
            </Button>
          </SurfaceCard>
        )
      )}

      {/* Upcoming Scheduled Increments/Promotions */}
      {upcoming.length > 0 && (
        <SurfaceCard platform={platform} className="p-5 space-y-3">
          <div className="flex items-center gap-2 text-yellow-700 dark:text-yellow-400">
            <CalendarClock className="w-4 h-4" />
            <h3 className="text-sm font-semibold">
              Scheduled Future Salary Changes ({upcoming.length})
            </h3>
          </div>
          <div className="divide-y divide-slate-200 dark:divide-[#1E2E4D]">
            {upcoming.map((item) => {
              const summary = summarizeSalaryStructure(item);
              return (
                <div
                  key={item.id}
                  className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-sm"
                >
                  <div>
                    <span className="font-medium text-slate-900 dark:text-white">
                      {formatChangeType(item.changeType)}
                    </span>
                    <span aria-hidden="true" className="mx-2 text-slate-400">·</span>
                    <span className="text-slate-600 dark:text-slate-300">
                      Effective {item.effectiveDate}
                    </span>
                    <span aria-hidden="true" className="mx-2 text-slate-400">·</span>
                    <span className="text-slate-500 dark:text-slate-400">{item.reason}</span>
                  </div>
                  <span className="font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                    Basic {formatGHS(summary.basicSalary)}
                  </span>
                </div>
              );
            })}
          </div>
        </SurfaceCard>
      )}

      {/* Create / Record Salary Increment or Promotion Form */}
      {formOpen && (
        <SurfaceCard platform={platform} className="p-6 space-y-6">
          <div className="flex items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-[#1E2E4D]">
            <div>
              <h3 className="font-display font-bold text-lg text-slate-900 dark:text-white">
                {salaryHistory.length === 0
                  ? 'Create Initial Salary Structure'
                  : 'Record New Salary Structure'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Appends a new effective-dated record without overwriting previous salary history.
              </p>
            </div>
            {salaryHistory.length > 0 && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                platform={platform}
                onClick={() => setFormOpen(false)}
              >
                Cancel
              </Button>
            )}
          </div>

          <form onSubmit={handleSaveStructure} className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <label className="block text-sm font-medium text-slate-800 dark:text-slate-200">
                  Change Type
                </label>
                <select
                  value={changeType}
                  onChange={(e) => setChangeType(e.target.value as SalaryChangeType)}
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 dark:border-[#24365C] bg-white dark:bg-[#0B1324] px-3 text-sm"
                >
                  <option value="initial">Initial Setup</option>
                  <option value="increment">Salary Increment</option>
                  <option value="promotion">Promotion</option>
                  <option value="adjustment">Structure Adjustment</option>
                </select>
              </div>
              <TextInput
                label="Effective Date"
                type="date"
                value={effectiveDate}
                onChange={(e) => setEffectiveDate(e.target.value)}
                required
              />
              <TextInput
                label="Reason / Reference Note"
                placeholder="e.g. Annual increment or grade promotion"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                required
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <TextInput
                label="Department"
                placeholder="Production"
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
              />
              <TextInput
                label="Job Title"
                placeholder="Senior Operator"
                value={jobTitle}
                onChange={(e) => setJobTitle(e.target.value)}
              />
              <div className="space-y-1.5">
                <label className="block text-sm font-medium text-slate-800 dark:text-slate-200">
                  Employment Category
                </label>
                <select
                  value={employmentCategory}
                  onChange={(e) => setEmploymentCategory(e.target.value)}
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 dark:border-[#24365C] bg-white dark:bg-[#0B1324] px-3 text-sm"
                >
                  {EMPLOYMENT_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-200 dark:border-[#1E2E4D]">
              <TextInput
                label="Monthly Basic Salary (GH₵)"
                type="number"
                min="0"
                step="0.01"
                placeholder="0.00"
                value={basicSalaryText}
                onChange={(e) => setBasicSalaryText(e.target.value)}
                required
              />
              <TextInput
                label="Position Allowance (GH₵)"
                type="number"
                min="0"
                step="0.01"
                placeholder="0.00"
                value={positionAllowanceText}
                onChange={(e) => setPositionAllowanceText(e.target.value)}
              />
            </div>

            {renderComponentEditor(
              'Other Allowances',
              'Transport, housing, meal, or shift allowances (fixed GH₵ or % of basic/gross).',
              otherAllowances,
              setOtherAllowances,
              'allowance',
              'Transport Allowance'
            )}

            {renderComponentEditor(
              'Bonuses',
              'Performance, attendance, production, or seasonal bonuses.',
              bonuses,
              setBonuses,
              'bonus',
              'Attendance Bonus'
            )}

            {renderComponentEditor(
              'Other Special Earnings',
              'Acting allowance, call-out, or special recurring earnings.',
              specialEarnings,
              setSpecialEarnings,
              'special_earning',
              'Acting Allowance'
            )}

            {renderComponentEditor(
              'Recurring Deductions',
              'Welfare, union dues, staff loan, or confirmed recurring deductions.',
              deductions,
              setDeductions,
              'deduction',
              'Welfare Contribution'
            )}

            {/* SSNIT & PAYE Information */}
            <div className="pt-4 border-t border-slate-200 dark:border-[#1E2E4D] space-y-4">
              <div>
                <h4 className="text-sm font-semibold text-slate-900 dark:text-white">
                  SSNIT &amp; PAYE Information
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Enter your SSNIT number, TIN, and any declared monthly amounts from your payslip or HR letter. Optional fields can be left blank.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <TextInput
                  label="SSNIT Member Number"
                  placeholder="C000000000000"
                  value={ssnitNumber}
                  onChange={(e) => setSsnitNumber(e.target.value)}
                />
                <TextInput
                  label="Employee SSNIT (GH₵)"
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="Optional"
                  value={ssnitEmployeeText}
                  onChange={(e) => setSsnitEmployeeText(e.target.value)}
                />
                <TextInput
                  label="Employer SSNIT (GH₵)"
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="Optional"
                  value={ssnitEmployerText}
                  onChange={(e) => setSsnitEmployerText(e.target.value)}
                />
                <TextInput
                  label="Tier 3 Voluntary (GH₵)"
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="Optional"
                  value={tier3Text}
                  onChange={(e) => setTier3Text(e.target.value)}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <TextInput
                  label="GRA TIN"
                  placeholder="P0000000000"
                  value={tinNumber}
                  onChange={(e) => setTinNumber(e.target.value)}
                />
                <TextInput
                  label="Declared Monthly PAYE (GH₵)"
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="Optional"
                  value={declaredPayeText}
                  onChange={(e) => setDeclaredPayeText(e.target.value)}
                />
                <TextInput
                  label="Monthly Tax Relief (GH₵)"
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="Optional"
                  value={taxReliefText}
                  onChange={(e) => setTaxReliefText(e.target.value)}
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <Button type="submit" variant="primary" platform={platform} disabled={busy}>
                {busy ? 'Encrypting & Saving...' : 'Save Salary Structure'}
              </Button>
              {salaryHistory.length > 0 && (
                <Button
                  type="button"
                  variant="secondary"
                  platform={platform}
                  onClick={() => setFormOpen(false)}
                >
                  Cancel
                </Button>
              )}
            </div>
          </form>
        </SurfaceCard>
      )}

      {/* Historical Salary Timeline (Read-Only Immutable Audit Trail) */}
      {chronological.length > 0 && (
        <div id="salary-history-section">
        <SurfaceCard platform={platform} className="p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <History className="w-5 h-5 text-blue-700 dark:text-blue-400" />
              <h3 className="font-display font-semibold text-lg text-slate-900 dark:text-white">
                Historical Salary Records ({chronological.length})
              </h3>
            </div>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Immutable audit trail
            </span>
          </div>

          <div className="divide-y divide-slate-200 dark:divide-[#1E2E4D]">
            {[...chronological].reverse().map((record: SalaryStructureRecord) => {
              const summary = summarizeSalaryStructure(record);
              const isActive = active?.id === record.id;
              const isExpanded = expandedHistoryId === record.id;

              return (
                <div key={record.id} className="py-4 space-y-3">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2 text-sm">
                        <span className="font-semibold text-slate-900 dark:text-white">
                          {formatChangeType(record.changeType)}
                        </span>
                        <span aria-hidden="true" className="text-slate-400">·</span>
                        <span className="font-mono text-xs text-slate-600 dark:text-slate-300">
                          Effective {record.effectiveDate}
                        </span>
                        {isActive && (
                          <>
                            <span aria-hidden="true" className="text-slate-400">·</span>
                            <span className="text-xs font-semibold text-green-700 dark:text-green-400">
                              Currently active
                            </span>
                          </>
                        )}
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        {record.jobTitle || 'Role unspecified'}
                        {record.department ? ` · ${record.department}` : ''}
                        <span aria-hidden="true" className="mx-1.5">·</span>
                        <span>{record.reason}</span>
                      </p>
                    </div>

                    <div className="flex items-center gap-4">
                      <div className="text-left sm:text-right">
                        <p className="text-xs text-slate-500 dark:text-slate-400">Basic / Gross</p>
                        <p className="text-sm font-mono font-semibold tabular-nums text-slate-900 dark:text-white">
                          {formatGHS(summary.basicSalary)} / {formatGHS(summary.declaredGrossEarnings)}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedHistoryId(isExpanded ? null : record.id)
                        }
                        aria-label={isExpanded ? 'Collapse details' : 'Expand details'}
                        className="min-h-[36px] min-w-[36px] rounded-lg border border-slate-200 dark:border-[#24365C] flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#172542] cursor-pointer"
                      >
                        {isExpanded ? (
                          <ChevronUp className="w-4 h-4" />
                        ) : (
                          <ChevronDown className="w-4 h-4" />
                        )}
                      </button>
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="pt-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs bg-slate-50 dark:bg-[#0B1324] p-4 rounded-lg border border-slate-200 dark:border-[#1E2E4D]">
                      <div>
                        <p className="font-semibold text-slate-700 dark:text-slate-200 mb-1">
                          Allowances ({record.otherAllowances.length + (record.positionAllowance > 0 ? 1 : 0)})
                        </p>
                        {record.positionAllowance > 0 && (
                          <p className="text-slate-600 dark:text-slate-400 tabular-nums">
                            Position: {formatGHS(record.positionAllowance)}
                          </p>
                        )}
                        {record.otherAllowances.map((a) => (
                          <p key={a.id} className="text-slate-600 dark:text-slate-400 tabular-nums">
                            {a.name}:{' '}
                            {formatGHS(
                              resolveComponentAmount(
                                a,
                                record.basicSalary,
                                record.basicSalary + record.positionAllowance
                              )
                            )}
                          </p>
                        ))}
                      </div>

                      <div>
                        <p className="font-semibold text-slate-700 dark:text-slate-200 mb-1">
                          Bonuses &amp; Special ({record.bonuses.length + record.specialEarnings.length})
                        </p>
                        {[...record.bonuses, ...record.specialEarnings].length === 0 ? (
                          <p className="text-slate-500">None recorded</p>
                        ) : (
                          [...record.bonuses, ...record.specialEarnings].map((b) => (
                            <p key={b.id} className="text-slate-600 dark:text-slate-400 tabular-nums">
                              {b.name}: {formatGHS(resolveComponentAmount(b, record.basicSalary, summary.declaredGrossEarnings))}
                            </p>
                          ))
                        )}
                      </div>

                      <div>
                        <p className="font-semibold text-slate-700 dark:text-slate-200 mb-1">
                          Deductions ({record.deductions.length})
                        </p>
                        {record.deductions.length === 0 ? (
                          <p className="text-slate-500">None recorded</p>
                        ) : (
                          record.deductions.map((d) => (
                            <p key={d.id} className="text-slate-600 dark:text-slate-400 tabular-nums">
                              {d.name}: {formatGHS(resolveComponentAmount(d, record.basicSalary, summary.declaredGrossEarnings))}
                            </p>
                          ))
                        )}
                      </div>

                      <div>
                        <p className="font-semibold text-slate-700 dark:text-slate-200 mb-1">
                          SSNIT &amp; PAYE
                        </p>
                        <p className="text-slate-600 dark:text-slate-400 tabular-nums">
                          SSNIT No: {record.ssnitInfo.ssnitNumber || '—'}
                        </p>
                        <p className="text-slate-600 dark:text-slate-400 tabular-nums">
                          SSNIT Employee:{' '}
                          {record.ssnitInfo.employeeContributionAmount !== null
                            ? formatGHS(record.ssnitInfo.employeeContributionAmount)
                            : 'Not declared'}
                        </p>
                        <p className="text-slate-600 dark:text-slate-400 tabular-nums">
                          Declared PAYE:{' '}
                          {record.payeInfo.declaredMonthlyPaye !== null
                            ? formatGHS(record.payeInfo.declaredMonthlyPaye)
                            : 'Not declared'}
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </SurfaceCard>
        </div>
      )}
    </div>
  );
};
