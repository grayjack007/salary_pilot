import type { PlatformPersonality } from '../types/domain';

export const APP_CONFIG = {
  name: 'SalaryPilot Ghana',
  currencyCode: 'GHS',
  currencySymbol: 'GH₵',
  locale: 'en-GH',
  defaultPayrollStartDay: 25,
  defaultPayrollEndDay: 24,
  defaultStandardDailyHours: 8,
  pinLength: 6,
  maxLoginAttempts: 5,
  loginLockoutMs: 60_000,
  maxPinAttempts: 5,
  pinLockoutMs: 60_000,
  verificationCodeTtlMs: 15 * 60_000,
  pbkdf2Iterations: 180_000,
  dbName: 'salarypilot_ghana_db',
  dbVersion: 1,
} as const;

/**
 * Formats an amount in Ghana Cedis (GH₵) with consistent tabular precision.
 */
export function formatGHS(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  const formatted = new Intl.NumberFormat('en-GH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Math.abs(safe));
  return safe < 0 ? `-GH₵${formatted}` : `GH₵${formatted}`;
}

/**
 * Computes the active payroll period window for a reference date
 * using the configured start/end days (initial: 25th prev month to 24th current month).
 */
export function getCurrentPayrollPeriod(
  referenceDate: Date = new Date(),
  startDay: number = APP_CONFIG.defaultPayrollStartDay,
  endDay: number = APP_CONFIG.defaultPayrollEndDay
): { label: string; startDate: Date; endDate: Date; salaryMonthLabel: string } {
  const year = referenceDate.getFullYear();
  const month = referenceDate.getMonth();
  const day = referenceDate.getDate();

  let targetMonth = month;
  let targetYear = year;

  if (startDay > endDay && day >= startDay) {
    targetMonth = month + 1;
    if (targetMonth > 11) {
      targetMonth = 0;
      targetYear += 1;
    }
  }

  const startDate =
    startDay > endDay
      ? new Date(targetYear, targetMonth - 1, startDay)
      : new Date(targetYear, targetMonth, startDay);
  const endDate = new Date(targetYear, targetMonth, endDay);

  const fmt = new Intl.DateTimeFormat('en-GH', {
    day: 'numeric',
    month: 'short',
  });
  const monthFmt = new Intl.DateTimeFormat('en-GH', {
    month: 'long',
    year: 'numeric',
  });

  return {
    label: `${fmt.format(startDate)} – ${fmt.format(endDate)}`,
    startDate,
    endDate,
    salaryMonthLabel: monthFmt.format(endDate),
  };
}

/**
 * Detects host OS personality for platform-adaptive UI styling.
 */
export function detectPlatformPersonality(): PlatformPersonality {
  if (typeof navigator === 'undefined') {
    return 'windows';
  }
  const ua = navigator.userAgent.toLowerCase();
  if (/iphone|ipad|ipod|macintosh/.test(ua) && 'ontouchend' in document) {
    return 'ios';
  }
  if (/android/.test(ua)) {
    return 'android';
  }
  if (/iphone|ipad|ipod/.test(ua)) {
    return 'ios';
  }
  return 'windows';
}
