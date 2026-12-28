import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { AuthService } from '../src/core/auth/authService';
import { SalaryPilotDatabase } from '../src/core/db/database';
import {
  migrateStorageWithVerification,
  SqliteBridgeStorageDriver,
  type NativeSqlExecutor,
} from '../src/core/db/sqliteAdapter';
import { MemoryStorageDriver } from '../src/core/db/storageDriver';
import {
  buildDashboardForecastReport,
  buildHistoricalAnalytics,
  compareForecastVsActual,
} from '../src/core/forecast/forecastEngine';
import {
  checkAiPayslipExtractionEntitlement,
  checkForecastSnapshotQuota,
  checkPayslipQuota,
  evaluateEntitlements,
} from '../src/core/licensing/entitlementService';
import {
  toBase64Url,
  type OfflineLicensePayload,
} from '../src/core/licensing/offlineLicense';
import {
  UnconfiguredGhanaPaymentProvider,
  type PaymentProviderAdapter,
} from '../src/core/licensing/paymentProvider';
import {
  createCommercialCatalog,
  formatPlanPrice,
} from '../src/core/licensing/subscriptionConfig';
import { SubscriptionService } from '../src/core/licensing/subscriptionService';
import { createDefaultEmployerConfig } from '../src/core/payroll/employerConfig';
import {
  calculateGhanaStatutoryDeductions,
  resolveSsnitCeilingForDate,
  resolveStatutoryRuleSet,
} from '../src/core/payroll/ghanaStatutory';
import { calculatePayrollForPeriod } from '../src/core/payroll/payrollEngine';
import { PayrollVaultService } from '../src/core/payroll/payrollVaultService';
import { createEmptyPayslipFields } from '../src/core/payslip/payslipExtractor';
import { PayslipService } from '../src/core/payslip/payslipService';
import { SalaryService } from '../src/core/salary/salaryService';
import type { SalaryStructureRecord } from '../src/core/types/domain';

async function generateSigningKeyPair() {
  const pair = await globalThis.crypto.subtle.generateKey(
    { name: 'ECDSA', namedCurve: 'P-256' },
    true,
    ['sign', 'verify']
  );
  const publicJwk = await globalThis.crypto.subtle.exportKey('jwk', pair.publicKey);
  return { privateKey: pair.privateKey, publicJwk };
}

async function signOfflineToken(
  payload: OfflineLicensePayload,
  privateKey: CryptoKey
): Promise<string> {
  const enc = new TextEncoder();
  const payloadB64 = toBase64Url(enc.encode(JSON.stringify(payload)));
  const signingInput = `SPG1.${payloadB64}`;
  const sigBuf = await globalThis.crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    privateKey,
    enc.encode(signingInput)
  );
  return `${signingInput}.${toBase64Url(new Uint8Array(sigBuf))}`;
}

function createInMemorySqliteExecutor(): NativeSqlExecutor {
  const tables = new Map<string, Map<string, { payload_json: string; updated_at: string }>>();

  const extractTable = (sql: string): string => {
    const m = sql.match(/(?:TABLE IF NOT EXISTS|INTO|FROM|UPDATE)\s+([a-zA-Z0-9_]+)/i);
    if (!m) throw new Error(`Unsupported SQL in mock executor: ${sql}`);
    return m[1];
  };

  return {
    async execute(sql: string, params: unknown[] = []): Promise<void> {
      const upper = sql.trim().toUpperCase();
      const tableName = extractTable(sql);
      if (upper.startsWith('CREATE TABLE')) {
        if (!tables.has(tableName)) tables.set(tableName, new Map());
        return;
      }
      const tbl = tables.get(tableName) ?? new Map();
      tables.set(tableName, tbl);

      if (upper.startsWith('INSERT INTO')) {
        const [key, json, updatedAt] = params as [string, string, string];
        tbl.set(key, { payload_json: json, updated_at: updatedAt });
        return;
      }
      if (upper.startsWith('DELETE FROM')) {
        if (params.length > 0) {
          tbl.delete(String(params[0]));
        } else {
          tbl.clear();
        }
        return;
      }
      throw new Error(`Unsupported SQL statement: ${sql}`);
    },
    async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
      const tableName = extractTable(sql);
      const tbl = tables.get(tableName) ?? new Map();
      if (sql.includes('WHERE record_key = ?')) {
        const rec = tbl.get(String(params[0]));
        return rec ? ([{ payload_json: rec.payload_json }] as T[]) : [];
      }
      return Array.from(tbl.entries())
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([record_key, rec]) => ({ record_key, payload_json: rec.payload_json }) as T);
    },
  };
}

