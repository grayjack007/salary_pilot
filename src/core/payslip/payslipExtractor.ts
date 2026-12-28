import type {
  PayslipExtractedFields,
  PayslipExtractionMethod,
  PayslipFileFormat,
} from '../types/domain';
import { roundMoney } from '../salary/salaryService';

const ALLOWED_EXTENSIONS: Record<string, PayslipFileFormat> = {
  pdf: 'pdf',
  jpg: 'jpg',
  jpeg: 'jpeg',
  png: 'png',
};

const ALLOWED_MIME_TYPES: Record<string, PayslipFileFormat> = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpeg',
  'image/jpg': 'jpg',
  'image/png': 'png',
};

export const MAX_PAYSLIP_FILE_BYTES = 10 * 1024 * 1024; // 10 MB

export function validatePayslipFileMeta(
  fileName: string,
  mimeType: string,
  sizeBytes: number
): PayslipFileFormat {
  if (sizeBytes <= 0) {
    throw new Error('Selected payslip file is empty.');
  }
  if (sizeBytes > MAX_PAYSLIP_FILE_BYTES) {
    throw new Error('Payslip file exceeds the 10 MB limit.');
  }

  const ext = fileName.split('.').pop()?.toLowerCase() ?? '';
  const byExt = ALLOWED_EXTENSIONS[ext];
  const byMime = ALLOWED_MIME_TYPES[mimeType.toLowerCase()];

  const resolved = byExt || byMime;
  if (!resolved) {
    throw new Error('Unsupported payslip format. Upload a PDF, JPG, JPEG, or PNG file.');
  }
  return resolved;
}

const MONTH_NAMES: Record<string, string> = {
  jan: '01',
  january: '01',
  feb: '02',
  february: '02',
  mar: '03',
  march: '03',
  apr: '04',
  april: '04',
  may: '05',
  jun: '06',
  june: '06',
  jul: '07',
  july: '07',
  aug: '08',
  august: '08',
  sep: '09',
  sept: '09',
  september: '09',
  oct: '10',
  october: '10',
  nov: '11',
  november: '11',
  dec: '12',
  december: '12',
};

function parseMoneyValue(raw: string): number {
  const cleaned = raw.replace(/[, ]+/g, '');
  const num = Number.parseFloat(cleaned);
  return Number.isFinite(num) && num >= 0 ? roundMoney(num) : 0;
}

function extractLabeledAmount(lines: string[], patterns: RegExp[]): number | null {
  for (const line of lines) {
    for (const pattern of patterns) {
      if (pattern.test(line)) {
        const matches = line.match(/(?:GH₵|GHS|₵)?\s*([0-9]{1,3}(?:,[0-9]{3})*(?:\.[0-9]{1,2})?|[0-9]+(?:\.[0-9]{1,2})?)/gi);
        if (matches && matches.length > 0) {
          // Take the rightmost numeric value on the line (column amount)
          const lastMatch = matches[matches.length - 1];
          const numStr = lastMatch.replace(/[^0-9.]/g, '');
          if (numStr) {
            return parseMoneyValue(numStr);
          }
        }
      }
    }
  }
  return null;
}

function detectPayPeriod(text: string): { payPeriodMonth: string; payPeriodLabel: string } {
  const isoMatch = text.match(/\b(20\d{2})[-/](0[1-9]|1[0-2])\b/);
  if (isoMatch) {
    const month = `${isoMatch[1]}-${isoMatch[2]}`;
    return { payPeriodMonth: month, payPeriodLabel: month };
  }

  const monthWordMatch = text.match(
    /\b(January|February|March|April|May|June|July|August|September|October|November|December|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec)\s+(20\d{2})\b/i
  );
  if (monthWordMatch) {
    const mm = MONTH_NAMES[monthWordMatch[1].toLowerCase()];
    if (mm) {
      return {
        payPeriodMonth: `${monthWordMatch[2]}-${mm}`,
        payPeriodLabel: `${monthWordMatch[1]} ${monthWordMatch[2]}`,
      };
    }
  }

  const now = new Date();
  const fallbackMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  return {
    payPeriodMonth: fallbackMonth,
    payPeriodLabel: '',
  };
}

