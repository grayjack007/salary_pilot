import React, { useState } from 'react';
import { Building2, CheckCircle2, Plus, Trash2 } from 'lucide-react';
import { normalizeEmployerConfig } from '../../core/payroll/employerConfig';
import { payrollVaultService } from '../../core/payroll/payrollVaultService';
import {
  checkDepartmentPolicyQuota,
  evaluateEntitlements,
} from '../../core/licensing/entitlementService';
import type {
  DepartmentSchedulePolicy,
  PlatformPersonality,
  StatutoryRulePreferences,
  UnlockedSession,
} from '../../core/types/domain';
import { Button, SurfaceCard, TextInput } from '../../components/ui/Primitives';

interface EmployerConfigPanelProps {
  session: UnlockedSession;
  platform: PlatformPersonality;
  onSessionUpdated: (next: UnlockedSession) => void;
}

export const EmployerConfigPanel: React.FC<EmployerConfigPanelProps> = ({
  session,
  platform,
  onSessionUpdated,
}) => {
  const initial = normalizeEmployerConfig(session.vault.employerConfig);

  const [employerName, setEmployerName] = useState(initial.employerName);
  const [startDay, setStartDay] = useState(String(initial.payrollPeriodStartDay));
  const [endDay, setEndDay] = useState(String(initial.payrollPeriodEndDay));
  const [dailyHours, setDailyHours] = useState(String(initial.standardDailyHours));
  const [defaultWorkingDays, setDefaultWorkingDays] = useState(
    String(initial.defaultStandardWorkingDays)
  );

  const [multWeekday, setMultWeekday] = useState(String(initial.overtimeMultipliers.weekday));
  const [multSat, setMultSat] = useState(String(initial.overtimeMultipliers.saturday));
  const [multSun, setMultSun] = useState(String(initial.overtimeMultipliers.sunday));
  const [multHoliday, setMultHoliday] = useState(
    String(initial.overtimeMultipliers.public_holiday)
  );

  const [departments, setDepartments] = useState<DepartmentSchedulePolicy[]>(
    initial.departments
  );

  const [leaveEntitlement, setLeaveEntitlement] = useState(
    String(initial.leavePolicy.annualLeaveEntitlementDays)
  );
  const [leaveCarriedOver, setLeaveCarriedOver] = useState(
    String(initial.leavePolicy.annualLeaveCarriedOverDays)
  );
  const [hourlyHalfTreatment, setHourlyHalfTreatment] = useState<
    'paid_from_balance' | 'unpaid_deduction'
  >(initial.leavePolicy.approvedHourlyAndHalfDayTreatment);
  const [casualPaid, setCasualPaid] = useState(initial.leavePolicy.casualLeavePaid);

  const [attendanceBonusEnabled, setAttendanceBonusEnabled] = useState(
    initial.attendancePolicy.attendanceBonusEnabled
  );
  const [attendanceBonusAmount, setAttendanceBonusAmount] = useState(
    initial.attendancePolicy.attendanceBonusAmount !== null
      ? String(initial.attendancePolicy.attendanceBonusAmount)
      : ''
  );
  const [disqualifyOnAbsence, setDisqualifyOnAbsence] = useState(
    initial.attendancePolicy.attendanceBonusDisqualifyOnUnauthorizedAbsence
  );
  const [deductUnapprovedMissed, setDeductUnapprovedMissed] = useState(
    initial.attendancePolicy.deductUnapprovedMissedHours
  );

  const [includeEstimatedInNet, setIncludeEstimatedInNet] = useState(
    initial.deductionPolicy.includeEstimatedInPrimaryNet
  );
  const [includeHypotheticalInNet, setIncludeHypotheticalInNet] = useState(
    initial.deductionPolicy.includeHypotheticalInPrimaryNet
  );

  const [useOfficialStatutory, setUseOfficialStatutory] = useState(
    initial.statutoryConfig.useOfficialGhanaStatutoryEngine
  );
  const [ruleVersionId, setRuleVersionId] = useState<
    StatutoryRulePreferences['activeRuleVersionId']
  >(initial.statutoryConfig.activeRuleVersionId);
  const [enablePaye, setEnablePaye] = useState(
    initial.statutoryConfig.enablePayeTaxCalculation
  );
  const [taxOvertimeAndBonus, setTaxOvertimeAndBonus] = useState(
    initial.statutoryConfig.includeOvertimeAndBonusInTaxablePay
  );
  const [applySsnitCeiling, setApplySsnitCeiling] = useState(
    initial.statutoryConfig.applySsnitInsurableCeiling !== false
  );
  const [useConcessionalBonus, setUseConcessionalBonus] = useState(
    Boolean(initial.statutoryConfig.useConcessionalBonusTaxRule)
  );
  const [juniorStaffOtRule, setJuniorStaffOtRule] = useState(
    Boolean(initial.statutoryConfig.isQualifyingJuniorStaffOvertime)
  );

  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  const addDepartment = () => {
    setDepartments((prev) => [
      ...prev,
      {
        id: `dept-${Date.now()}`,
        departmentName: '',
        employeeCategory: 'Permanent Staff',
        shiftStartTime: '08:00',
        shiftEndTime: '17:00',
        scheduledHoursPerDay: 8,
        standardWorkingDaysPerMonth: 22,
        scheduledExtraHoursAsOvertimeConfirmed: false,
      },
    ]);
  };

  const updateDept = (id: string, patch: Partial<DepartmentSchedulePolicy>) => {
    setDepartments((prev) =>
      prev.map((d) => (d.id === id ? { ...d, ...patch } : d))
    );
  };

  const removeDept = (id: string) => {
    setDepartments((prev) => prev.filter((d) => d.id !== id));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setBusy(true);
    try {
      const parsedBonusAmt = attendanceBonusAmount.trim()
        ? Number.parseFloat(attendanceBonusAmount)
        : null;
      if (parsedBonusAmt !== null && (!Number.isFinite(parsedBonusAmt) || parsedBonusAmt < 0)) {
        throw new Error('Attendance bonus amount must be a valid non-negative number.');
      }

      const cleanedDepts = departments.filter((d) => d.departmentName.trim() !== '');
      const entitlements = evaluateEntitlements(session.license);
      const deptQuota = checkDepartmentPolicyQuota(entitlements, cleanedDepts.length);
      if (!deptQuota.allowed) {
        throw new Error(deptQuota.reason ?? 'Department policy limit reached on your plan.');
      }

      const nextSession = await payrollVaultService.saveEmployerConfig(session, {
        employerName,
        payrollPeriodStartDay: Number.parseInt(startDay, 10) || 25,
        payrollPeriodEndDay: Number.parseInt(endDay, 10) || 24,
        standardDailyHours: Number.parseFloat(dailyHours) || 8,
        defaultStandardWorkingDays: Number.parseInt(defaultWorkingDays, 10) || 22,
        departments: cleanedDepts,
        overtimeMultipliers: {
          weekday: Number.parseFloat(multWeekday) || 1.0,
          saturday: Number.parseFloat(multSat) || 1.5,
          sunday: Number.parseFloat(multSun) || 2.0,
          public_holiday: Number.parseFloat(multHoliday) || 2.0,
        },
        leavePolicy: {
          annualLeaveEntitlementDays: Number.parseFloat(leaveEntitlement) || 15,
          annualLeaveCarriedOverDays: Number.parseFloat(leaveCarriedOver) || 0,
          annualLeavePaid: true,
          sickLeavePaid: true,
          casualLeavePaid: casualPaid,
          unauthorizedAbsencePaid: false,
          approvedHourlyAndHalfDayTreatment: hourlyHalfTreatment,
        },
        attendancePolicy: {
          lateArrivalGraceMinutes: initial.attendancePolicy.lateArrivalGraceMinutes,
          deductUnapprovedMissedHours: deductUnapprovedMissed,
          attendanceBonusEnabled,
          attendanceBonusAmount: parsedBonusAmt,
          attendanceBonusDisqualifyOnUnauthorizedAbsence: disqualifyOnAbsence,
        },
        bonusPolicy: initial.bonusPolicy,
        deductionPolicy: {
          warningLettersCreateAutomaticDeduction: false,
          includeEstimatedInPrimaryNet: includeEstimatedInNet,
          includeHypotheticalInPrimaryNet: includeHypotheticalInNet,
        },
        statutoryConfig: {
          useOfficialGhanaStatutoryEngine: useOfficialStatutory,
          activeRuleVersionId: ruleVersionId,
          customEmployeeSsnitRatePercent: null,
          customEmployerSsnitRatePercent: null,
          enablePayeTaxCalculation: enablePaye,
          includeOvertimeAndBonusInTaxablePay: taxOvertimeAndBonus,
          applySsnitInsurableCeiling: applySsnitCeiling,
          useConcessionalBonusTaxRule: useConcessionalBonus,
          isQualifyingJuniorStaffOvertime: juniorStaffOtRule,
        },
      });

      onSessionUpdated(nextSession);
      setFeedback({
        type: 'success',
        text: 'Employer policies and statutory calculation settings saved to encrypted vault.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save employer configuration.',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={handleSave} className="space-y-6">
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

      {/* General & Payroll Cycle */}
      <SurfaceCard platform={platform} className="p-6 space-y-5">
        <div className="flex items-center gap-2.5">
          <Building2 className="w-5 h-5 text-blue-700 dark:text-blue-400" />
          <h3 className="font-display font-semibold text-lg text-slate-900 dark:text-white">
            Employer &amp; Payroll Cycle Settings
          </h3>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          <div className="lg:col-span-2">
            <TextInput
              label="Employer Name"
              value={employerName}
              onChange={(e) => setEmployerName(e.target.value)}
            />
          </div>
          <TextInput
            label="Cycle Start Day"
            type="number"
            min="1"
            max="31"
            hint="Initial: 25th prev month"
            value={startDay}
            onChange={(e) => setStartDay(e.target.value)}
          />
          <TextInput
            label="Cycle End Day"
            type="number"
            min="1"
            max="31"
            hint="Initial: 24th current month"
            value={endDay}
            onChange={(e) => setEndDay(e.target.value)}
          />
          <TextInput
            label="Standard Daily Hours"
            type="number"
            min="1"
            max="24"
            step="0.5"
            hint="Basis: 8h/day"
            value={dailyHours}
            onChange={(e) => setDailyHours(e.target.value)}
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4 pt-2 border-t border-slate-200 dark:border-[#1E2E4D]">
          <TextInput
            label="Fallback Working Days"
            type="number"
            min="1"
            max="31"
            value={defaultWorkingDays}
            onChange={(e) => setDefaultWorkingDays(e.target.value)}
          />
          <TextInput
            label="Mon–Fri Overtime (×)"
            type="number"
            min="0"
            step="0.1"
            value={multWeekday}
            onChange={(e) => setMultWeekday(e.target.value)}
          />
          <TextInput
            label="Saturday Overtime (×)"
            type="number"
            min="0"
            step="0.1"
            value={multSat}
            onChange={(e) => setMultSat(e.target.value)}
          />
          <TextInput
            label="Sunday Overtime (×)"
            type="number"
            min="0"
            step="0.1"
            value={multSun}
            onChange={(e) => setMultSun(e.target.value)}
          />
          <TextInput
            label="Public Holiday (×)"
            type="number"
            min="0"
            step="0.1"
            value={multHoliday}
            onChange={(e) => setMultHoliday(e.target.value)}
          />
        </div>
      </SurfaceCard>

      {/* Departmental Schedules */}
      <SurfaceCard platform={platform} className="p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-display font-semibold text-base text-slate-900 dark:text-white">
              Department &amp; Employee Category Schedules
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Scheduled 7:00 AM–7:00 PM shifts do not auto-trigger paid overtime unless explicitly confirmed below.
            </p>
          </div>
          <Button type="button" variant="secondary" size="sm" platform={platform} onClick={addDepartment}>
            <Plus className="w-3.5 h-3.5" />
            <span>Add Schedule</span>
          </Button>
        </div>

        <div className="space-y-3">
          {departments.map((dept) => (
            <div
              key={dept.id}
              className="p-4 rounded-xl bg-slate-50 dark:bg-[#0B1324] border border-slate-200 dark:border-[#1E2E4D] space-y-3"
            >
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
                <div className="sm:col-span-3">
                  <TextInput
                    label="Department"
                    value={dept.departmentName}
                    onChange={(e) => updateDept(dept.id, { departmentName: e.target.value })}
                  />
                </div>
                <div className="sm:col-span-3">
                  <TextInput
                    label="Employee Category"
                    value={dept.employeeCategory}
                    onChange={(e) => updateDept(dept.id, { employeeCategory: e.target.value })}
                  />
                </div>
                <div className="sm:col-span-2">
                  <TextInput
                    label="Shift Start"
                    type="time"
                    value={dept.shiftStartTime}
                    onChange={(e) => updateDept(dept.id, { shiftStartTime: e.target.value })}
                  />
                </div>
                <div className="sm:col-span-2">
                  <TextInput
                    label="Shift End"
                    type="time"
                    value={dept.shiftEndTime}
                    onChange={(e) => updateDept(dept.id, { shiftEndTime: e.target.value })}
                  />
                </div>
                <div className="sm:col-span-1">
                  <TextInput
                    label="Hrs/Day"
                    type="number"
                    min="1"
                    max="24"
                    value={dept.scheduledHoursPerDay}
                    onChange={(e) =>
                      updateDept(dept.id, {
                        scheduledHoursPerDay: Number.parseFloat(e.target.value) || 8,
                      })
                    }
                  />
                </div>
                <div className="sm:col-span-1 flex justify-end">
                  <button
                    type="button"
                    onClick={() => removeDept(dept.id)}
                    aria-label={`Remove ${dept.departmentName}`}
                    className="min-h-[42px] min-w-[42px] rounded-lg border border-slate-200 dark:border-[#24365C] flex items-center justify-center text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <label className="flex items-center gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={dept.scheduledExtraHoursAsOvertimeConfirmed}
                  onChange={(e) =>
                    updateDept(dept.id, {
                      scheduledExtraHoursAsOvertimeConfirmed: e.target.checked,
                    })
                  }
                  className="h-4 w-4 rounded border-slate-400 text-blue-700"
                />
                <span>
                  Employer confirmed that scheduled hours beyond 8h/day count as paid overtime
                </span>
              </label>
            </div>
          ))}
        </div>
      </SurfaceCard>

      {/* Leave, Attendance Bonus, Deductions & Statutory Rules */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <SurfaceCard platform={platform} className="p-6 space-y-4">
          <h3 className="font-display font-semibold text-base text-slate-900 dark:text-white">
            Leave &amp; Attendance Policies
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <TextInput
              label="Annual Leave Entitlement (Days)"
              type="number"
              min="0"
              step="0.5"
              value={leaveEntitlement}
              onChange={(e) => setLeaveEntitlement(e.target.value)}
            />
            <TextInput
              label="Carried Over Balance (Days)"
              type="number"
              min="0"
              step="0.5"
              value={leaveCarriedOver}
              onChange={(e) => setLeaveCarriedOver(e.target.value)}
            />
          </div>

          <div className="space-y-1.5">
            <label className="block text-sm font-medium text-slate-800 dark:text-slate-200">
              Approved Hourly &amp; Half-Day Annual Leave Payroll Treatment
            </label>
            <select
              value={hourlyHalfTreatment}
              onChange={(e) =>
                setHourlyHalfTreatment(
                  e.target.value as 'paid_from_balance' | 'unpaid_deduction'
                )
              }
              className="w-full min-h-[44px] rounded-lg border border-slate-300 dark:border-[#24365C] bg-white dark:bg-[#0B1324] px-3 text-sm"
            >
              <option value="paid_from_balance">
                Paid — deduct proportionally from annual leave balance
              </option>
              <option value="unpaid_deduction">
                Unpaid — deduct missed hours from monthly salary
              </option>
            </select>
          </div>

          <div className="space-y-2.5 pt-2">
            <label className="flex items-center gap-2.5 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={casualPaid}
                onChange={(e) => setCasualPaid(e.target.checked)}
                className="h-4 w-4 rounded border-slate-400 text-blue-700"
              />
              <span>Treat casual leave as paid (unchecked = unpaid)</span>
            </label>

            <label className="flex items-center gap-2.5 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={deductUnapprovedMissed}
                onChange={(e) => setDeductUnapprovedMissed(e.target.checked)}
                className="h-4 w-4 rounded border-slate-400 text-blue-700"
              />
              <span>Deduct unapproved missed working hours</span>
            </label>

            <label className="flex items-center gap-2.5 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={attendanceBonusEnabled}
                onChange={(e) => setAttendanceBonusEnabled(e.target.checked)}
                className="h-4 w-4 rounded border-slate-400 text-blue-700"
              />
              <span>Enable policy-based Attendance Bonus</span>
            </label>

            {attendanceBonusEnabled && (
              <div className="pl-6 space-y-2">
                <TextInput
                  label="Configured Attendance Bonus Amount (GH₵)"
                  type="number"
                  min="0"
                  step="0.01"
                  placeholder="Enter employer-confirmed amount"
                  value={attendanceBonusAmount}
                  onChange={(e) => setAttendanceBonusAmount(e.target.value)}
                />
                <label className="flex items-center gap-2.5 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={disqualifyOnAbsence}
                    onChange={(e) => setDisqualifyOnAbsence(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-400 text-blue-700"
                  />
                  <span>Disqualify attendance bonus on unauthorized absence</span>
                </label>
              </div>
            )}
          </div>
        </SurfaceCard>

        <SurfaceCard platform={platform} className="p-6 space-y-4">
          <h3 className="font-display font-semibold text-base text-slate-900 dark:text-white">
            Statutory Rules &amp; Deduction Policies
          </h3>

          <div className="space-y-2.5">
            <label className="flex items-center gap-2.5 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={useOfficialStatutory}
                onChange={(e) => setUseOfficialStatutory(e.target.checked)}
                className="h-4 w-4 rounded border-slate-400 text-blue-700"
              />
              <span>Enable official Ghana SSNIT (5.5%) &amp; GRA PAYE engine</span>
            </label>

            {useOfficialStatutory && (
              <div className="pl-6 space-y-3">
                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                    GRA PAYE Tax Table Version
                  </label>
                  <select
                    value={ruleVersionId}
                    onChange={(e) =>
                      setRuleVersionId(
                        e.target.value as StatutoryRulePreferences['activeRuleVersionId']
                      )
                    }
                    className="w-full min-h-[42px] rounded-lg border border-slate-300 dark:border-[#24365C] bg-white dark:bg-[#0B1324] px-3 text-sm"
                  >
                    <option value="auto_by_date">
                      Auto-select by payroll end date (Act 1111 / Act 1178)
                    </option>
                    <option value="gh-2026-act1178">
                      Sep 2026–Present (Act 1178 — GH₵588 tax-free)
                    </option>
                    <option value="gh-2024-act1111">
                      2024–Aug 2026 (Act 1111 — GH₵490 tax-free)
                    </option>
                  </select>
                </div>

                <label className="flex items-center gap-2.5 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={enablePaye}
                    onChange={(e) => setEnablePaye(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-400 text-blue-700"
                  />
                  <span>Calculate monthly PAYE tax</span>
                </label>

                <label className="flex items-center gap-2.5 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={taxOvertimeAndBonus}
                    onChange={(e) => setTaxOvertimeAndBonus(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-400 text-blue-700"
                  />
                  <span>Include overtime &amp; bonuses in taxable pay</span>
                </label>

                <label className="flex items-center gap-2.5 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={applySsnitCeiling}
                    onChange={(e) => setApplySsnitCeiling(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-400 text-blue-700"
                  />
                  <span>Enforce SSNIT maximum insurable earnings ceiling (GH₵61k 2025 / GH₵69k 2026)</span>
                </label>

                <label className="flex items-center gap-2.5 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={useConcessionalBonus}
                    onChange={(e) => setUseConcessionalBonus(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-400 text-blue-700"
                  />
                  <span>Apply GRA 5% concessional tax on bonuses up to 15% annual basic</span>
                </label>

                <label className="flex items-center gap-2.5 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={juniorStaffOtRule}
                    onChange={(e) => setJuniorStaffOtRule(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-400 text-blue-700"
                  />
                  <span>Employer classifies employee as qualifying junior staff (5%/10% overtime rule, ≤GH₵18k/yr)</span>
                </label>
              </div>
            )}
          </div>

          <div className="pt-3 border-t border-slate-200 dark:border-[#1E2E4D] space-y-2.5">
            <p className="text-xs font-medium text-slate-600 dark:text-slate-400">
              Deduction Certainty &amp; Warning Letter Policy
            </p>
            <label className="flex items-center gap-2.5 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={includeEstimatedInNet}
                onChange={(e) => setIncludeEstimatedInNet(e.target.checked)}
                className="h-4 w-4 rounded border-slate-400 text-blue-700"
              />
              <span>Include estimated deductions in primary net salary</span>
            </label>
            <label className="flex items-center gap-2.5 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={includeHypotheticalInNet}
                onChange={(e) => setIncludeHypotheticalInNet(e.target.checked)}
                className="h-4 w-4 rounded border-slate-400 text-blue-700"
              />
              <span>Include hypothetical adjustments in primary net salary</span>
            </label>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Warning letters never create automatic financial deductions.
            </p>
          </div>
        </SurfaceCard>
      </div>

      <Button type="submit" variant="primary" platform={platform} disabled={busy}>
        {busy ? 'Encrypting & Saving...' : 'Save Employer Configuration'}
      </Button>
    </form>
  );
};
