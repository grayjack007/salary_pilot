import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ClipboardPaste,
  Edit3,
  FileSpreadsheet,
  FileText,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { formatGHS } from '../../core/config/appConfig';
import {
  createEmptyPayslipFields,
  extractTextFromPdfBuffer,
  parsePayslipText,
  validatePayslipFileMeta,
} from '../../core/payslip/payslipExtractor';
import {
  buildMonthlyPayslipTrends,
  comparePayslipToStructure,
  payslipService,
} from '../../core/payslip/payslipService';
import {
  checkAiPayslipExtractionEntitlement,
  checkPayslipQuota,
  evaluateEntitlements,
} from '../../core/licensing/entitlementService';
import type {
  PayslipExtractedFields,
  PayslipFileFormat,
  PayslipRecord,
  PlatformPersonality,
  UnlockedSession,
} from '../../core/types/domain';
import { Button, SurfaceCard, TextInput } from '../../components/ui/Primitives';

interface PayslipManagerViewProps {
  session: UnlockedSession;
  platform: PlatformPersonality;
  onSessionUpdated: (next: UnlockedSession) => void;
}

interface PendingPayslipQueueItem {
  queueId: string;
  fileName: string;
  fileFormat: PayslipFileFormat;
  fileSizeBytes: number;
  mimeType: string;
  previewDataUrl: string | null;
  base64Data: string;
  draft: PayslipExtractedFields;
  editingPayslipId?: string;
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

async function createCompactImagePreview(file: File): Promise<string | null> {
  if (!file.type.startsWith('image/')) return null;
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image load failed'));
      el.src = url;
    });
    const maxDim = 900;
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/jpeg', 0.8);
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export const PayslipManagerView: React.FC<PayslipManagerViewProps> = ({
  session,
  platform,
  onSessionUpdated,
}) => {
  const { payslips, salaryHistory } = session.vault;
  const entitlements = evaluateEntitlements(session.license);
  const aiEntitlement = checkAiPayslipExtractionEntitlement(entitlements);
  const payslipQuota = checkPayslipQuota(entitlements, payslips.length);

  const [queue, setQueue] = useState<PendingPayslipQueueItem[]>([]);
  const [reviewForm, setReviewForm] = useState<PayslipExtractedFields | null>(null);
  const [reviewNotes, setReviewNotes] = useState('');
  const [pasteModeOpen, setPasteModeOpen] = useState(false);
  const [pastedText, setPastedText] = useState('');
  const [aiConsentChecked, setAiConsentChecked] = useState(false);

  const [busy, setBusy] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  const activeQueueItem = queue[0] ?? null;

  const loadQueueItemIntoForm = (item: PendingPayslipQueueItem) => {
    setReviewForm({ ...item.draft });
    setReviewNotes('');
  };

  const handleFilesSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;

    setFeedback(null);
    setBusy(true);
    try {
      const prepared: PendingPayslipQueueItem[] = [];
      for (const file of Array.from(fileList)) {
        const format = validatePayslipFileMeta(file.name, file.type, file.size);
        const buffer = await file.arrayBuffer();
        const base64Data = arrayBufferToBase64(buffer);
        const previewDataUrl = await createCompactImagePreview(file);

        let draft = createEmptyPayslipFields('manual');
        if (format === 'pdf') {
          const pdfText = await extractTextFromPdfBuffer(buffer);
          if (pdfText.trim().length > 15) {
            draft = parsePayslipText(pdfText, 'offline-pdf');
          } else {
            draft.confidenceNotes.push(
              'PDF appears scanned or image-based. Enter figures manually or use consented AI extraction.'
            );
          }
        } else {
          draft.confidenceNotes.push(
            'Image payslip uploaded. Inspect the preview and enter figures, or enable consented AI extraction.'
          );
        }

        prepared.push({
          queueId: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          fileName: file.name,
          fileFormat: format,
          fileSizeBytes: file.size,
          mimeType: file.type || (format === 'pdf' ? 'application/pdf' : `image/${format}`),
          previewDataUrl,
          base64Data,
          draft,
        });
      }

      setQueue((prev) => {
        const merged = [...prev, ...prepared];
        if (!reviewForm && merged[0]) {
          loadQueueItemIntoForm(merged[0]);
        }
        return merged;
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to process selected payslip file.',
      });
    } finally {
      setBusy(false);
      e.target.value = '';
    }
  };

  const handleParsePastedText = () => {
    if (!pastedText.trim()) return;
    const draft = parsePayslipText(pastedText, 'offline-text');
    const item: PendingPayslipQueueItem = {
      queueId: `text-${Date.now()}`,
      fileName: `pasted-payslip-${draft.payPeriodMonth}.txt`,
      fileFormat: 'pdf',
      fileSizeBytes: pastedText.length,
      mimeType: 'text/plain',
      previewDataUrl: null,
      base64Data: '',
      draft,
    };
    setQueue([item, ...queue]);
    loadQueueItemIntoForm(item);
    setPasteModeOpen(false);
    setPastedText('');
  };

  const handleStartManualEntry = () => {
    const draft = createEmptyPayslipFields('manual');
    const item: PendingPayslipQueueItem = {
      queueId: `manual-${Date.now()}`,
      fileName: `manual-entry-${draft.payPeriodMonth}`,
      fileFormat: 'pdf',
      fileSizeBytes: 0,
      mimeType: 'application/pdf',
      previewDataUrl: null,
      base64Data: '',
      draft,
    };
    setQueue([item, ...queue]);
    loadQueueItemIntoForm(item);
  };

  const handleEditSavedPayslip = (record: PayslipRecord) => {
    const item: PendingPayslipQueueItem = {
      queueId: `edit-${record.id}`,
      fileName: record.fileName,
      fileFormat: record.fileFormat,
      fileSizeBytes: record.fileSizeBytes,
      mimeType: record.fileFormat === 'pdf' ? 'application/pdf' : `image/${record.fileFormat}`,
      previewDataUrl: record.previewDataUrl,
      base64Data: '',
      draft: { ...record.verifiedData },
      editingPayslipId: record.id,
    };
    setQueue([item]);
    setReviewForm({ ...record.verifiedData });
    setReviewNotes(record.notes);
    setFeedback(null);
  };

  const handleRunConsentedAiExtraction = async () => {
    if (!activeQueueItem || !activeQueueItem.base64Data) return;
    if (!aiEntitlement.allowed) {
      setFeedback({
        type: 'error',
        text: aiEntitlement.reason ?? 'AI extraction requires a Pro or Premium subscription.',
      });
      return;
    }
    if (!aiConsentChecked) {
      setFeedback({
        type: 'error',
        text: 'Check the explicit consent box before sending a payslip for AI extraction.',
      });
      return;
    }

    setFeedback(null);
    setAiBusy(true);
    try {
      const response = await fetch('/api/payslip/extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          base64Data: activeQueueItem.base64Data,
          mimeType: activeQueueItem.mimeType,
          userConsent: true,
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'AI extraction failed.');
      }

      const ext = data.extracted ?? {};
      const nextFields: PayslipExtractedFields = {
        payPeriodMonth:
          typeof ext.payPeriodMonth === 'string' && /^\d{4}-\d{2}$/.test(ext.payPeriodMonth)
            ? ext.payPeriodMonth
            : reviewForm?.payPeriodMonth ?? createEmptyPayslipFields().payPeriodMonth,
        payPeriodLabel: String(ext.payPeriodLabel || ''),
        employerName: String(ext.employerName || ''),
        basicSalary: Number(ext.basicSalary || 0),
        allowancesTotal: Number(ext.allowancesTotal || 0),
        bonusesTotal: Number(ext.bonusesTotal || 0),
        overtimeHours: Number(ext.overtimeHours || 0),
        overtimeEarnings: Number(ext.overtimeEarnings || 0),
        grossSalary: Number(ext.grossSalary || 0),
        ssnitDeduction: Number(ext.ssnitDeduction || 0),
        payeDeduction: Number(ext.payeDeduction || 0),
        otherDeductions: Number(ext.otherDeductions || 0),
        netSalary: Number(ext.netSalary || 0),
        extractionMethod: 'ai-assisted',
        confidenceNotes: Array.isArray(ext.confidenceNotes)
          ? ext.confidenceNotes.map(String)
          : ['Review all extracted figures carefully before saving.'],
      };

      setQueue((prev) =>
        prev.map((q, idx) => (idx === 0 ? { ...q, draft: nextFields } : q))
      );
      setReviewForm(nextFields);
      setFeedback({
        type: 'success',
        text: 'AI extraction completed. Verify and correct every figure below before confirming.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to extract payslip.',
      });
    } finally {
      setAiBusy(false);
    }
  };

  const handleConfirmAndSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeQueueItem || !reviewForm) return;

    setFeedback(null);
    setBusy(true);
    try {
      let updatedSession: UnlockedSession;
      if (activeQueueItem.editingPayslipId) {
        updatedSession = await payslipService.updateVerifiedPayslip(
          session,
          activeQueueItem.editingPayslipId,
          reviewForm,
          reviewNotes
        );
      } else {
        if (!payslipQuota.allowed) {
          throw new Error(
            payslipQuota.reason ?? 'Payslip storage limit reached on your current plan.'
          );
        }
        const res = await payslipService.saveVerifiedPayslip(session, {
          fileName: activeQueueItem.fileName,
          fileFormat: activeQueueItem.fileFormat,
          fileSizeBytes: activeQueueItem.fileSizeBytes,
          previewDataUrl: activeQueueItem.previewDataUrl,
          extractedDraft: activeQueueItem.draft,
          verifiedData: reviewForm,
          notes: reviewNotes,
        });
        updatedSession = res.session;
      }

      onSessionUpdated(updatedSession);
      const remaining = queue.slice(1);
      setQueue(remaining);
      if (remaining[0]) {
        loadQueueItemIntoForm(remaining[0]);
      } else {
        setReviewForm(null);
        setReviewNotes('');
      }
      setAiConsentChecked(false);
      setFeedback({
        type: 'success',
        text: `Verified payslip for ${reviewForm.payPeriodMonth} saved to your encrypted vault.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not save payslip.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDiscardCurrentQueueItem = () => {
    const remaining = queue.slice(1);
    setQueue(remaining);
    if (remaining[0]) {
      loadQueueItemIntoForm(remaining[0]);
    } else {
      setReviewForm(null);
      setReviewNotes('');
    }
  };

  const handleDeleteSavedPayslip = async (id: string) => {
    setFeedback(null);
    try {
      const updated = await payslipService.deletePayslip(session, id);
      onSessionUpdated(updated);
      setFeedback({ type: 'success', text: 'Payslip deleted from encrypted vault.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not delete payslip.',
      });
    }
  };

  const updateNumericField = (field: keyof PayslipExtractedFields, raw: string) => {
    if (!reviewForm) return;
    const val = raw === '' ? 0 : Number.parseFloat(raw);
    setReviewForm({
      ...reviewForm,
      [field]: Number.isFinite(val) ? val : 0,
    });
  };

  const trends = buildMonthlyPayslipTrends(payslips);
  const onboardingCount = payslips.length;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h2 className="font-display font-bold text-2xl text-slate-900 dark:text-white">
            Payslip Upload &amp; Historical Analysis
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Upload 3–6 months of historical payslips or monthly PDF, JPG, JPEG, and PNG slips. Always review extracted figures before saving.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            platform={platform}
            onClick={() => setPasteModeOpen((v) => !v)}
          >
            <ClipboardPaste className="w-4 h-4" />
            <span>Paste Payslip Text</span>
          </Button>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            platform={platform}
            onClick={handleStartManualEntry}
          >
            <Edit3 className="w-4 h-4" />
            <span>Enter Manually</span>
          </Button>
        </div>
      </div>

      {/* Onboarding Progress Notice (3-6 months goal) */}
      <SurfaceCard platform={platform} className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="text-sm font-semibold text-slate-900 dark:text-white">
            Historical Payslip Coverage: {onboardingCount} saved
          </p>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            {onboardingCount < 3
              ? `Upload ${3 - onboardingCount} more historical payslip${3 - onboardingCount === 1 ? '' : 's'} (3–6 months recommended) to strengthen baseline comparisons.`
              : 'Historical baseline established. Upload new monthly payslips to track actual vs. expected take-home pay.'}
          </p>
        </div>

        <label className="inline-flex items-center justify-center gap-2 min-h-[44px] px-5 py-2.5 rounded-lg bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white text-sm font-medium cursor-pointer whitespace-nowrap shrink-0 transition-colors">
          <Upload className="w-4 h-4" />
          <span>{busy ? 'Reading Files...' : 'Upload Payslips (PDF/JPG/PNG)'}</span>
          <input
            type="file"
            multiple
            accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
            onChange={handleFilesSelected}
            className="sr-only"
          />
        </label>
      </SurfaceCard>

      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`p-4 rounded-xl border text-sm flex items-center gap-2.5 ${
            feedback.type === 'error'
              ? 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800 text-red-700 dark:text-red-300'
              : 'bg-green-50 dark:bg-green-950/40 border-green-200 dark:border-green-800 text-green-800 dark:text-green-300'
          }`}
        >
          {feedback.type === 'error' ? (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Optional Offline Paste Text Parser */}
      {pasteModeOpen && (
        <SurfaceCard platform={platform} className="p-6 space-y-4">
          <div className="space-y-1">
            <h3 className="font-display font-semibold text-base text-slate-900 dark:text-white">
              Offline Payslip Text Extraction
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Paste payslip text copied from an HR portal or PDF. Parsed locally in your browser with zero external network requests.
            </p>
          </div>
          <textarea
            rows={6}
            value={pastedText}
            onChange={(e) => setPastedText(e.target.value)}
            placeholder={'November 2026\nBasic Salary: 4200.00\nPosition Allowance: 450.00\nOvertime Hours: 12\nOvertime Earnings: 320.00\nGross Salary: 4970.00\nSSNIT: 231.00\nPAYE: 540.00\nNet Salary: 4199.00'}
            className="w-full rounded-lg border border-slate-300 dark:border-[#24365C] bg-white dark:bg-[#0B1324] p-3 text-sm font-mono text-slate-900 dark:text-slate-100"
          />
          <div className="flex gap-2">
            <Button
              type="button"
              variant="primary"
              size="sm"
              platform={platform}
              onClick={handleParsePastedText}
              disabled={!pastedText.trim()}
            >
              Extract for Review
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              platform={platform}
              onClick={() => setPasteModeOpen(false)}
            >
              Cancel
            </Button>
          </div>
        </SurfaceCard>
      )}

      {/* Mandatory Review, Verification & Manual Correction Workbench */}
      {activeQueueItem && reviewForm && (
        <SurfaceCard platform={platform} className="p-6 space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200 dark:border-[#1E2E4D]">
            <div>
              <p className="text-xs font-semibold text-yellow-700 dark:text-yellow-400">
                Mandatory Verification Required Before Saving
                {queue.length > 1 ? ` · 1 of ${queue.length} queued` : ''}
              </p>
              <h3 className="font-display font-bold text-lg text-slate-900 dark:text-white mt-0.5">
                Review Payslip: {activeQueueItem.fileName}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Extraction mode: {reviewForm.extractionMethod}
              </p>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              platform={platform}
              onClick={handleDiscardCurrentQueueItem}
            >
              Discard
            </Button>
          </div>

          {/* Optional Opt-In AI Document Extraction for Uploaded Files */}
          {activeQueueItem.base64Data && !activeQueueItem.editingPayslipId && (
            <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#0B1324] border border-slate-200 dark:border-[#1E2E4D] space-y-3">
              {!aiEntitlement.allowed ? (
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  {aiEntitlement.reason}
                </p>
              ) : (
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <label className="flex items-start gap-2.5 text-xs text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={aiConsentChecked}
                      onChange={(e) => setAiConsentChecked(e.target.checked)}
                      className="mt-0.5 h-4 w-4 rounded border-slate-400 text-blue-700"
                    />
                    <span>
                      I explicitly consent to sending this payslip document once for AI-assisted extraction. It is not stored on external servers.
                    </span>
                  </label>

                  <Button
                    type="button"
                    variant="accent"
                    size="sm"
                    platform={platform}
                    disabled={!aiConsentChecked || aiBusy}
                    onClick={handleRunConsentedAiExtraction}
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>{aiBusy ? 'Extracting...' : 'Extract with AI'}</span>
                  </Button>
                </div>
              )}
            </div>
          )}

          {reviewForm.confidenceNotes.length > 0 && (
            <div className="p-3.5 rounded-lg bg-yellow-50 dark:bg-yellow-950/30 border border-yellow-300 dark:border-yellow-700/60 text-xs text-yellow-900 dark:text-yellow-200 space-y-1">
              {reviewForm.confidenceNotes.map((note, idx) => (
                <p key={idx}>{note}</p>
              ))}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {activeQueueItem.previewDataUrl && (
              <div className="lg:col-span-5 rounded-xl border border-slate-200 dark:border-[#1E2E4D] overflow-hidden bg-slate-100 dark:bg-[#0B1324]">
                <img
                  src={activeQueueItem.previewDataUrl}
                  alt={`Uploaded payslip ${activeQueueItem.fileName}`}
                  referrerPolicy="no-referrer"
                  className="w-full max-h-[520px] object-contain"
                />
              </div>
            )}

            <form
              onSubmit={handleConfirmAndSave}
              className={`${
                activeQueueItem.previewDataUrl ? 'lg:col-span-7' : 'lg:col-span-12'
              } space-y-4`}
            >
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <TextInput
                  label="Payroll Month"
                  type="month"
                  value={reviewForm.payPeriodMonth}
                  onChange={(e) =>
                    setReviewForm({ ...reviewForm, payPeriodMonth: e.target.value })
                  }
                  required
                />
                <TextInput
                  label="Pay Period Label"
                  placeholder="25 Oct – 24 Nov 2026"
                  value={reviewForm.payPeriodLabel}
                  onChange={(e) =>
                    setReviewForm({ ...reviewForm, payPeriodLabel: e.target.value })
                  }
                />
                <TextInput
                  label="Employer Name"
                  placeholder="Employer Ltd"
                  value={reviewForm.employerName}
                  onChange={(e) =>
                    setReviewForm({ ...reviewForm, employerName: e.target.value })
                  }
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <TextInput
                  label="Basic Salary (GH₵)"
                  type="number"
                  min="0"
                  step="0.01"
                  value={reviewForm.basicSalary}
                  onChange={(e) => updateNumericField('basicSalary', e.target.value)}
                  required
                />
                <TextInput
                  label="Allowances (GH₵)"
                  type="number"
                  min="0"
                  step="0.01"
                  value={reviewForm.allowancesTotal}
                  onChange={(e) => updateNumericField('allowancesTotal', e.target.value)}
                />
                <TextInput
                  label="Bonuses (GH₵)"
                  type="number"
                  min="0"
                  step="0.01"
                  value={reviewForm.bonusesTotal}
                  onChange={(e) => updateNumericField('bonusesTotal', e.target.value)}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <TextInput
                  label="Overtime Hours"
                  type="number"
                  min="0"
                  step="0.25"
                  value={reviewForm.overtimeHours}
                  onChange={(e) => updateNumericField('overtimeHours', e.target.value)}
                />
                <TextInput
                  label="Overtime Earnings (GH₵)"
                  type="number"
                  min="0"
                  step="0.01"
                  value={reviewForm.overtimeEarnings}
                  onChange={(e) => updateNumericField('overtimeEarnings', e.target.value)}
                />
                <TextInput
                  label="Gross Salary (GH₵)"
                  type="number"
                  min="0"
                  step="0.01"
                  value={reviewForm.grossSalary}
                  onChange={(e) => updateNumericField('grossSalary', e.target.value)}
                  required
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-4 gap-4">
                <TextInput
                  label="SSNIT (GH₵)"
                  type="number"
                  min="0"
                  step="0.01"
                  value={reviewForm.ssnitDeduction}
                  onChange={(e) => updateNumericField('ssnitDeduction', e.target.value)}
                />
                <TextInput
                  label="PAYE Tax (GH₵)"
                  type="number"
                  min="0"
                  step="0.01"
                  value={reviewForm.payeDeduction}
                  onChange={(e) => updateNumericField('payeDeduction', e.target.value)}
                />
                <TextInput
                  label="Other Deductions (GH₵)"
                  type="number"
                  min="0"
                  step="0.01"
                  value={reviewForm.otherDeductions}
                  onChange={(e) => updateNumericField('otherDeductions', e.target.value)}
                />
                <TextInput
                  label="Net Salary (GH₵)"
                  type="number"
                  min="0"
                  step="0.01"
                  value={reviewForm.netSalary}
                  onChange={(e) => updateNumericField('netSalary', e.target.value)}
                  required
                />
              </div>

              <TextInput
                label="Verification Notes (Optional)"
                placeholder="e.g. Verified against November bank credit"
                value={reviewNotes}
                onChange={(e) => setReviewNotes(e.target.value)}
              />

              <div className="pt-2 flex flex-wrap gap-3">
                <Button type="submit" variant="primary" platform={platform} disabled={busy}>
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{busy ? 'Encrypting & Saving...' : 'Confirm & Save Verified Payslip'}</span>
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  platform={platform}
                  onClick={handleDiscardCurrentQueueItem}
                >
                  Cancel
                </Button>
              </div>
            </form>
          </div>
        </SurfaceCard>
      )}

      {/* Historical Payslips Table & Baseline Comparison */}
      <SurfaceCard platform={platform} className="p-6 space-y-5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <FileSpreadsheet className="w-5 h-5 text-blue-700 dark:text-blue-400" />
            <h3 className="font-display font-semibold text-lg text-slate-900 dark:text-white">
              Verified Payslip Ledger ({payslips.length})
            </h3>
          </div>
        </div>

        {payslips.length === 0 ? (
          <div className="py-8 text-center space-y-2">
            <FileText className="w-8 h-8 text-slate-400 mx-auto" />
            <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
              No verified payslips saved yet
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              Upload 3–6 months of PDF, JPG, JPEG, or PNG payslips above to review extracted numbers and build your encrypted earnings history.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-[#1E2E4D] text-left text-xs text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 pr-4 font-medium">Month</th>
                  <th className="py-2.5 px-3 font-medium text-right">Basic</th>
                  <th className="py-2.5 px-3 font-medium text-right">Allow. &amp; Bonus</th>
                  <th className="py-2.5 px-3 font-medium text-right">Overtime</th>
                  <th className="py-2.5 px-3 font-medium text-right">Gross</th>
                  <th className="py-2.5 px-3 font-medium text-right">SSNIT / PAYE / Other</th>
                  <th className="py-2.5 px-3 font-medium text-right">Actual Net</th>
                  <th className="py-2.5 px-3 font-medium text-right">Vs. Baseline Net</th>
                  <th className="py-2.5 pl-3 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-[#1E2E4D]">
                {payslips.map((slip) => {
                  const d = slip.verifiedData;
                  const cmp = comparePayslipToStructure(slip, salaryHistory);
                  const totalDed = d.ssnitDeduction + d.payeDeduction + d.otherDeductions;

                  return (
                    <tr
                      key={slip.id}
                      className="hover:bg-slate-50 dark:hover:bg-[#0B1324]/70 transition-colors"
                    >
                      <td className="py-3 pr-4 whitespace-nowrap">
                        <span className="font-mono font-semibold text-slate-900 dark:text-white">
                          {d.payPeriodMonth}
                        </span>
                        <span className="block text-xs text-slate-500 dark:text-slate-400 truncate max-w-[140px]">
                          {slip.fileName}
                        </span>
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatGHS(d.basicSalary)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatGHS(d.allowancesTotal + d.bonusesTotal)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatGHS(d.overtimeEarnings)}
                        {d.overtimeHours > 0 && (
                          <span className="block text-[11px] text-slate-500">
                            {d.overtimeHours} hrs
                          </span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                        {formatGHS(d.grossSalary)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-red-600 dark:text-red-400 whitespace-nowrap">
                        {formatGHS(totalDed)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-semibold tabular-nums text-green-700 dark:text-green-400 whitespace-nowrap">
                        {formatGHS(d.netSalary)}
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                        {cmp.netVariance === null ? (
                          <span className="text-xs text-slate-400">No structure</span>
                        ) : (
                          <span
                            className={
                              cmp.netVariance >= 0
                                ? 'text-green-700 dark:text-green-400'
                                : 'text-red-600 dark:text-red-400'
                            }
                          >
                            {cmp.netVariance >= 0 ? '+' : ''}
                            {formatGHS(cmp.netVariance)}
                          </span>
                        )}
                      </td>
                      <td className="py-3 pl-3 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleEditSavedPayslip(slip)}
                            aria-label={`Edit ${d.payPeriodMonth} payslip`}
                            className="min-h-[34px] min-w-[34px] rounded-md hover:bg-slate-200 dark:hover:bg-[#172542] flex items-center justify-center text-slate-600 dark:text-slate-300 cursor-pointer"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteSavedPayslip(slip.id)}
                            aria-label={`Delete ${d.payPeriodMonth} payslip`}
                            className="min-h-[34px] min-w-[34px] rounded-md hover:bg-red-50 dark:hover:bg-red-950/30 flex items-center justify-center text-red-600 dark:text-red-400 cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </SurfaceCard>

      {/* Month-over-Month Trend Comparison */}
      {trends.length >= 2 && (
        <SurfaceCard platform={platform} className="p-6 space-y-4">
          <h3 className="font-display font-semibold text-base text-slate-900 dark:text-white">
            Month-over-Month Net &amp; Gross Comparison
          </h3>
          <div className="space-y-3">
            {trends.map((point) => {
              const maxGross = Math.max(...trends.map((t) => t.grossSalary), 1);
              const netRatio = Math.min(100, Math.round((point.netSalary / maxGross) * 100));
              return (
                <div key={point.payPeriodMonth} className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                      {point.payPeriodMonth}
                    </span>
                    <div className="flex items-center gap-4 font-mono tabular-nums">
                      <span className="text-slate-500 dark:text-slate-400">
                        Gross {formatGHS(point.grossSalary)}
                      </span>
                      <span className="font-semibold text-slate-900 dark:text-white">
                        Net {formatGHS(point.netSalary)}
                      </span>
                      {point.netChangeFromPrevious !== null && (
                        <span
                          className={
                            point.netChangeFromPrevious >= 0
                              ? 'text-green-700 dark:text-green-400'
                              : 'text-red-600 dark:text-red-400'
                          }
                        >
                          {point.netChangeFromPrevious >= 0 ? '+' : ''}
                          {formatGHS(point.netChangeFromPrevious)} vs prev
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="h-2.5 w-full rounded-full bg-slate-100 dark:bg-[#0B1324] overflow-hidden">
                    <div
                      className="h-full bg-blue-700 dark:bg-blue-500 rounded-full transition-all"
                      style={{ width: `${netRatio}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </SurfaceCard>
      )}
    </div>
  );
};