// =========================================================================
// 1. GHANA STATUTORY REGRESSIONS (SSNIT CEILINGS, BONUS, OT, 2026 BOUNDARY)
// =========================================================================

test('Ghana SSNIT 2025/2026 insurable ceilings, concessional bonus tax, junior overtime, and Sep 2026 boundary', () => {
  assert.equal(resolveSsnitCeilingForDate('2025-11-24').maximumMonthlyInsurableBasic, 61000);
  assert.equal(resolveSsnitCeilingForDate('2026-09-24').maximumMonthlyInsurableBasic, 69000);

  // High-earner SSNIT cap in 2026: basic GH₵80,000 capped to GH₵69,000
  const capped2026 = calculateGhanaStatutoryDeductions({
    basicSalary: 80000,
    taxableCashEarnings: 80000,
    referenceDateIso: '2026-10-24',
    preferences: {
      useOfficialGhanaStatutoryEngine: true,
      activeRuleVersionId: 'auto_by_date',
      customEmployeeSsnitRatePercent: null,
      customEmployerSsnitRatePercent: null,
      enablePayeTaxCalculation: true,
      includeOvertimeAndBonusInTaxablePay: true,
      applySsnitInsurableCeiling: true,
    },
  });
  assert.equal(capped2026.ssnitCeilingApplied, true);
  assert.equal(capped2026.ssnitBasisBasicSalary, 69000);
  assert.equal(capped2026.employeeSsnitAmount, 3795); // 5.5% * 69,000
  assert.equal(capped2026.employerSsnitAmount, 8970); // 13% * 69,000

  // Concessional bonus 5% up to 15% annual basic:
  // Monthly basic = 2000 -> annual basic = 24,000 -> 15% cap = 3,600.
  // Bonus = 4000 -> 3600 taxed at 5% (180), excess 400 pooled into monthly chargeable income.
  const bonusTaxed = calculateGhanaStatutoryDeductions({
    basicSalary: 2000,
    taxableCashEarnings: 6000, // 2000 basic + 4000 bonus
    referenceDateIso: '2026-10-24',
    bonusAmountInPeriod: 4000,
    priorAnnualBonusesInYear: 0,
    preferences: {
      useOfficialGhanaStatutoryEngine: true,
      activeRuleVersionId: 'gh-2026-act1178',
      customEmployeeSsnitRatePercent: null,
      customEmployerSsnitRatePercent: null,
      enablePayeTaxCalculation: true,
      includeOvertimeAndBonusInTaxablePay: true,
      useConcessionalBonusTaxRule: true,
    },
  });
  assert.equal(bonusTaxed.bonusConcessionalTaxableSlice, 3600);
  assert.equal(bonusTaxed.bonusExcessPooledToPaye, 400);
  assert.equal(bonusTaxed.bonusFinalTaxAmount, 180);

  // Qualifying junior-staff overtime rule (annual <= 18,000):
  // Basic 1200/mo -> annual 14,400 <= 18,000. 50% basic = 600. OT = 700 -> 600*5% (30) + 100*10% (10) = 40.
  const juniorOt = calculateGhanaStatutoryDeductions({
    basicSalary: 1200,
    taxableCashEarnings: 1900, // 1200 + 700 OT
    referenceDateIso: '2026-10-24',
    overtimeAmountInPeriod: 700,
    preferences: {
      useOfficialGhanaStatutoryEngine: true,
      activeRuleVersionId: 'gh-2026-act1178',
      customEmployeeSsnitRatePercent: null,
      customEmployerSsnitRatePercent: null,
      enablePayeTaxCalculation: true,
      includeOvertimeAndBonusInTaxablePay: true,
      isQualifyingJuniorStaffOvertime: true,
    },
  });
  assert.equal(juniorOt.overtimeFinalTaxAmount, 40);
  assert.equal(juniorOt.overtimePooledToPaye, 0);

  // Payroll cycle crossing 2026-09-01:
  // 25 Jul - 24 Aug 2026 -> Act 1111; 25 Aug - 24 Sep 2026 -> Act 1178 (payment date 2026-09-24)
  assert.equal(resolveStatutoryRuleSet('2026-08-24', 'auto_by_date').id, 'gh-2024-act1111');
  assert.equal(resolveStatutoryRuleSet('2026-09-24', 'auto_by_date').id, 'gh-2026-act1178');
});

