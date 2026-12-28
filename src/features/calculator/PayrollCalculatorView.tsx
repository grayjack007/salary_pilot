import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calculator,
  CalendarDays,
  CheckCircle2,
  Clock,
  Plus,
  Settings2,
  Trash2,
} from 'lucide-react';
import { formatGHS } from '../../core/config/appConfig';
import { calculatePayrollForPeriod } from '../../core/payroll/payrollEngine';
import { payrollVaultService } from '../../core/payroll/payrollVaultService';
import type {
  AdjustmentCertainty,
  AttendanceEventType,
  BonusCategory,
  BonusPercentageBase,
  DeductionCategory,
  DeductionPercentageTarget,
  LeaveType,
  OvertimeDayCategory,
  PlatformPersonality,
  UnlockedSession,
} from '../../core/types/domain';
import { Button, SurfaceCard, TextInput } from '../../components/ui/Primitives';
import { EmployerConfigPanel } from './EmployerConfigPanel';
import type { RouteNavigationIntent } from '../navigation/quickActions';

interface PayrollCalculatorViewProps {
  session: UnlockedSession;
  platform: PlatformPersonality;
  onSessionUpdated: (next: UnlockedSession) => void;
  navigationIntent?: RouteNavigationIntent | null;
}

type CalcSubTab = 'breakdown' | 'overtime' | 'attendance' | 'adjustments' | 'employer';