export function createEmptyPayslipFields(
  method: PayslipExtractionMethod = 'manual'
): PayslipExtractedFields {
  const now = new Date();
  const currentMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  return {
    payPeriodMonth: currentMonth,
    payPeriodLabel: '',
    employerName: '',
    basicSalary: 0,
    allowancesTotal: 0,
    bonusesTotal: 0,
    overtimeHours: 0,
    overtimeEarnings: 0,
    grossSalary: 0,
    ssnitDeduction: 0,
    payeDeduction: 0,
    otherDeductions: 0,
    netSalary: 0,
    extractionMethod: method,
    confidenceNotes: [],
  };
}

/**
 * Parses structured text from a payslip (offline PDF stream or pasted payslip text)
 * into reviewable draft fields. Users MUST verify and confirm before saving.
 */
export function parsePayslipText(
  rawText: string,
  method: PayslipExtractionMethod = 'offline-text'
): PayslipExtractedFields {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const confidenceNotes: string[] = [];
  const { payPeriodMonth, payPeriodLabel } = detectPayPeriod(rawText);

  const employerLine = lines.find((l) => /^employer\s*[:\-]/i.test(l));
  const employerName = employerLine
    ? employerLine.replace(/^employer\s*[:\-]\s*/i, '').trim()
    : '';

  const basicSalary =
    extractLabeledAmount(lines, [/\bbasic\s*(salary|pay|wage)\b/i, /\bbase\s*salary\b/i]) ?? 0;
  if (basicSalary === 0) confidenceNotes.push('Basic salary not detected automatically.');

  const explicitAllowances = extractLabeledAmount(lines, [
    /\btotal\s*allowances?\b/i,
    /\ballowances?\b/i,
    /\bposition\s*allowance\b/i,
    /\btransport\s*allowance\b/i,
    /\bhousing\s*allowance\b/i,
  ]);
  const allowancesTotal = explicitAllowances ?? 0;

  const bonusesTotal =
    extractLabeledAmount(lines, [
      /\btotal\s*bonus(?:es)?\b/i,
      /\bperformance\s*bonus\b/i,
      /\battendance\s*bonus\b/i,
      /\bproduction\s*bonus\b/i,
      /\bbonus(?:es)?\b/i,
    ]) ?? 0;

  const overtimeHoursMatch = rawText.match(
    /(?:overtime\s*hours|ot\s*hours|hours\s*worked\s*ot)\s*[:\-]?\s*([0-9]+(?:\.[0-9]+)?)/i
  );
  const overtimeHours = overtimeHoursMatch ? parseMoneyValue(overtimeHoursMatch[1]) : 0;

  const nonHourLines = lines.filter((l) => !/\bovertime\s*hours?\b|\bot\s*hours?\b/i.test(l));
  const overtimeEarnings =
    extractLabeledAmount(nonHourLines, [
      /\bovertime\s*(earnings|pay|amount)\b/i,
      /\bot\s*(earnings|pay|amount)\b/i,
      /\bovertime\b/i,
    ]) ?? 0;

  let grossSalary =
    extractLabeledAmount(lines, [
      /\bgross\s*(salary|pay|earnings)\b/i,
      /\btotal\s*earnings\b/i,
    ]) ?? 0;

  const ssnitDeduction =
    extractLabeledAmount(lines, [/\bssnit\b/i, /\bsocial\s*security\b/i, /\btier\s*1\b/i]) ?? 0;

  const payeDeduction =
    extractLabeledAmount(lines, [/\bpaye\b/i, /\bincome\s*tax\b/i, /\btax\s*deducted\b/i]) ?? 0;

  const explicitOtherDeductions = extractLabeledAmount(lines, [
    /\bother\s*deductions?\b/i,
    /\bsalary\s*advance\b/i,
    /\bwelfare\b/i,
    /\bunion\s*dues?\b/i,
  ]);
  const totalDeductions = extractLabeledAmount(lines, [/\btotal\s*deductions?\b/i]);

  let otherDeductions = explicitOtherDeductions ?? 0;
  if (explicitOtherDeductions === null && totalDeductions !== null) {
    otherDeductions = Math.max(0, roundMoney(totalDeductions - ssnitDeduction - payeDeduction));
  }

  let netSalary =
    extractLabeledAmount(lines, [
      /\bnet\s*(salary|pay|earnings)\b/i,
      /\btake[\s-]*home(\s*pay)?\b/i,
    ]) ?? 0;

  if (grossSalary === 0 && basicSalary > 0) {
    grossSalary = roundMoney(basicSalary + allowancesTotal + bonusesTotal + overtimeEarnings);
    confidenceNotes.push('Gross salary derived from extracted earnings components.');
  }

  if (netSalary === 0 && grossSalary > 0) {
    netSalary = Math.max(
      0,
      roundMoney(grossSalary - ssnitDeduction - payeDeduction - otherDeductions)
    );
    confidenceNotes.push('Net salary derived from gross minus extracted deductions.');
  }

  if (netSalary === 0) {
    confidenceNotes.push('Net salary not detected — please enter or verify manually.');
  }

  return {
    payPeriodMonth,
    payPeriodLabel,
    employerName,
    basicSalary,
    allowancesTotal,
    bonusesTotal,
    overtimeHours,
    overtimeEarnings,
    grossSalary,
    ssnitDeduction,
    payeDeduction,
    otherDeductions,
    netSalary,
    extractionMethod: method,
    confidenceNotes,
  };
}