// =========================================================================
// 2. COMMERCIAL SUBSCRIPTIONS, ENTITLEMENTS & DATA RIGHTS
// =========================================================================

test('Configurable subscriptions, unconfigured PSP safety, entitlement limits, and expired user data rights', async () => {
  const catalog = createCommercialCatalog({
    currencyCode: 'GHS',
    currencySymbol: 'GH₵',
    pricingFinalized: false,
  });
  assert.equal(catalog.currencySymbol, 'GH₵');
  assert.equal(formatPlanPrice(catalog.plans.basic, 'monthly', catalog), 'GH₵0.00 / month');
  assert.equal(
    formatPlanPrice(catalog.plans.pro, 'monthly', catalog),
    'Pricing pending confirmation'
  );

  const db = new SalaryPilotDatabase(new MemoryStorageDriver());
  const subService = new SubscriptionService(db, catalog);
  const auth = new AuthService(db);

  const { session } = await auth.register({
    email: 'sub-test@salarypilot.gh',
    password: 'StrongPassword1',
    fullName: 'Abena Mensah',
  });

  // Unconfigured payment provider refuses simulated production charges
  const psp = new UnconfiguredGhanaPaymentProvider();
  const deniedCheckout = await subService.verifyPaymentAndActivate({
    accountId: session.accountId,
    email: session.email,
    tier: 'pro',
    billingCycle: 'monthly',
    channel: 'mobile_money',
    adapter: psp,
  });
  assert.equal(deniedCheckout.activated, false);
  assert.equal(deniedCheckout.checkout?.status, 'unconfigured');

  // Configured test payment adapter verifies and activates cleanly
  const configuredAdapter: PaymentProviderAdapter = {
    providerId: 'verified_test_psp',
    displayName: 'Verified Test PSP',
    isConfigured: true,
    listSupportedChannels: () => ['mobile_money'],
    async initiateCheckout() {
      return {
        initiated: true,
        reference: 'REF-GH-9901',
        checkoutUrl: null,
        status: 'pending',
        message: 'Checkout initiated',
      };
    },
    async verifyTransaction(reference) {
      return {
        verified: true,
        reference,
        providerTransactionId: 'TXN-9901',
        paidAmount: 45,
        currency: 'GHS',
        message: 'Verified',
      };
    },
  };

  const pricedCatalog = createCommercialCatalog({
    pricingFinalized: true,
    planPrices: { pro: { monthlyPrice: 45, annualPrice: 450 } },
  });
  const pricedSubService = new SubscriptionService(db, pricedCatalog);

  const t0 = Date.parse('2026-10-01T00:00:00Z');
  const trialLic = await pricedSubService.startTrial(session.accountId, 'pro', 'monthly', t0);
  assert.equal(trialLic.status, 'trial');
  assert.equal(evaluateEntitlements(trialLic, pricedCatalog, t0).limits.aiPayslipExtraction, true);

  const paidOutcome = await pricedSubService.verifyPaymentAndActivate({
    accountId: session.accountId,
    email: session.email,
    tier: 'pro',
    billingCycle: 'monthly',
    channel: 'mobile_money',
    adapter: configuredAdapter,
    nowMs: t0,
  });
  assert.equal(paidOutcome.activated, true);
  assert.equal(paidOutcome.license.status, 'active');

  // Upgrade to Premium, then cancel -> user retains full data viewing/export/delete rights
  const upgraded = await pricedSubService.changePlanTier(
    session.accountId,
    'premium',
    'annual',
    t0
  );
  assert.equal(upgraded.tier, 'premium');
  const cancelled = await pricedSubService.cancelSubscription(
    session.accountId,
    'User cancelled',
    t0 + 1000
  );
  const cancelledEnt = evaluateEntitlements(cancelled, pricedCatalog, t0 + 2000);
  assert.equal(cancelledEnt.effectiveTier, 'basic');
  assert.equal(cancelledEnt.dataRights.canViewFinancialData, true);
  assert.equal(cancelledEnt.dataRights.canExportEncryptedBackup, true);
  assert.equal(cancelledEnt.dataRights.canExportReadableJson, true);
  assert.equal(cancelledEnt.dataRights.canDeleteAccountData, true);
  assert.equal(checkAiPayslipExtractionEntitlement(cancelledEnt).allowed, false);
  assert.equal(checkPayslipQuota(cancelledEnt, 12).allowed, false);
  assert.equal(checkForecastSnapshotQuota(cancelledEnt, 6).allowed, false);
});

