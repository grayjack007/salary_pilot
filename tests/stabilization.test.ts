import assert from 'node:assert/strict';
import test from 'node:test';
import { AuthService } from '../src/core/auth/authService';
import { SalaryPilotDatabase } from '../src/core/db/database';
import {
  migrateStorageWithVerification,
  SqliteBridgeStorageDriver,
  type NativeSqlExecutor,
} from '../src/core/db/sqliteAdapter';
import { MemoryStorageDriver, type StorageStoreName } from '../src/core/db/storageDriver';
import { evaluateEntitlements } from '../src/core/licensing/entitlementService';
import {
  toBase64Url,
  verifySignedOfflineLicense,
  type OfflineLicensePayload,
} from '../src/core/licensing/offlineLicense';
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
import type { EncryptedVaultRecord } from '../src/core/types/domain';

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
    if (!m) throw new Error(`Unsupported SQL in test executor: ${sql}`);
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
// 1. GHANA STATUTORY VERIFICATION (2024/2025/2026 FLOORS & CEILINGS + GRA)
// =========================================================================

test('Ghana SSNIT 2024/2025/2026 insurable floors, ceilings, zero-basic guard, and GRA overtime/bonus rules', () => {
  const r2024 = resolveSsnitCeilingForDate('2024-06-24');
  assert.equal(r2024.minimumMonthlyInsurableFloor, 490.05);
  assert.equal(r2024.maximumMonthlyInsurableBasic, 52000);

  const r2025 = resolveSsnitCeilingForDate('2025-11-24');
  assert.equal(r2025.minimumMonthlyInsurableFloor, 495.5);
  assert.equal(r2025.maximumMonthlyInsurableBasic, 61000);

  const r2026 = resolveSsnitCeilingForDate('2026-09-24');
  assert.equal(r2026.minimumMonthlyInsurableFloor, 587.8);
  assert.equal(r2026.maximumMonthlyInsurableBasic, 69000);

  // 1a. Basic salary below 2026 GH₵587.80 floor enforces minimum insurable basis
  const belowFloor = calculateGhanaStatutoryDeductions({
    basicSalary: 400,
    taxableCashEarnings: 400,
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
  assert.equal(belowFloor.ssnitFloorApplied, true);
  assert.equal(belowFloor.ssnitCeilingApplied, false);
  assert.equal(belowFloor.ssnitBasisBasicSalary, 587.8);
  assert.equal(belowFloor.employeeSsnitAmount, 32.33); // 5.5% of 587.80 = 32.329 -> 32.33
  assert.equal(belowFloor.employerSsnitAmount, 76.41); // 13% of 587.80 = 76.414 -> 76.41
  assert.equal(belowFloor.payeAmount, 0);

  // 1b. Zero basic (missing structure) must not fabricate SSNIT contributions
  const zeroBasic = calculateGhanaStatutoryDeductions({
    basicSalary: 0,
    taxableCashEarnings: 0,
    referenceDateIso: '2026-10-24',
    preferences: createDefaultEmployerConfig().statutoryConfig,
  });
  assert.equal(zeroBasic.ssnitFloorApplied, false);
  assert.equal(zeroBasic.employeeSsnitAmount, 0);
  assert.equal(zeroBasic.employerSsnitAmount, 0);

  // 1c. 2025 ceiling GH₵61,000 vs 2026 ceiling GH₵69,000 on GH₵75,000 basic
  const cap2025 = calculateGhanaStatutoryDeductions({
    basicSalary: 75000,
    taxableCashEarnings: 75000,
    referenceDateIso: '2025-12-24',
    preferences: createDefaultEmployerConfig().statutoryConfig,
  });
  assert.equal(cap2025.ssnitCeilingApplied, true);
  assert.equal(cap2025.ssnitBasisBasicSalary, 61000);
  assert.equal(cap2025.employeeSsnitAmount, 3355);
  assert.equal(cap2025.employerSsnitAmount, 7930);

  // 1d. Default config does NOT apply junior-staff overtime concession automatically
  const defaultNonJunior = calculateGhanaStatutoryDeductions({
    basicSalary: 1200,
    taxableCashEarnings: 1700, // 1200 + 500 OT
    overtimeAmountInPeriod: 500,
    referenceDateIso: '2026-10-24',
    preferences: createDefaultEmployerConfig().statutoryConfig, // isQualifyingJuniorStaffOvertime = false
  });
  assert.equal(defaultNonJunior.overtimeFinalTaxAmount, 0);
  assert.equal(defaultNonJunior.overtimePooledToPaye, 500);

  // 1e. Above GH₵18,000/yr regular employment income is ineligible even if flag is true
  const highBasicJuniorFlag = calculateGhanaStatutoryDeductions({
    basicSalary: 1600, // 1600 * 12 = 19,200 > 18,000
    taxableCashEarnings: 2100, // 1600 + 500 OT
    overtimeAmountInPeriod: 500,
    referenceDateIso: '2026-10-24',
    preferences: {
      ...createDefaultEmployerConfig().statutoryConfig,
      isQualifyingJuniorStaffOvertime: true,
    },
  });
  assert.equal(highBasicJuniorFlag.overtimeFinalTaxAmount, 0);
  assert.equal(highBasicJuniorFlag.overtimePooledToPaye, 500);

  // 1f. includeOvertimeAndBonusInTaxablePay = false avoids double subtraction
  const exclBonusOt = calculateGhanaStatutoryDeductions({
    basicSalary: 1200,
    taxableCashEarnings: 1200, // regular taxable pay only (bonus/OT excluded)
    regularCashEarningsBeforeBonusAndOvertime: 1200,
    bonusAmountInPeriod: 300,
    overtimeAmountInPeriod: 400,
    referenceDateIso: '2026-10-24',
    preferences: {
      ...createDefaultEmployerConfig().statutoryConfig,
      includeOvertimeAndBonusInTaxablePay: false,
      isQualifyingJuniorStaffOvertime: true,
    },
  });
  assert.equal(exclBonusOt.employeeSsnitAmount, 66);
  assert.equal(exclBonusOt.chargeableIncome, 1134); // 1200 - 66 (no double-subtraction of 700)
  assert.equal(exclBonusOt.overtimeFinalTaxAmount, 0);
  assert.equal(exclBonusOt.overtimePooledToPaye, 0);
});

// =========================================================================
// 2. FULL FINANCIAL REGRESSION (INCREMENTS, CROSS-DATE CYCLES, BONUS HISTORY)
// =========================================================================

test('Payroll calculation regression across increments, bonus history, unpaid leave, deductions, and Aug/Sep 2026 statutory boundary', async () => {
  const db = new SalaryPilotDatabase(new MemoryStorageDriver());
  const auth = new AuthService(db);
  const salarySvc = new SalaryService(db);
  const payslipSvc = new PayslipService(db);
  const vaultSvc = new PayrollVaultService(db);

  const reg = await auth.register({
    email: 'regression@salarypilot.gh',
    password: 'StrongPassword1',
    fullName: 'Kwame Boateng',
  });
  let session = reg.session;

  // Initial structure: Jul 1, 2026 (covers full 25 Jul – 24 Aug 2026 cycle; Basic 2000 + Position 200 + Transport 150)
  const s1 = await salarySvc.recordSalaryStructure(
    session,
    {
      effectiveDate: '2026-07-01',
      changeType: 'initial',
      reason: 'Initial appointment',
      department: 'Warehouse',
      jobTitle: 'Coordinator',
      employmentCategory: 'Permanent Staff',
      basicSalary: 2000,
      positionAllowance: 200,
      otherAllowances: [{ name: 'Transport Allowance', category: 'allowance', mode: 'fixed', amount: 150 }],
      bonuses: [],
      specialEarnings: [],
      deductions: [{ name: 'Staff Welfare', category: 'deduction', mode: 'fixed', amount: 50 }],
      ssnitInfo: { ssnitNumber: '', employeeContributionAmount: null, employerContributionAmount: null, tier3VoluntaryAmount: null, notes: '' },
      payeInfo: { tinNumber: '', declaredMonthlyPaye: null, taxReliefAmount: null, notes: '' },
    },
    '2026-08-24'
  );
  session = s1.session;

  // Mid-period promotion effective 2026-09-10 (inside 25 Aug – 24 Sep 2026 cycle)
  const s2 = await salarySvc.recordSalaryStructure(
    session,
    {
      effectiveDate: '2026-09-10',
      changeType: 'promotion',
      reason: 'Supervisor promotion',
      department: 'Warehouse',
      jobTitle: 'Supervisor',
      employmentCategory: 'Permanent Staff',
      basicSalary: 2500,
      positionAllowance: 400,
      otherAllowances: [{ name: 'Transport Allowance', category: 'allowance', mode: 'fixed', amount: 200 }],
      bonuses: [],
      specialEarnings: [],
      deductions: [{ name: 'Staff Welfare', category: 'deduction', mode: 'fixed', amount: 50 }],
      ssnitInfo: { ssnitNumber: '', employeeContributionAmount: null, employerContributionAmount: null, tier3VoluntaryAmount: null, notes: '' },
      payeInfo: { tinNumber: '', declaredMonthlyPaye: null, taxReliefAmount: null, notes: '' },
    },
    '2026-09-24'
  );
  session = s2.session;

  // Prior verified July 2026 payslip with GH₵1,000 bonus + prior August percentage bonus (50% of 2000 = 1000)
  const emptyDraft = createEmptyPayslipFields('manual');
  const julSlip = await payslipSvc.saveVerifiedPayslip(session, {
    fileName: 'july-2026.pdf',
    fileFormat: 'pdf',
    fileSizeBytes: 1200,
    previewDataUrl: null,
    extractedDraft: emptyDraft,
    verifiedData: {
      ...emptyDraft,
      payPeriodMonth: '2026-07',
      basicSalary: 2000,
      bonusesTotal: 1000,
      grossSalary: 3000,
      ssnitDeduction: 110,
      payeDeduction: 300,
      netSalary: 2590,
    },
  });
  session = julSlip.session;

  session = await vaultSvc.addBonusAdjustment(session, {
    payrollMonth: '2026-08',
    name: 'Mid-Year Output Bonus',
    category: 'production',
    mode: 'percentage',
    fixedAmount: 0,
    percentageRate: 50,
    percentageBase: 'basic',
    customBaseAmount: 0,
    attendanceEligible: false,
    absenceReductionPercent: 0,
  });

  // In Sep 2026: basic = 2500 (annual = 30,000; 15% cap = 4,500). Prior bonuses = 1000 + 1000 = 2000.
  // Remaining 15% allowance = 2,500. Add Sep fixed bonus of GH₵3,000 -> 2,500 at 5% (125) + 500 excess pooled to PAYE!
  session = await vaultSvc.addBonusAdjustment(session, {
    payrollMonth: '2026-09',
    name: 'Quarterly Target Bonus',
    category: 'performance',
    mode: 'fixed',
    fixedAmount: 3000,
    percentageRate: 0,
    percentageBase: 'basic',
    customBaseAmount: 0,
    attendanceEligible: true,
    absenceReductionPercent: 0,
  });

  // 1 day casual (unpaid, 8h) + 2h unapproved missed-hours attendance deduction + 4h Saturday overtime confirmed
  session = await vaultSvc.addAttendanceOrLeave(session, {
    payrollMonth: '2026-09',
    date: '2026-09-12',
    kind: 'leave',
    leaveType: 'casual',
    durationHours: 8,
    approved: true,
    notes: 'Personal errand',
  });
  session = await vaultSvc.addAttendanceOrLeave(session, {
    payrollMonth: '2026-09',
    date: '2026-09-15',
    kind: 'attendance',
    attendanceType: 'missed_hours',
    durationHours: 2,
    approved: false,
    notes: 'Late arrival unexcused',
  });
  session = await vaultSvc.addOvertimeEntry(session, {
    payrollMonth: '2026-09',
    date: '2026-09-19',
    category: 'saturday',
    hoursWorked: 4,
    confirmed: true,
    notes: 'Stock audit',
  });

  // August calculation MUST preserve Act 1111 immutably even after September increment exists
  const augCalc = calculatePayrollForPeriod({
    payrollMonth: '2026-08',
    salaryHistory: session.vault.salaryHistory,
    employerConfig: session.vault.employerConfig,
    bonuses: session.vault.bonuses,
    payslips: session.vault.payslips,
  });
  assert.equal(augCalc.statutory.ruleSetId, 'gh-2024-act1111');
  assert.equal(augCalc.earnedBasicSalary, 2000);
  assert.equal(resolveStatutoryRuleSet(augCalc.period.endDateIso).id, 'gh-2024-act1111');

  // September calculation crosses 2026-09-01 (25 Aug – 24 Sep 2026) -> uses Act 1178 & prorates s1 (16d) + s2 (15d)
  const sepCalc = calculatePayrollForPeriod({
    payrollMonth: '2026-09',
    salaryHistory: session.vault.salaryHistory,
    employerConfig: session.vault.employerConfig,
    overtimeRecords: session.vault.overtimeRecords,
    attendanceRecords: session.vault.attendanceRecords,
    bonuses: session.vault.bonuses,
    payslips: session.vault.payslips,
  });
  assert.equal(sepCalc.statutory.ruleSetId, 'gh-2026-act1178');
  assert.equal(sepCalc.prorationSegments.length, 2);
  assert.ok(sepCalc.earnedBasicSalary > 2000 && sepCalc.earnedBasicSalary < 2500);
  assert.ok(sepCalc.unpaidLeaveDeduction > 0);
  assert.ok(sepCalc.overtimeEarnings > 0);
  assert.ok(sepCalc.statutory.bonusExcessPooledToPaye > 0); // excess above remaining 15% cap pooled to PAYE
  assert.equal(sepCalc.recurringDeductionsTotal, 50);
});

// =========================================================================
// 3. SECURITY AUDIT (DEVICE LIMITS, INTERRUPTED BACKUP RESTORE, KEY ROTATION)
// =========================================================================

test('Security audit: device limit, revocation, key rotation, and rollback on interrupted backup restore', async () => {
  const { privateKey, publicJwk } = await generateSigningKeyPair();
  const baseMs = Date.parse('2026-10-10T10:00:00Z');
  const payload: OfflineLicensePayload = {
    tokenId: 'TOK-SEC-01',
    accountId: 'acc-1',
    email: 'sec@salarypilot.gh',
    tier: 'pro',
    billingCycle: 'monthly',
    issuedAt: new Date(baseMs - 1000).toISOString(),
    expiresAt: new Date(baseMs + 30 * 86_400_000).toISOString(),
    offlineGraceDays: 7,
    maxDevices: 1,
  };
  const token = await signOfflineToken(payload, privateKey);

  // Altered payload must fail signature verification
  const tamperedPayload = toBase64Url(
    new TextEncoder().encode(JSON.stringify({ ...payload, tier: 'premium' }))
  );
  const alteredToken = `SPG1.${tamperedPayload}.${token.split('.')[2]}`;
  const alteredRes = await verifySignedOfflineLicense({
    token: alteredToken,
    accountId: 'acc-1',
    email: 'sec@salarypilot.gh',
    deviceId: 'dev-1',
    publicKeyJwk: publicJwk,
    nowMs: baseMs,
  });
  assert.equal(alteredRes.ok, false);
  assert.equal(alteredRes.status, 'invalid_signature');

  // Device limit enforcement when 2nd device attempts activation
  const deviceLimitRes = await verifySignedOfflineLicense({
    token,
    accountId: 'acc-1',
    email: 'sec@salarypilot.gh',
    deviceId: 'dev-2',
    registeredDeviceIds: ['dev-1'],
    publicKeyJwk: publicJwk,
    nowMs: baseMs,
  });
  assert.equal(deviceLimitRes.ok, false);
  assert.equal(deviceLimitRes.status, 'device_limit_exceeded');

  // Revoked token ID must be rejected
  const revokedRes = await verifySignedOfflineLicense({
    token,
    accountId: 'acc-1',
    email: 'sec@salarypilot.gh',
    deviceId: 'dev-1',
    revokedTokenIds: ['TOK-SEC-01'],
    publicKeyJwk: publicJwk,
    nowMs: baseMs,
  });
  assert.equal(revokedRes.ok, false);
  assert.equal(revokedRes.status, 'revoked');

  // Recovery key rotation invalidates previous recovery key
  const memDriver = new MemoryStorageDriver();
  const db = new SalaryPilotDatabase(memDriver);
  const auth = new AuthService(db);
  const reg = await auth.register({
    email: 'rotate@salarypilot.gh',
    password: 'Password123',
    fullName: 'Ama Serwaa',
  });
  const oldKey = reg.recoveryKey;
  const newKey = await auth.regenerateRecoveryKey(reg.session.accountId, reg.session.dekBytes);
  assert.notEqual(newKey, oldKey);
  await assert.rejects(
    () => auth.resetPasswordWithRecoveryKey('rotate@salarypilot.gh', oldKey, 'NewPass123'),
    /Recovery key is invalid/
  );
  const resetRes = await auth.resetPasswordWithRecoveryKey(
    'rotate@salarypilot.gh',
    newKey,
    'NewPass123'
  );
  assert.ok(resetRes.newRecoveryKey.startsWith('SPG-'));

  // Interrupted backup restoration atomicity (both existing account and fresh DB)
  const backupEnvelope = await auth.exportEncryptedBackup(reg.session.accountId);

  // Case A: Interrupted restore into fresh DB leaves zero orphaned account/license/vault
  const freshDriver = new MemoryStorageDriver();
  const failingFreshDriver = {
    driverName: freshDriver.driverName,
    init: () => freshDriver.init(),
    get: <T>(s: StorageStoreName, k: string) => freshDriver.get<T>(s, k),
    put: async <T>(s: StorageStoreName, k: string, v: T) => {
      if (s === 'financial_vault') throw new Error('Simulated disk write failure mid-restore');
      return freshDriver.put(s, k, v);
    },
    delete: (s: StorageStoreName, k: string) => freshDriver.delete(s, k),
    getAll: <T>(s: StorageStoreName) => freshDriver.getAll<T>(s),
    clearStore: (s: StorageStoreName) => freshDriver.clearStore(s),
  };
  const freshAuth = new AuthService(new SalaryPilotDatabase(failingFreshDriver));
  await assert.rejects(
    () => freshAuth.restoreEncryptedBackup(backupEnvelope, 'NewPass123'),
    /Simulated disk write failure/
  );
  assert.equal((await freshDriver.getAll('accounts')).length, 0);
  assert.equal((await freshDriver.getAll('licensing')).length, 0);
  assert.equal((await freshDriver.getAll('financial_vault')).length, 0);

  // Case B: Interrupted restore over existing account rolls back account credentials cleanly
  let failNextVaultWrite = true;
  const existingSnapBefore = await db.getAccountById(reg.session.accountId);
  const failingExistingDriver = {
    driverName: memDriver.driverName,
    init: () => memDriver.init(),
    get: <T>(s: StorageStoreName, k: string) => memDriver.get<T>(s, k),
    put: async <T>(s: StorageStoreName, k: string, v: T) => {
      if (s === 'financial_vault' && failNextVaultWrite) {
        failNextVaultWrite = false;
        throw new Error('Simulated write interruption');
      }
      return memDriver.put(s, k, v);
    },
    delete: (s: StorageStoreName, k: string) => memDriver.delete(s, k),
    getAll: <T>(s: StorageStoreName) => memDriver.getAll<T>(s),
    clearStore: (s: StorageStoreName) => memDriver.clearStore(s),
  };
  const guardedAuth = new AuthService(new SalaryPilotDatabase(failingExistingDriver));
  await assert.rejects(
    () => guardedAuth.restoreEncryptedBackup(backupEnvelope, 'NewPass123'),
    /Simulated write interruption/
  );
  const existingAfterRollback = await db.getAccountById(reg.session.accountId);
  assert.equal(existingAfterRollback?.updatedAt, existingSnapBefore?.updatedAt);
  const relogin = await auth.login('rotate@salarypilot.gh', 'NewPass123');
  assert.equal(relogin.vault.profile.fullName, 'Ama Serwaa');

  // Offline expired subscription keeps view/export/delete rights open without connectivity
  const subSvc = new SubscriptionService(db);
  await subSvc.activatePlan(reg.session.accountId, 'pro', 'monthly', { nowMs: baseMs });
  const expiredLic = await subSvc.refreshLicenseStatusFromClock(
    reg.session.accountId,
    baseMs + 45 * 86_400_000
  );
  const ent = evaluateEntitlements(expiredLic);
  assert.equal(expiredLic.status, 'expired');
  assert.equal(ent.dataRights.canViewFinancialData, true);
  assert.equal(ent.dataRights.canExportEncryptedBackup, true);
  assert.equal(ent.dataRights.canDeleteAccountData, true);
});

// =========================================================================
// 4. STORAGE & MIGRATION AUDIT (ROLLBACK, NO DUPLICATES, POST-MIGRATION RESTORE)
// =========================================================================

test('Storage migration audit: non-destructive rollback, zero duplicates on re-run, and post-migration backup restore', async () => {
  const sourceDriver = new MemoryStorageDriver();
  const sourceDb = new SalaryPilotDatabase(sourceDriver);
  const sourceAuth = new AuthService(sourceDb);

  const reg = await sourceAuth.register({
    email: 'migrate-audit@salarypilot.gh',
    password: 'StrongPassword1',
    fullName: 'Efua Mensah',
  });
  const backup = await sourceAuth.exportEncryptedBackup(reg.session.accountId);

  // 4a. Failed migration preserves pre-existing target records & leaves source untouched
  const executor = createInMemorySqliteExecutor();
  const sqliteDriver = new SqliteBridgeStorageDriver('capacitor-sqlite', executor);
  await sqliteDriver.init();
  await sqliteDriver.put('preferences', 'ui_preferences', {
    theme: 'dark',
    platformOverride: 'android',
    autoLockMinutes: 10,
  });

  const flakySqliteTarget = {
    driverName: sqliteDriver.driverName,
    init: () => sqliteDriver.init(),
    get: <T>(s: StorageStoreName, k: string) => sqliteDriver.get<T>(s, k),
    put: async <T>(s: StorageStoreName, k: string, v: T) => {
      if (s === 'financial_vault') {
        throw new Error('Simulated SQLite write error during migration');
      }
      return sqliteDriver.put(s, k, v);
    },
    delete: (s: StorageStoreName, k: string) => sqliteDriver.delete(s, k),
    getAll: <T>(s: StorageStoreName) => sqliteDriver.getAll<T>(s),
    clearStore: (s: StorageStoreName) => sqliteDriver.clearStore(s),
  };

  await assert.rejects(
    () => migrateStorageWithVerification(sourceDriver, flakySqliteTarget),
    /Simulated SQLite write error/
  );
  // Pre-existing target preference is preserved; partial accounts/licensing writes were rolled back
  const targetPrefsAfterFail = await sqliteDriver.get<{ theme: string }>(
    'preferences',
    'ui_preferences'
  );
  assert.equal(targetPrefsAfterFail?.theme, 'dark');
  assert.equal((await sqliteDriver.getAll('accounts')).length, 0);
  assert.equal((await sourceDriver.getAll('accounts')).length, 1);

  // 4b. Successful migration followed by idempotent second run creates zero duplicates
  const report1 = await migrateStorageWithVerification(sourceDriver, sqliteDriver);
  assert.equal(report1.verifiedIntegrity, true);
  assert.equal(report1.encryptedVaultRecordsVerified, 1);

  const report2 = await migrateStorageWithVerification(sourceDriver, sqliteDriver);
  assert.equal(report2.verifiedIntegrity, true);
  assert.equal((await sqliteDriver.getAll('accounts')).length, 1);
  assert.equal((await sqliteDriver.getAll<EncryptedVaultRecord>('financial_vault')).length, 1);

  // 4c. Backup restoration works seamlessly after migration onto SQLite driver
  const sqliteDb = new SalaryPilotDatabase(sqliteDriver);
  const sqliteAuth = new AuthService(sqliteDb);
  const restored = await sqliteAuth.restoreEncryptedBackup(backup, 'StrongPassword1');
  assert.equal(restored.vault.profile.fullName, 'Efua Mensah');
  const postRestoreLogin = await sqliteAuth.login('migrate-audit@salarypilot.gh', 'StrongPassword1');
  assert.equal(postRestoreLogin.accountId, restored.accountId);
});