function getCurrentMonthIso(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

export const PayrollCalculatorView: React.FC<PayrollCalculatorViewProps> = ({
  session,
  platform,
  onSessionUpdated,
  navigationIntent,
}) => {
  const [subTab, setSubTab] = useState<CalcSubTab>(
    navigationIntent?.calcSubTab ?? 'breakdown'
  );
  const [payrollMonth, setPayrollMonth] = useState(getCurrentMonthIso());
  const [workingDaysOverrideText, setWorkingDaysOverrideText] = useState('');
  const [showPayeBands, setShowPayeBands] = useState(false);

  // Overtime form
  const [otDate, setOtDate] = useState(new Date().toISOString().slice(0, 10));
  const [otCategory, setOtCategory] = useState<OvertimeDayCategory>('weekday');
  const [otHours, setOtHours] = useState('2');
  const [otConfirmed, setOtConfirmed] = useState(true);
  const [otNotes, setOtNotes] = useState('');

  // Leave / Attendance form
  const [attKind, setAttKind] = useState<'leave' | 'attendance'>(
    navigationIntent?.attendanceKind ?? 'leave'
  );

  useEffect(() => {
    if (!navigationIntent) return;
    if (navigationIntent.calcSubTab) {
      setSubTab(navigationIntent.calcSubTab);
    }
    if (navigationIntent.attendanceKind) {
      setAttKind(navigationIntent.attendanceKind);
    }
  }, [navigationIntent]);
  const [attDate, setAttDate] = useState(new Date().toISOString().slice(0, 10));
  const [leaveType, setLeaveType] = useState<LeaveType>('annual');
  const [attendanceType, setAttendanceType] = useState<AttendanceEventType>('late_arrival');
  const [attHours, setAttHours] = useState('8');
  const [attApproved, setAttApproved] = useState(true);
  const [attNotes, setAttNotes] = useState('');

  // Bonus form
  const [bonusName, setBonusName] = useState('');
  const [bonusCategory, setBonusCategory] = useState<BonusCategory>('performance');
  const [bonusMode, setBonusMode] = useState<'fixed' | 'percentage'>('fixed');
  const [bonusAmount, setBonusAmount] = useState('0');
  const [bonusPct, setBonusPct] = useState('0');
  const [bonusBase, setBonusBase] = useState<BonusPercentageBase>('basic');
  const [bonusCustomBase, setBonusCustomBase] = useState('0');
  const [bonusAbsenceReduction, setBonusAbsenceReduction] = useState('0');
  const [bonusAttendanceEligible, setBonusAttendanceEligible] = useState(true);

  // Deduction / Warning form
  const [dedName, setDedName] = useState('');
  const [dedCategory, setDedCategory] = useState<DeductionCategory>('fixed');
  const [dedCertainty, setDedCertainty] = useState<AdjustmentCertainty>('confirmed');
  const [dedMode, setDedMode] = useState<'fixed' | 'percentage'>('fixed');
  const [dedAmount, setDedAmount] = useState('0');
  const [dedPct, setDedPct] = useState('0');
  const [dedTarget, setDedTarget] = useState<DeductionPercentageTarget>('basic');
  const [isWarningLetter, setIsWarningLetter] = useState(false);
  const [applyPenaltyOnWarning, setApplyPenaltyOnWarning] = useState(false);

  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  const workingDaysOverride = useMemo(() => {
    const t = workingDaysOverrideText.trim();
    if (!t) return null;
    const n = Number.parseInt(t, 10);
    return Number.isFinite(n) && n > 0 ? n : null;
  }, [workingDaysOverrideText]);

  const calc = useMemo(
    () =>
      calculatePayrollForPeriod({
        payrollMonth,
        salaryHistory: session.vault.salaryHistory,
        employerConfig: session.vault.employerConfig,
        department: session.vault.profile.department,
        employmentCategory: session.vault.profile.employmentCategory,
        overtimeRecords: session.vault.overtimeRecords,
        attendanceRecords: session.vault.attendanceRecords,
        bonuses: session.vault.bonuses,
        deductions: session.vault.deductions,
        payslips: session.vault.payslips,
        standardWorkingDaysOverride: workingDaysOverride,
      }),
    [payrollMonth, session.vault, workingDaysOverride]
  );

  const runAction = async (fn: () => Promise<UnlockedSession>, successMsg: string) => {
    setFeedback(null);
    setBusy(true);
    try {
      const next = await fn();
      onSessionUpdated(next);
      setFeedback({ type: 'success', text: successMsg });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save entry.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleAddOvertime = async (e: React.FormEvent) => {
    e.preventDefault();
    await runAction(
      () =>
        payrollVaultService.addOvertimeEntry(session, {
          payrollMonth,
          date: otDate,
          category: otCategory,
          hoursWorked: Number.parseFloat(otHours),
          confirmed: otConfirmed,
          notes: otNotes,
        }),
      'Overtime hours recorded.'
    );
    setOtNotes('');
  };

  const handleAddAttendance = async (e: React.FormEvent) => {
    e.preventDefault();
    await runAction(
      () =>
        payrollVaultService.addAttendanceOrLeave(session, {
          payrollMonth,
          date: attDate,
          kind: attKind,
          leaveType: attKind === 'leave' ? leaveType : undefined,
          attendanceType: attKind === 'attendance' ? attendanceType : undefined,
          durationHours: Number.parseFloat(attHours),
          approved: attApproved,
          notes: attNotes,
        }),
      'Attendance / leave record saved.'
    );
    setAttNotes('');
  };

  const handleAddBonus = async (e: React.FormEvent) => {
    e.preventDefault();
    await runAction(
      () =>
        payrollVaultService.addBonusAdjustment(session, {
          payrollMonth,
          name: bonusName,
          category: bonusCategory,
          mode: bonusMode,
          fixedAmount: Number.parseFloat(bonusAmount || '0'),
          percentageRate: Number.parseFloat(bonusPct || '0'),
          percentageBase: bonusBase,
          customBaseAmount: Number.parseFloat(bonusCustomBase || '0'),
          attendanceEligible: bonusAttendanceEligible,
          absenceReductionPercent: Number.parseFloat(bonusAbsenceReduction || '0'),
        }),
      'Bonus adjustment saved.'
    );
    setBonusName('');
  };

  const handleAddDeduction = async (e: React.FormEvent) => {
    e.preventDefault();
    await runAction(
      () =>
        payrollVaultService.addDeductionAdjustment(session, {
          payrollMonth,
          name: dedName,
          category: isWarningLetter ? 'warning_penalty' : dedCategory,
          certainty: dedCertainty,
          mode: dedMode,
          fixedAmount: Number.parseFloat(dedAmount || '0'),
          percentageRate: Number.parseFloat(dedPct || '0'),
          percentageAppliesTo: dedTarget,
          isWarningLetterOnly: isWarningLetter && !applyPenaltyOnWarning,
          financialPenaltyApplied: !isWarningLetter || applyPenaltyOnWarning,
        }),
      isWarningLetter && !applyPenaltyOnWarning
        ? 'Warning letter recorded with zero financial penalty.'
        : 'Deduction adjustment saved.'
    );
    setDedName('');
  };

  const periodOvertime = session.vault.overtimeRecords.filter(
    (o) => o.payrollMonth === payrollMonth
  );
  const periodAttendance = session.vault.attendanceRecords.filter(
    (a) => a.payrollMonth === payrollMonth
  );
  const periodBonuses = session.vault.bonuses.filter((b) => b.payrollMonth === payrollMonth);
  const periodDeductions = session.vault.deductions.filter(
    (d) => d.payrollMonth === payrollMonth
  );

  return (
    <div className="space-y-6">
      {/* Header & Month Selector */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h2 className="font-display font-bold text-2xl text-slate-900 dark:text-white">
            Payroll Calculator &amp; Adjustments
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            {calc.period.label}
            <span aria-hidden="true" className="mx-2">·</span>
            <span>{calc.standardWorkingDays} working days</span>
            <span aria-hidden="true" className="mx-2">·</span>
            <span className="font-mono tabular-nums">
              Hourly {formatGHS(calc.hourlyBasicRate)}
            </span>
          </p>
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <div className="w-44">
            <TextInput
              label="Payroll Month"
              type="month"
              value={payrollMonth}
              onChange={(e) => setPayrollMonth(e.target.value)}
            />
          </div>
          <div className="w-40">
            <TextInput
              label="Working Days Override"
              type="number"
              min="1"
              max="31"
              placeholder={`${calc.period.weekdaysInPeriod} auto`}
              value={workingDaysOverrideText}
              onChange={(e) => setWorkingDaysOverrideText(e.target.value)}
            />
          </div>
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap gap-1.5 p-1 rounded-xl bg-white dark:bg-[#111C33] border border-slate-200 dark:border-[#1E2E4D]">
        {(
          [
            { id: 'breakdown', label: 'Salary Breakdown', icon: Calculator },
            { id: 'overtime', label: `Overtime (${periodOvertime.length})`, icon: Clock },
            { id: 'attendance', label: `Leave & Attendance (${periodAttendance.length})`, icon: CalendarDays },
            { id: 'adjustments', label: `Bonuses & Deductions (${periodBonuses.length + periodDeductions.length})`, icon: Plus },
            { id: 'employer', label: 'Employer Config', icon: Settings2 },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = subTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setSubTab(tab.id);
                setFeedback(null);
              }}
              className={`min-h-[40px] px-3.5 py-2 rounded-lg text-xs sm:text-sm font-medium inline-flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer ${
                active
                  ? 'bg-blue-700 text-white dark:bg-blue-600'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#172542]'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{tab.label}</span>
            </button>
          );
        })}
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

      {/* Warnings for missing info or unconfirmed policies */}
      {calc.warnings.length > 0 && (
        <div className="p-4 rounded-xl bg-yellow-50 dark:bg-yellow-950/30 border border-yellow-300 dark:border-yellow-700/60 space-y-1.5">
          {calc.warnings.map((w, i) => (
            <p key={i} className="text-xs text-yellow-900 dark:text-yellow-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{w}</span>
            </p>
          ))}
        </div>
      )}

      {/* TAB 1: Transparent Calculation Breakdown */}
      {subTab === 'breakdown' && (
        <div className="space-y-6">
          {/* Top Metrics Strip */}
          <SurfaceCard platform={platform} className="p-6">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-5">
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">Earned Basic &amp; Allowances</p>
                <p className="font-display font-bold text-xl tabular-nums text-slate-900 dark:text-white mt-0.5">
                  {formatGHS(calc.earnedBasicSalary + calc.positionAllowance + calc.otherAllowances + calc.specialEarnings)}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">Overtime &amp; Bonuses</p>
                <p className="font-display font-bold text-xl tabular-nums text-blue-700 dark:text-blue-400 mt-0.5">
                  {formatGHS(calc.overtimeEarnings + calc.recurringBonuses + calc.additionalBonusesTotal)}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">Gross / Total Deductions</p>
                <p className="font-display font-bold text-xl tabular-nums text-slate-900 dark:text-white mt-0.5">
                  {formatGHS(calc.grossEarnings)}
                  <span className="block text-xs font-mono font-medium text-red-600 dark:text-red-400">
                    − {formatGHS(calc.totalDeductionsApplied)}
                  </span>
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">Estimated Net Salary</p>
                <p className="font-display font-bold text-2xl tabular-nums text-green-700 dark:text-green-400 mt-0.5">
                  {formatGHS(calc.estimatedNetSalary)}
                </p>
                {calc.hypotheticalDeductionsTotal > 0 && (
                  <p className="text-xs font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                    With hypothetical: {formatGHS(calc.netWithHypotheticalAdjustments)}
                  </p>
                )}
              </div>
            </div>
          </SurfaceCard>

          {/* Statutory PAYE & SSNIT Details + Payslip Comparison */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <SurfaceCard platform={platform} className="lg:col-span-7 p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-display font-semibold text-base text-slate-900 dark:text-white">
                    Step-by-Step Calculation Transparency
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Every line item shows the exact formula and data source.
                  </p>
                </div>
              </div>

              {calc.lineItems.length === 0 ? (
                <p className="text-sm text-slate-500 dark:text-slate-400 py-4">
                  No calculation items yet. Record a salary profile in Stage 2 or add overtime/bonuses for {payrollMonth}.
                </p>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-[#1E2E4D]">
                  {calc.lineItems.map((item) => {
                    const isDeduction =
                      item.section === 'statutory' ||
                      item.section === 'deduction' ||
                      (item.section === 'attendance_leave' && item.amount > 0);
                    return (
                      <div key={item.id} className="py-3 flex items-start justify-between gap-4">
                        <div className="space-y-0.5 min-w-0">
                          <p className="text-sm font-medium text-slate-900 dark:text-white">
                            {item.label}
                          </p>
                          <p className="text-xs font-mono text-slate-500 dark:text-slate-400 break-words">
                            {item.formula}
                          </p>
                          {item.notes && (
                            <p className="text-xs text-slate-500 dark:text-slate-400">{item.notes}</p>
                          )}
                        </div>
                        <span
                          className={`font-mono text-sm font-semibold tabular-nums whitespace-nowrap shrink-0 ${
                            item.certainty === 'informational'
                              ? 'text-slate-500 dark:text-slate-400'
                              : isDeduction
                                ? 'text-red-600 dark:text-red-400'
                                : 'text-slate-900 dark:text-white'
                          }`}
                        >
                          {isDeduction && item.amount > 0 ? '−' : ''}
                          {formatGHS(item.amount)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </SurfaceCard>

            <div className="lg:col-span-5 space-y-6">
              <SurfaceCard platform={platform} className="p-6 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="font-display font-semibold text-base text-slate-900 dark:text-white">
                      Ghana Statutory Deductions
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {calc.statutory.ruleSetLabel}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    platform={platform}
                    onClick={() => setShowPayeBands((v) => !v)}
                  >
                    {showPayeBands ? 'Hide Bands' : 'View PAYE Bands'}
                  </Button>
                </div>

                <div className="space-y-2 text-sm">
                  <div className="flex justify-between">
                    <span className="text-slate-600 dark:text-slate-400">
                      Employee SSNIT ({calc.statutory.employeeSsnitRatePercent}%)
                    </span>
                    <span className="font-mono font-semibold tabular-nums">
                      {formatGHS(calc.statutory.employeeSsnitAmount)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600 dark:text-slate-400">
                      Employer SSNIT ({calc.statutory.employerSsnitRatePercent}%, informational)
                    </span>
                    <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                      {formatGHS(calc.statutory.employerSsnitAmount)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-600 dark:text-slate-400">Chargeable Income</span>
                    <span className="font-mono tabular-nums">
                      {formatGHS(calc.statutory.chargeableIncome)}
                    </span>
                  </div>
                  <div className="flex justify-between pt-2 border-t border-slate-200 dark:border-[#1E2E4D]">
                    <span className="font-semibold text-slate-900 dark:text-white">
                      Calculated PAYE Tax
                    </span>
                    <span className="font-mono font-semibold tabular-nums text-red-600 dark:text-red-400">
                      {formatGHS(calc.statutory.payeAmount)}
                    </span>
                  </div>
                </div>

                {showPayeBands && calc.statutory.payeBands.length > 0 && (
                  <div className="pt-3 border-t border-slate-200 dark:border-[#1E2E4D] space-y-1.5 text-xs">
                    {calc.statutory.payeBands.map((b) => (
                      <div key={b.label} className="flex justify-between font-mono tabular-nums">
                        <span className="text-slate-600 dark:text-slate-400">
                          {b.label} ({b.ratePercent}%)
                        </span>
                        <span>
                          {formatGHS(b.taxableSlice)} → {formatGHS(b.taxAmount)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </SurfaceCard>

              {calc.matchedPayslipComparison && (
                <SurfaceCard platform={platform} className="p-6 space-y-3">
                  <h3 className="font-display font-semibold text-base text-slate-900 dark:text-white">
                    Comparison vs. Uploaded Payslip ({payrollMonth})
                  </h3>
                  <div className="space-y-2 text-xs font-mono tabular-nums">
                    <div className="flex justify-between">
                      <span className="text-slate-600 dark:text-slate-400">Actual vs Calc SSNIT</span>
                      <span>
                        {formatGHS(calc.matchedPayslipComparison.actualSsnit)} vs{' '}
                        {formatGHS(calc.statutory.employeeSsnitAmount)} (Δ{' '}
                        {formatGHS(calc.matchedPayslipComparison.ssnitDifference)})
                      </span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600 dark:text-slate-400">Actual vs Calc PAYE</span>
                      <span>
                        {formatGHS(calc.matchedPayslipComparison.actualPaye)} vs{' '}
                        {formatGHS(calc.statutory.payeAmount)} (Δ{' '}
                        {formatGHS(calc.matchedPayslipComparison.payeDifference)})
                      </span>
                    </div>
                    <div className="flex justify-between font-semibold pt-2 border-t border-slate-200 dark:border-[#1E2E4D]">
                      <span>Actual vs Calc Net</span>
                      <span>
                        {formatGHS(calc.matchedPayslipComparison.actualNet)} vs{' '}
                        {formatGHS(calc.estimatedNetSalary)} (Δ{' '}
                        {formatGHS(calc.matchedPayslipComparison.netDifference)})
                      </span>
                    </div>
                  </div>
                </SurfaceCard>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: Overtime Log */}
      {subTab === 'overtime' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <SurfaceCard platform={platform} className="lg:col-span-5 p-6 space-y-4">
            <h3 className="font-display font-semibold text-base text-slate-900 dark:text-white">
              Record Overtime Hours
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Weekends are never counted automatically. Hourly rate: {formatGHS(calc.hourlyBasicRate)}/hr.
            </p>
            <form onSubmit={handleAddOvertime} className="space-y-4">
              <TextInput
                label="Work Date"
                type="date"
                value={otDate}
                onChange={(e) => setOtDate(e.target.value)}
                required
              />
              <div className="space-y-1.5">
                <label className="block text-sm font-medium text-slate-800 dark:text-slate-200">
                  Day Category &amp; Multiplier
                </label>
                <select
                  value={otCategory}
                  onChange={(e) => setOtCategory(e.target.value as OvertimeDayCategory)}
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 dark:border-[#24365C] bg-white dark:bg-[#0B1324] px-3 text-sm"
                >
                  <option value="weekday">
                    Monday–Friday ({calc.configUsed.overtimeMultipliers.weekday}×)
                  </option>
                  <option value="saturday">
                    Saturday ({calc.configUsed.overtimeMultipliers.saturday}×)
                  </option>
                  <option value="sunday">
                    Sunday ({calc.configUsed.overtimeMultipliers.sunday}×)
                  </option>
                  <option value="public_holiday">
                    Public Holiday ({calc.configUsed.overtimeMultipliers.public_holiday}×)
                  </option>
                </select>
              </div>
              <TextInput
                label="Actual Overtime Hours Worked"
                type="number"
                min="0.25"
                max="24"
                step="0.25"
                value={otHours}
                onChange={(e) => setOtHours(e.target.value)}
                required
              />
              <TextInput
                label="Notes (Optional)"
                placeholder="e.g. Weekend stock dispatch"
                value={otNotes}
                onChange={(e) => setOtNotes(e.target.value)}
              />
              <label className="flex items-center gap-2.5 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={otConfirmed}
                  onChange={(e) => setOtConfirmed(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-400 text-blue-700"
                />
                <span>Confirmed overtime worked</span>
              </label>
              <Button type="submit" variant="primary" fullWidth platform={platform} disabled={busy}>
                Add Overtime Entry
              </Button>
            </form>
          </SurfaceCard>

          <SurfaceCard platform={platform} className="lg:col-span-7 p-6 space-y-4">
            <h3 className="font-display font-semibold text-base text-slate-900 dark:text-white">
              Recorded Overtime ({payrollMonth})
            </h3>
            {periodOvertime.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400 py-6">
                No overtime hours recorded for {payrollMonth}.
              </p>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-[#1E2E4D]">
                {periodOvertime.map((entry) => {
                  const mult = calc.configUsed.overtimeMultipliers[entry.category];
                  const estPay = entry.hoursWorked * calc.hourlyBasicRate * mult;
                  return (
                    <div key={entry.id} className="py-3 flex items-center justify-between gap-3">
                      <div>
                        <p className="text-sm font-medium text-slate-900 dark:text-white">
                          {entry.date} · {entry.category.replace(/_/g, ' ')} ({mult}×)
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                          {entry.hoursWorked}h · {formatGHS(estPay)} ·{' '}
                          {entry.confirmed ? 'Confirmed' : 'Unconfirmed'}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Button
                          type="button"
                          variant="secondary"
                          size="sm"
                          platform={platform}
                          onClick={() =>
                            runAction(
                              () => payrollVaultService.toggleOvertimeConfirmed(session, entry.id),
                              'Overtime confirmation updated.'
                            )
                          }
                        >
                          {entry.confirmed ? 'Unconfirm' : 'Confirm'}
                        </Button>
                        <button
                          type="button"
                          onClick={() =>
                            runAction(
                              () => payrollVaultService.deleteOvertimeEntry(session, entry.id),
                              'Overtime entry removed.'
                            )
                          }
                          aria-label="Delete overtime entry"
                          className="min-h-[36px] min-w-[36px] rounded-md hover:bg-red-50 dark:hover:bg-red-950/30 flex items-center justify-center text-red-600 dark:text-red-400 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </SurfaceCard>
        </div>
      )}

      {/* TAB 3: Attendance & Leave */}
      {subTab === 'attendance' && (
        <div className="space-y-6">
          <SurfaceCard platform={platform} className="p-5 grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Annual Entitlement ({calc.annualLeaveBalance.year})</p>
              <p className="font-display font-bold text-lg tabular-nums">
                {calc.annualLeaveBalance.entitlementDays + calc.annualLeaveBalance.carriedOverDays} days
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Consumed (Year)</p>
              <p className="font-display font-bold text-lg tabular-nums">
                {calc.annualLeaveBalance.consumedDaysInYear} days
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Remaining Balance</p>
              <p className="font-display font-bold text-lg tabular-nums text-green-700 dark:text-green-400">
                {calc.annualLeaveBalance.remainingDays} days
              </p>
            </div>
            <div>
              <p className="text-xs text-slate-500 dark:text-slate-400">Unpaid Leave Deduction</p>
              <p className="font-display font-bold text-lg tabular-nums text-red-600 dark:text-red-400">
                {formatGHS(calc.unpaidLeaveDeduction)}
              </p>
            </div>
          </SurfaceCard>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <SurfaceCard platform={platform} className="lg:col-span-5 p-6 space-y-4">
              <h3 className="font-display font-semibold text-base text-slate-900 dark:text-white">
                Record Leave or Attendance
              </h3>
              <form onSubmit={handleAddAttendance} className="space-y-4">
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    type="button"
                    variant={attKind === 'leave' ? 'primary' : 'secondary'}
                    size="sm"
                    platform={platform}
                    onClick={() => setAttKind('leave')}
                  >
                    Leave Entry
                  </Button>
                  <Button
                    type="button"
                    variant={attKind === 'attendance' ? 'primary' : 'secondary'}
                    size="sm"
                    platform={platform}
                    onClick={() => setAttKind('attendance')}
                  >
                    Attendance Event
                  </Button>
                </div>

                <TextInput
                  label="Date"
                  type="date"
                  value={attDate}
                  onChange={(e) => setAttDate(e.target.value)}
                  required
                />

                {attKind === 'leave' ? (
                  <div className="space-y-1.5">
                    <label className="block text-sm font-medium text-slate-800 dark:text-slate-200">
                      Leave Type
                    </label>
                    <select
                      value={leaveType}
                      onChange={(e) => {
                        const next = e.target.value as LeaveType;
                        setLeaveType(next);
                        if (next === 'half_day_annual') {
                          setAttHours(String(calc.standardDailyHours / 2));
                        } else if (next === 'hourly_annual') {
                          setAttHours('2');
                        } else {
                          setAttHours(String(calc.standardDailyHours));
                        }
                      }}
                      className="w-full min-h-[44px] rounded-lg border border-slate-300 dark:border-[#24365C] bg-white dark:bg-[#0B1324] px-3 text-sm"
                    >
                      <option value="annual">Annual Leave (Full Day)</option>
                      <option value="half_day_annual">Half-Day Annual Leave (0.5 day)</option>
                      <option value="hourly_annual">Hourly Annual Leave</option>
                      <option value="sick">Sick Leave</option>
                      <option value="casual">Casual Leave</option>
                      <option value="unauthorized_absence">Unauthorized Absence</option>
                    </select>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    <label className="block text-sm font-medium text-slate-800 dark:text-slate-200">
                      Attendance Event
                    </label>
                    <select
                      value={attendanceType}
                      onChange={(e) => setAttendanceType(e.target.value as AttendanceEventType)}
                      className="w-full min-h-[44px] rounded-lg border border-slate-300 dark:border-[#24365C] bg-white dark:bg-[#0B1324] px-3 text-sm"
                    >
                      <option value="late_arrival">Late Arrival</option>
                      <option value="early_departure">Early Departure</option>
                      <option value="missed_hours">Missed Working Hours</option>
                    </select>
                  </div>
                )}

                <TextInput
                  label="Hours (8h = 1.0 leave day)"
                  type="number"
                  min="0.5"
                  step="0.5"
                  value={attHours}
                  onChange={(e) => setAttHours(e.target.value)}
                  required
                />

                <label className="flex items-center gap-2.5 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={attApproved}
                    onChange={(e) => setAttApproved(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-400 text-blue-700"
                  />
                  <span>Approved by supervisor/HR</span>
                </label>

                <TextInput
                  label="Notes (Optional)"
                  value={attNotes}
                  onChange={(e) => setAttNotes(e.target.value)}
                />

                <Button type="submit" variant="primary" fullWidth platform={platform} disabled={busy}>
                  Save Entry
                </Button>
              </form>
            </SurfaceCard>

            <SurfaceCard platform={platform} className="lg:col-span-7 p-6 space-y-4">
              <h3 className="font-display font-semibold text-base text-slate-900 dark:text-white">
                Leave &amp; Attendance Log ({payrollMonth})
              </h3>
              {periodAttendance.length === 0 ? (
                <p className="text-sm text-slate-500 dark:text-slate-400 py-6">
                  No leave or attendance events recorded for {payrollMonth}.
                </p>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-[#1E2E4D]">
                  {periodAttendance.map((rec) => (
                    <div key={rec.id} className="py-3 flex items-center justify-between gap-3">
                      <div>
                        <p className="text-sm font-medium text-slate-900 dark:text-white">
                          {rec.date} ·{' '}
                          {(rec.leaveType ?? rec.attendanceType ?? '').replace(/_/g, ' ')}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                          {rec.durationHours}h ({rec.durationDays} day) ·{' '}
                          {rec.paidTreatment.replace(/_/g, ' ')} ·{' '}
                          {rec.approved ? 'Approved' : 'Unapproved'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          runAction(
                            () => payrollVaultService.deleteAttendanceOrLeave(session, rec.id),
                            'Record deleted.'
                          )
                        }
                        aria-label="Delete attendance record"
                        className="min-h-[36px] min-w-[36px] rounded-md hover:bg-red-50 dark:hover:bg-red-950/30 flex items-center justify-center text-red-600 dark:text-red-400 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </SurfaceCard>
          </div>
        </div>
      )}

      {/* TAB 4: Bonuses & Deductions */}
      {subTab === 'adjustments' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Bonuses */}
          <SurfaceCard platform={platform} className="p-6 space-y-5">
            <h3 className="font-display font-semibold text-base text-slate-900 dark:text-white">
              Bonuses &amp; Absence Adjustments
            </h3>
            <form onSubmit={handleAddBonus} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <TextInput
                  label="Bonus Name"
                  placeholder="Performance Bonus"
                  value={bonusName}
                  onChange={(e) => setBonusName(e.target.value)}
                  required
                />
                <div className="space-y-1.5">
                  <label className="block text-sm font-medium text-slate-800 dark:text-slate-200">
                    Category
                  </label>
                  <select
                    value={bonusCategory}
                    onChange={(e) => setBonusCategory(e.target.value as BonusCategory)}
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 dark:border-[#24365C] bg-white dark:bg-[#0B1324] px-3 text-sm"
                  >
                    <option value="performance">Performance Bonus</option>
                    <option value="attendance">Attendance Bonus</option>
                    <option value="production">Production Bonus</option>
                    <option value="christmas">Christmas Bonus</option>
                    <option value="special">Special Bonus</option>
                    <option value="custom">Custom Bonus</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1.5">
                  <label className="block text-sm font-medium text-slate-800 dark:text-slate-200">
                    Calculation Mode
                  </label>
                  <select
                    value={bonusMode}
                    onChange={(e) => setBonusMode(e.target.value as 'fixed' | 'percentage')}
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 dark:border-[#24365C] bg-white dark:bg-[#0B1324] px-3 text-sm"
                  >
                    <option value="fixed">Fixed (GH₵)</option>
                    <option value="percentage">Percentage (%)</option>
                  </select>
                </div>

                {bonusMode === 'fixed' ? (
                  <TextInput
                    label="Amount (GH₵)"
                    type="number"
                    min="0"
                    step="0.01"
                    value={bonusAmount}
                    onChange={(e) => setBonusAmount(e.target.value)}
                  />
                ) : (
                  <>
                    <TextInput
                      label="Rate (%)"
                      type="number"
                      min="0"
                      step="0.1"
                      value={bonusPct}
                      onChange={(e) => setBonusPct(e.target.value)}
                    />
                    <div className="space-y-1.5">
                      <label className="block text-sm font-medium text-slate-800 dark:text-slate-200">
                        Base
                      </label>
                      <select
                        value={bonusBase}
                        onChange={(e) => setBonusBase(e.target.value as BonusPercentageBase)}
                        className="w-full min-h-[44px] rounded-lg border border-slate-300 dark:border-[#24365C] bg-white dark:bg-[#0B1324] px-2 text-sm"
                      >
                        <option value="basic">Basic Salary</option>
                        <option value="gross">Gross Earnings</option>
                        <option value="custom_base">Custom Base</option>
                      </select>
                    </div>
                  </>
                )}
              </div>

              {bonusMode === 'percentage' && bonusBase === 'custom_base' && (
                <TextInput
                  label="Custom Base Amount (GH₵)"
                  type="number"
                  min="0"
                  step="0.01"
                  value={bonusCustomBase}
                  onChange={(e) => setBonusCustomBase(e.target.value)}
                />
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                <TextInput
                  label="Absence Reduction (%)"
                  type="number"
                  min="0"
                  max="100"
                  step="0.5"
                  value={bonusAbsenceReduction}
                  onChange={(e) => setBonusAbsenceReduction(e.target.value)}
                />
                <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-300 pt-5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={bonusAttendanceEligible}
                    onChange={(e) => setBonusAttendanceEligible(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-400 text-blue-700"
                  />
                  <span>Attendance eligibility satisfied</span>
                </label>
              </div>

              <Button type="submit" variant="primary" size="sm" platform={platform} disabled={busy}>
                Add Bonus
              </Button>
            </form>

            {periodBonuses.length > 0 && (
              <div className="divide-y divide-slate-200 dark:divide-[#1E2E4D] pt-2 border-t border-slate-200 dark:border-[#1E2E4D]">
                {periodBonuses.map((b) => (
                  <div key={b.id} className="py-2.5 flex items-center justify-between gap-2 text-sm">
                    <div>
                      <p className="font-medium text-slate-900 dark:text-white">{b.name}</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                        {b.mode === 'fixed' ? formatGHS(b.fixedAmount) : `${b.percentageRate}% of ${b.percentageBase}`}
                        {b.absenceReductionPercent > 0 ? ` · −${b.absenceReductionPercent}% absence adj.` : ''}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        runAction(
                          () => payrollVaultService.deleteBonusAdjustment(session, b.id),
                          'Bonus deleted.'
                        )
                      }
                      className="min-h-[34px] min-w-[34px] rounded-md flex items-center justify-center text-red-600 dark:text-red-400 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </SurfaceCard>

          {/* Deductions & Warning Letters */}
          <SurfaceCard platform={platform} className="p-6 space-y-5">
            <h3 className="font-display font-semibold text-base text-slate-900 dark:text-white">
              Deductions, Penalties &amp; Warning Letters
            </h3>
            <form onSubmit={handleAddDeduction} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <TextInput
                  label="Deduction or Warning Title"
                  placeholder="Salary Advance / Warning Note"
                  value={dedName}
                  onChange={(e) => setDedName(e.target.value)}
                  required
                />
                <div className="space-y-1.5">
                  <label className="block text-sm font-medium text-slate-800 dark:text-slate-200">
                    Certainty Level
                  </label>
                  <select
                    value={dedCertainty}
                    onChange={(e) => setDedCertainty(e.target.value as AdjustmentCertainty)}
                    className="w-full min-h-[44px] rounded-lg border border-slate-300 dark:border-[#24365C] bg-white dark:bg-[#0B1324] px-3 text-sm"
                  >
                    <option value="confirmed">Confirmed Deduction</option>
                    <option value="estimated">Estimated Deduction</option>
                    <option value="hypothetical">Hypothetical Adjustment</option>
                  </select>
                </div>
              </div>

              <label className="flex items-center gap-2.5 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={isWarningLetter}
                  onChange={(e) => setIsWarningLetter(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-400 text-blue-700"
                />
                <span>Record as a warning letter (no automatic financial penalty)</span>
              </label>

              {isWarningLetter && (
                <label className="flex items-center gap-2.5 pl-6 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={applyPenaltyOnWarning}
                    onChange={(e) => setApplyPenaltyOnWarning(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-400 text-blue-700"
                  />
                  <span>HR explicitly attached a financial penalty to this warning</span>
                </label>
              )}

              {(!isWarningLetter || applyPenaltyOnWarning) && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="space-y-1.5">
                    <label className="block text-sm font-medium text-slate-800 dark:text-slate-200">
                      Category
                    </label>
                    <select
                      value={dedCategory}
                      onChange={(e) => setDedCategory(e.target.value as DeductionCategory)}
                      className="w-full min-h-[44px] rounded-lg border border-slate-300 dark:border-[#24365C] bg-white dark:bg-[#0B1324] px-2.5 text-sm"
                    >
                      <option value="salary_advance">Salary Advance</option>
                      <option value="fixed">Fixed Deduction</option>
                      <option value="percentage">Percentage Deduction</option>
                      <option value="unpaid_leave">Unpaid Leave</option>
                      <option value="warning_penalty">Disciplinary Penalty</option>
                      <option value="custom">Custom Deduction</option>
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-sm font-medium text-slate-800 dark:text-slate-200">
                      Mode
                    </label>
                    <select
                      value={dedMode}
                      onChange={(e) => setDedMode(e.target.value as 'fixed' | 'percentage')}
                      className="w-full min-h-[44px] rounded-lg border border-slate-300 dark:border-[#24365C] bg-white dark:bg-[#0B1324] px-2.5 text-sm"
                    >
                      <option value="fixed">Fixed (GH₵)</option>
                      <option value="percentage">Percentage (%)</option>
                    </select>
                  </div>
                  {dedMode === 'fixed' ? (
                    <TextInput
                      label="Amount (GH₵)"
                      type="number"
                      min="0"
                      step="0.01"
                      value={dedAmount}
                      onChange={(e) => setDedAmount(e.target.value)}
                    />
                  ) : (
                    <div className="space-y-1.5">
                      <TextInput
                        label="Rate (%)"
                        type="number"
                        min="0"
                        step="0.1"
                        value={dedPct}
                        onChange={(e) => setDedPct(e.target.value)}
                      />
                      <select
                        value={dedTarget}
                        onChange={(e) => setDedTarget(e.target.value as DeductionPercentageTarget)}
                        className="w-full min-h-[38px] rounded-lg border border-slate-300 dark:border-[#24365C] bg-white dark:bg-[#0B1324] px-2 text-xs"
                      >
                        <option value="basic">Applies to Basic</option>
                        <option value="gross">Applies to Gross</option>
                        <option value="bonus">Applies to Bonus</option>
                      </select>
                    </div>
                  )}
                </div>
              )}

              <Button type="submit" variant="primary" size="sm" platform={platform} disabled={busy}>
                Save Adjustment
              </Button>
            </form>

            {periodDeductions.length > 0 && (
              <div className="divide-y divide-slate-200 dark:divide-[#1E2E4D] pt-2 border-t border-slate-200 dark:border-[#1E2E4D]">
                {periodDeductions.map((d) => (
                  <div key={d.id} className="py-2.5 flex items-center justify-between gap-2 text-sm">
                    <div>
                      <p className="font-medium text-slate-900 dark:text-white">{d.name}</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                        {d.isWarningLetterOnly
                          ? 'Warning letter only (GH₵0.00 penalty)'
                          : `${d.certainty} · ${
                              d.mode === 'fixed'
                                ? formatGHS(d.fixedAmount)
                                : `${d.percentageRate}% of ${d.percentageAppliesTo}`
                            }`}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        runAction(
                          () => payrollVaultService.deleteDeductionAdjustment(session, d.id),
                          'Deduction deleted.'
                        )
                      }
                      className="min-h-[34px] min-w-[34px] rounded-md flex items-center justify-center text-red-600 dark:text-red-400 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </SurfaceCard>
        </div>
      )}

      {/* TAB 5: Employer Configuration */}
      {subTab === 'employer' && (
        <EmployerConfigPanel
          session={session}
          platform={platform}
          onSessionUpdated={onSessionUpdated}
        />
      )}
    </div>
  );
};