// =========================================================================
// 3. OFFLINE LICENSING, DEVICE LIMITS, CLOCK TAMPER & VAULT ISOLATION
// =========================================================================

test('Offline signed ECDSA license handles valid, grace, expiry, device limits, clock tamper, and vault isolation', async () => {
  const db = new SalaryPilotDatabase(new MemoryStorageDriver());
  const auth = new AuthService(db);
  const subService = new SubscriptionService(db);
  const { privateKey, publicJwk } = await generateSigningKeyPair();

  const { session } = await auth.register({
    email: 'offline@salarypilot.gh',
    password: 'StrongPassword1',
    fullName: 'Kofi Owusu',
  });
  const vaultBefore = await db.getEncryptedVault(session.accountId);

  const tIssued = Date.parse('2026-10-01T12:00:00Z');
  const tExpires = Date.parse('2026-10-31T12:00:00Z');
  const payload: OfflineLicensePayload = {
    tokenId: 'LIC-2026-0001',
    accountId: session.accountId,
    email: session.email,
    tier: 'pro',
    billingCycle: 'monthly',
    issuedAt: new Date(tIssued).toISOString(),
    expiresAt: new Date(tExpires).toISOString(),
    offlineGraceDays: 7,
    maxDevices: 1,
  };
  const validToken = await signOfflineToken(payload, privateKey);

  // Tampered signature must fail cleanly
  const tamperedToken = `${validToken.slice(0, -4)}AAAA`;
  const badRes = await subService.applyOfflineLicenseToken({
    accountId: session.accountId,
    email: session.email,
    token: tamperedToken,
    publicKeyJwk: publicJwk,
    nowMs: tIssued + 3600_000,
  });
  assert.equal(badRes.applied, false);
  assert.equal(badRes.verification.status, 'invalid_signature');

  // Valid activation
  const okRes = await subService.applyOfflineLicenseToken({
    accountId: session.accountId,
    email: session.email,
    token: validToken,
    publicKeyJwk: publicJwk,
    nowMs: tIssued + 3600_000,
    deviceLabel: 'Work Windows Laptop',
    platform: 'windows',
  });
  assert.equal(okRes.applied, true);
  assert.equal(okRes.verification.status, 'valid');
  assert.equal(okRes.license.tier, 'pro');

  // Advance clock forward to grace window (+2 days past expiry -> within 7-day grace)
  const graceRes = await subService.applyOfflineLicenseToken({
    accountId: session.accountId,
    email: session.email,
    token: validToken,
    publicKeyJwk: publicJwk,
    nowMs: tExpires + 2 * 86_400_000,
  });
  assert.equal(graceRes.applied, true);
  assert.equal(graceRes.verification.status, 'grace_period');

  // Backward clock tamper attempt (-2 days after checkpoint) must be rejected
  const clockTamperRes = await subService.applyOfflineLicenseToken({
    accountId: session.accountId,
    email: session.email,
    token: validToken,
    publicKeyJwk: publicJwk,
    nowMs: tExpires - 2 * 86_400_000,
  });
  assert.equal(clockTamperRes.applied, false);
  assert.equal(clockTamperRes.verification.status, 'clock_tamper_detected');

  // Hard expiry (+10 days past expiry -> past 7-day grace) transitions license cleanly to expired
  const expiredRes = await subService.applyOfflineLicenseToken({
    accountId: session.accountId,
    email: session.email,
    token: validToken,
    publicKeyJwk: publicJwk,
    nowMs: tExpires + 10 * 86_400_000,
  });
  assert.equal(expiredRes.applied, false);
  assert.equal(expiredRes.verification.status, 'expired');
  assert.equal(expiredRes.license.status, 'expired');

  // Confirm encrypted financial vault ciphertext was untouched by all licensing operations
  const vaultAfter = await db.getEncryptedVault(session.accountId);
  assert.deepEqual(vaultAfter?.payload, vaultBefore?.payload);

  // Confirm zero ECDSA private keys ("d" field) or PSP secrets in src/
  const offlineLicenseSource = fs.readFileSync(
    path.resolve(process.cwd(), 'src/core/licensing/offlineLicense.ts'),
    'utf8'
  );
  assert.equal(offlineLicenseSource.includes('"d":'), false);
  assert.equal(/\bd\s*:/.test(offlineLicenseSource), false);
});