function decodePdfLiteralStrings(chunk: string): string {
  const extracted: string[] = [];
  const parenRegex = /\(([^()\\]*(?:\\.[^()\\]*)*)\)/g;
  let match: RegExpExecArray | null;
  while ((match = parenRegex.exec(chunk)) !== null) {
    const cleaned = match[1]
      .replace(/\\n/g, '\n')
      .replace(/\\r/g, ' ')
      .replace(/\\t/g, ' ')
      .replace(/\\\(/g, '(')
      .replace(/\\\)/g, ')')
      .replace(/\\\\/g, '\\');
    if (cleaned.trim()) {
      extracted.push(cleaned);
    }
  }
  return extracted.join(' ');
}

async function tryInflateDeflate(bytes: Uint8Array): Promise<Uint8Array | null> {
  if (typeof DecompressionStream === 'undefined') {
    return null;
  }
  try {
    const ds = new DecompressionStream('deflate');
    const writer = ds.writable.getWriter();
    await writer.write(new Uint8Array(bytes));
    await writer.close();
    const out = await new Response(ds.readable).arrayBuffer();
    return new Uint8Array(out);
  } catch {
    return null;
  }
}

/**
 * Extracts embedded text offline from standard text-based PDFs without sending data externally.
 * Scanned image-only PDFs return empty text and guide the user to manual entry or optional consented AI OCR.
 */
export async function extractTextFromPdfBuffer(buffer: ArrayBuffer): Promise<string> {
  const bytes = new Uint8Array(buffer);
  const latin1 = new TextDecoder('latin1').decode(bytes);
  const segments: string[] = [];

  // Look for PDF stream ... endstream blocks
  const streamRegex = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  let match: RegExpExecArray | null;
  while ((match = streamRegex.exec(latin1)) !== null) {
    const startIdx = match.index + match[0].indexOf(match[1]);
    const streamLen = match[1].length;
    const rawSlice = bytes.slice(startIdx, startIdx + streamLen);

    // Check preceding dictionary snippet for FlateDecode
    const dictWindow = latin1.slice(Math.max(0, match.index - 220), match.index);
    let textContent = '';
    if (/\/FlateDecode/i.test(dictWindow)) {
      const inflated = await tryInflateDeflate(rawSlice);
      if (inflated) {
        textContent = new TextDecoder('latin1').decode(inflated);
      }
    } else {
      textContent = match[1];
    }

    if (textContent && /(BT[\s\S]*?ET|Tj|TJ)/.test(textContent)) {
      const decoded = decodePdfLiteralStrings(textContent);
      if (decoded.trim()) {
        segments.push(decoded);
      }
    }
  }

  return segments.join('\n').trim();
}