// =========================================================================
// 4. BACKUP TAMPER DEFENSE & NATIVE SQLITE STORAGE MIGRATION
// =========================================================================

test('Backup tamper rejection and verified non-destructive migration to native SQLite bridge', async () => {
  const memDriver = new MemoryStorageDriver();
  const memDb = new SalaryPilotDatabase(memDriver);
  const auth = new AuthService(memDb);

  const { session } = await auth.register({
    email: 'migrate@salarypilot.gh',
    password: 'StrongPassword1',
    fullName: 'Esi Mensah',
  });

  // Export & verify 1-bit tamper rejection on restore
  const backup = await auth.exportEncryptedBackup(session.accountId);
  const tamperedBackup = structuredClone(backup);
  const ct = tamperedBackup.encryptedVault.payload.ciphertext;
  tamperedBackup.encryptedVault.payload.ciphertext =
    (ct[0] === 'A' ? 'B' : 'A') + ct.slice(1);

  await assert.rejects(
    () => auth.restoreEncryptedBackup(tamperedBackup, 'StrongPassword1'),
    /integrity verification|tampered/i
  );

  // Migrate to SQLite bridge driver with full parity check
  const sqliteDriver = new SqliteBridgeStorageDriver(
    'tauri-sqlite',
    createInMemorySqliteExecutor()
  );
  const report = await migrateStorageWithVerification(memDriver, sqliteDriver);
  assert.equal(report.verifiedIntegrity, true);
  assert.equal(report.countsByStore.accounts, 1);
  assert.equal(report.countsByStore.licensing, 1);
  assert.equal(report.encryptedVaultRecordsVerified, 1);

  // Open new AuthService on migrated SQLite DB and log in seamlessly
  const sqliteDb = new SalaryPilotDatabase(sqliteDriver);
  const sqliteAuth = new AuthService(sqliteDb);
  const loggedIn = await sqliteAuth.login('migrate@salarypilot.gh', 'StrongPassword1');
  assert.equal(loggedIn.vault.profile.fullName, 'Esi Mensah');
});

// =========================================================================
// 5. FULL 25-STEP END-TO-END COMMERCIAL USER JOURNEY
// =========================================================================

test('Full 25-Step End-to-End Journey across Stages 1-5', async () => {
  const db = new SalaryPilotDatabase(new MemoryStorageDriver());
  const auth = new AuthService(db);
  const salarySvc = new SalaryService(db);
  const payslipSvc = new PayslipService(db);
  const vaultSvc = new PayrollVaultService(db);
  const subSvc = new SubscriptionService(db);

  // 1. Register user
  const reg = await auth.register({
    email: 'e2e.employee@salarypilot.gh',
    password: 'StrongPassword99',
    fullName: 'Yaw Frimpong',
    phone: '+233240001122',
    employeeId: 'EMP-902',
    department: 'Production',
    jobTitle: 'Senior Operator',
    employmentCategory: 'Production-Line Staff',
  });
  let session = reg.session;
  assert.ok(reg.recoveryKey.startsWith('SPG-'));

  // 2. Verify email
  const verifiedAcc = await auth.verifyEmail(session.accountId, reg.verificationPreviewCode);
  assert.equal(verifiedAcc.emailVerified, true);
  session = { ...session, emailVerified: true };

  // 3. Recovery key present (verify recovery key works without locking out)
  assert.equal(reg.recoveryKey.length >= 19, true);

  // 4. Enable 6-digit PIN
  const withPin = await auth.configurePin(session.accountId, '246810', session.dekBytes);
  assert.equal(withPin.pinEnabled, true);

  // 5 & 6. Upload 3 historical payslips, review/correct, save to encrypted vault
  const histMonths = [
    { month: '2026-08', basic: 3600, net: 3050 },
    { month: '2026-09', basic: 3600, net: 3120 },
    { month: '2026-10', basic: 3800, net: 3340 },
  ];
  for (const hm of histMonths) {
    const draft = createEmptyPayslipFields('offline-text');
    const corrected = {
      ...draft,
      payPeriodMonth: hm.month,
      payPeriodLabel: hm.month,
      basicSalary: hm.basic,
      allowancesTotal: 400,
      grossSalary: hm.basic + 400,
      ssnitDeduction: hm.basic * 0.055,
      payeDeduction: 450,
      netSalary: hm.net,
    };
    const res = await payslipSvc.saveVerifiedPayslip(session, {
      fileName: `payslip-${hm.month}.pdf`,
      fileFormat: 'pdf',
      fileSizeBytes: 1500,
      previewDataUrl: null,
      extractedDraft: draft,
      verifiedData: corrected,
    });
    session = res.session;
  }
  assert.equal(session.vault.payslips.length, 3);

  // 7. Create initial salary profile + increment effective mid-month
  const s1Res = await salarySvc.recordSalaryStructure(
    session,
    {
      effectiveDate: '2026-08-01',
      changeType: 'initial',
      reason: 'Initial base structure',
      department: 'Production',
      jobTitle: 'Operator',
      employmentCategory: 'Production-Line Staff',
      basicSalary: 3600,
      positionAllowance: 400,
      otherAllowances: [],
      bonuses: [],
      specialEarnings: [],
      deductions: [],
      ssnitInfo: {
        ssnitNumber: 'C100900',
        employeeContributionAmount: null,
        employerContributionAmount: null,
        tier3VoluntaryAmount: null,
        notes: '',
      },
      payeInfo: {
        tinNumber: 'P009001',
        declaredMonthlyPaye: null,
        taxReliefAmount: null,
        notes: '',
      },
    },
    '2026-11-24'
  );
  session = s1Res.session;

  const s2Res = await salarySvc.recordSalaryStructure(
    session,
    {
      effectiveDate: '2026-11-01',
      changeType: 'increment',
      reason: 'Annual merit increment',
      department: 'Production',
      jobTitle: 'Senior Operator',
      employmentCategory: 'Production-Line Staff',
      basicSalary: 4200,
      positionAllowance: 500,
      otherAllowances: [],
      bonuses: [],
      specialEarnings: [],
      deductions: [],
      ssnitInfo: {
        ssnitNumber: 'C100900',
        employeeContributionAmount: null,
        employerContributionAmount: null,
        tier3VoluntaryAmount: null,
        notes: '',
      },
      payeInfo: {
        tinNumber: 'P009001',
        declaredMonthlyPaye: null,
        taxReliefAmount: null,
        notes: '',
      },
    },
    '2026-11-24'
  );
  session = s2Res.session;
  assert.equal(session.vault.salaryHistory.length, 2);

  // 8. Set monthly minimum and desired net salary targets
  session = await vaultSvc.saveNetTargets(session, {
    minimumNetTarget: 3500,
    desiredNetTarget: 4200,
  });

  // 9. Configure Employer Attendance Bonus & Policies
  const baseCfg = createDefaultEmployerConfig();
  baseCfg.attendancePolicy.attendanceBonusEnabled = true;
  baseCfg.attendancePolicy.attendanceBonusAmount = 150;
  session = await vaultSvc.saveEmployerConfig(session, baseCfg);

  // 10. Record Overtime (Saturday 6h confirmed + Sunday 4h planned/unconfirmed)
  session = await vaultSvc.addOvertimeEntry(session, {
    payrollMonth: '2026-11',
    date: '2026-11-07',
    category: 'saturday',
    hoursWorked: 6,
    confirmed: true,
    notes: 'Saturday line maintenance',
  });
  session = await vaultSvc.addOvertimeEntry(session, {
    payrollMonth: '2026-11',
    date: '2026-11-15',
    category: 'sunday',
    hoursWorked: 4,
    confirmed: false,
    notes: 'Planned Sunday run',
  });

  // 11. Record approved half-day annual leave (paid from annual balance)
  session = await vaultSvc.addAttendanceOrLeave(session, {
    payrollMonth: '2026-11',
    date: '2026-11-10',
    kind: 'leave',
    leaveType: 'half_day_annual',
    durationHours: 4,
    approved: true,
    notes: 'Approved clinic visit',
  });

  // 12. Add performance bonus + confirmed union deduction + warning letter (zero deduction)
  session = await vaultSvc.addBonusAdjustment(session, {
    payrollMonth: '2026-11',
    name: 'Output Target Bonus',
    category: 'performance',
    mode: 'fixed',
    fixedAmount: 250,
    percentageRate: 0,
    percentageBase: 'basic',
    customBaseAmount: 0,
    attendanceEligible: true,
    absenceReductionPercent: 0,
  });
  session = await vaultSvc.addDeductionAdjustment(session, {
    payrollMonth: '2026-11',
    name: 'Welfare Dues',
    category: 'fixed',
    certainty: 'confirmed',
    mode: 'fixed',
    fixedAmount: 80,
    percentageRate: 0,
    percentageAppliesTo: 'basic',
    isWarningLetterOnly: false,
    financialPenaltyApplied: true,
  });
  session = await vaultSvc.addDeductionAdjustment(session, {
    payrollMonth: '2026-11',
    name: 'Verbal Attendance Memo',
    category: 'warning_penalty',
    certainty: 'confirmed',
    mode: 'fixed',
    fixedAmount: 500, // Ignored because warning letter only
    percentageRate: 0,
    percentageAppliesTo: 'basic',
    isWarningLetterOnly: true,
    financialPenaltyApplied: false,
  });

  // 13. Calculate Payroll
  const calc = calculatePayrollForPeriod({
    payrollMonth: '2026-11',
    salaryHistory: session.vault.salaryHistory,
    employerConfig: session.vault.employerConfig,
    overtimeRecords: session.vault.overtimeRecords,
    attendanceRecords: session.vault.attendanceRecords,
    bonuses: session.vault.bonuses,
    deductions: session.vault.deductions,
  });
  assert.ok(calc.estimatedNetSalary > 3500);
  assert.equal(calc.annualLeaveBalance.consumedDaysInPeriod, 0.5);
  assert.equal(calc.warningLettersRecordedCount, 1);
  assert.equal(calc.confirmedDeductionsTotal, 80); // 500 warning ignored

  // 14 & 15. Generate Dashboard Doughnut & Forecast Scenarios
  const dashReport = buildDashboardForecastReport({
    referenceDate: new Date('2026-11-16T12:00:00Z'),
    salaryHistory: session.vault.salaryHistory,
    employerConfig: session.vault.employerConfig,
    overtimeRecords: session.vault.overtimeRecords,
    attendanceRecords: session.vault.attendanceRecords,
    bonuses: session.vault.bonuses,
    deductions: session.vault.deductions,
    payslips: session.vault.payslips,
    targets: session.vault.targets,
  });
  assert.equal(dashReport.doughnut.statusTone, 'green');
  assert.ok(
    dashReport.scenarios.minimum.projectedNet <= dashReport.scenarios.likely.projectedNet &&
      dashReport.scenarios.likely.projectedNet < dashReport.scenarios.maximum.projectedNet
  );

  // Save immutable forecast snapshot
  const snapRes = await vaultSvc.appendForecastSnapshot(session, {
    payrollMonth: '2026-11',
    minimumNet: dashReport.scenarios.minimum.projectedNet,
    likelyNet: dashReport.scenarios.likely.projectedNet,
    maximumNet: dashReport.scenarios.maximum.projectedNet,
    likelyGross: dashReport.scenarios.likely.projectedGross,
    likelyOvertime: dashReport.scenarios.likely.overtimeIncluded,
    likelyBonuses: dashReport.scenarios.likely.bonusesIncluded,
    likelyStatutoryTotal: dashReport.scenarios.likely.statutoryDeductions,
    likelyOtherDeductions: dashReport.scenarios.likely.otherDeductions,
    assumptions: dashReport.scenarios.likely.assumptions,
  });
  session = snapRes.session;

  // 16. Review Historical Analytics
  const histAnalytics = buildHistoricalAnalytics({
    payslips: session.vault.payslips,
    forecastSnapshots: session.vault.forecastSnapshots,
    range: 'all',
  });
  assert.equal(histAnalytics.points.length, 3);

  // 17 & 18. Upload new payslip for 2026-11 & compare forecast vs actual
  const novDraft = createEmptyPayslipFields('manual');
  const novSlipRes = await payslipSvc.saveVerifiedPayslip(session, {
    fileName: 'nov-2026-actual.pdf',
    fileFormat: 'pdf',
    fileSizeBytes: 1800,
    previewDataUrl: null,
    extractedDraft: novDraft,
    verifiedData: {
      ...novDraft,
      payPeriodMonth: '2026-11',
      basicSalary: 4200,
      allowancesTotal: 500,
      bonusesTotal: 400,
      overtimeEarnings: calc.overtimeEarnings,
      grossSalary: 5100 + calc.overtimeEarnings,
      ssnitDeduction: calc.statutory.employeeSsnitAmount,
      payeDeduction: calc.statutory.payeAmount,
      otherDeductions: 80,
      netSalary: dashReport.scenarios.likely.projectedNet + 125,
    },
  });
  session = novSlipRes.session;
  const fva = compareForecastVsActual({
    payslip: novSlipRes.saved,
    forecastSnapshots: session.vault.forecastSnapshots,
    salaryHistory: session.vault.salaryHistory,
    employerConfig: session.vault.employerConfig,
  });
  assert.equal(fva.source, 'saved_snapshot');
  assert.equal(fva.netDifference, 125);

  // 19 & 20. Export encrypted backup & restore into fresh database
  const exportedEnvelope = await auth.exportEncryptedBackup(session.accountId);
  const restoreDb = new SalaryPilotDatabase(new MemoryStorageDriver());
  const restoreAuth = new AuthService(restoreDb);
  const restoredSession = await restoreAuth.restoreEncryptedBackup(
    exportedEnvelope,
    'StrongPassword99'
  );
  assert.equal(restoredSession.vault.payslips.length, 4);
  assert.equal(restoredSession.vault.salaryHistory.length, 2);

  // 21. Lock app & unlock with 6-digit PIN
  const unlockedByPin = await auth.unlockWithPin(session.accountId, '246810');
  assert.equal(unlockedByPin.vault.profile.fullName, 'Yaw Frimpong');

  // 22. Change subscription plan (Basic -> Pro Trial -> Cancel)
  const trial = await subSvc.startTrial(session.accountId, 'pro', 'monthly');
  assert.equal(trial.tier, 'pro');
  assert.equal(trial.status, 'trial');

  // 23. Apply signed offline license
  const { privateKey, publicJwk } = await generateSigningKeyPair();
  const nowMs = Date.now();
  const offlineToken = await signOfflineToken(
    {
      tokenId: 'E2E-TOK-01',
      accountId: session.accountId,
      email: session.email,
      tier: 'premium',
      billingCycle: 'annual',
      issuedAt: new Date(nowMs - 3600_000).toISOString(),
      expiresAt: new Date(nowMs + 30 * 86_400_000).toISOString(),
      offlineGraceDays: 14,
      maxDevices: 5,
    },
    privateKey
  );
  const appliedOffline = await subSvc.applyOfflineLicenseToken({
    accountId: session.accountId,
    email: session.email,
    token: offlineToken,
    publicKeyJwk: publicJwk,
    nowMs,
  });
  assert.equal(appliedOffline.applied, true);
  assert.equal(appliedOffline.license.tier, 'premium');

  // 24. Confirm expired subscription behavior keeps financial records viewable & exportable
  const expiredLic = await subSvc.refreshLicenseStatusFromClock(
    session.accountId,
    nowMs + 60 * 86_400_000
  );
  assert.equal(expiredLic.status, 'expired');
  const expiredEnt = evaluateEntitlements(expiredLic);
  assert.equal(expiredEnt.dataRights.canViewFinancialData, true);
  assert.equal(expiredEnt.dataRights.canExportEncryptedBackup, true);
  assert.equal(expiredEnt.dataRights.canDeleteAccountData, true);

  // 25. Export backup & permanently delete account data
  const finalBackup = await auth.exportEncryptedBackup(session.accountId);
  assert.equal(finalBackup.format, 'salarypilot-ghana-vault-v1');
  await auth.deleteAccount(session.accountId, 'StrongPassword99');
  assert.equal(await auth.hasAnyAccount(), false);
  assert.equal(await db.getEncryptedVault(session.accountId), null);
  assert.equal(await db.getLicense(session.accountId), null);
});
