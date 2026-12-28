import assert from 'node:assert/strict';
import test from 'node:test';
import { AuthService, validateSafeAvatarDataUrl } from '../src/core/auth/authService';
import { formatGHS, getCurrentPayrollPeriod } from '../src/core/config/appConfig';
import {
  decryptJson,
  encryptJson,
  generateDek,
  hashSecret,
  unwrapDek,
  verifySecretHash,
  wrapDek,
} from '../src/core/crypto/vaultCrypto';
import { SalaryPilotDatabase, runMigrations } from '../src/core/db/database';
import { MemoryStorageDriver } from '../src/core/db/storageDriver';

test('Ghana Cedi formatter formats positive, negative, and zero values', () => {
  assert.equal(formatGHS(0), 'GH₵0.00');
  assert.equal(formatGHS(4250.5), 'GH₵4,250.50');
  assert.equal(formatGHS(-180), '-GH₵180.00');
});

test('Payroll period helper resolves 25th-to-24th cycle accurately', () => {
  // 10 December -> 25 Nov – 24 Dec
  const dec10 = getCurrentPayrollPeriod(new Date(2026, 11, 10));
  assert.equal(dec10.startDate.getFullYear(), 2026);
  assert.equal(dec10.startDate.getMonth(), 10);
  assert.equal(dec10.startDate.getDate(), 25);
  assert.equal(dec10.endDate.getFullYear(), 2026);
  assert.equal(dec10.endDate.getMonth(), 11);
  assert.equal(dec10.endDate.getDate(), 24);

  // 26 December -> 25 Dec 2026 – 24 Jan 2027
  const dec26 = getCurrentPayrollPeriod(new Date(2026, 11, 26));
  assert.equal(dec26.startDate.getFullYear(), 2026);
  assert.equal(dec26.startDate.getMonth(), 11);
  assert.equal(dec26.startDate.getDate(), 25);
  assert.equal(dec26.endDate.getFullYear(), 2027);
  assert.equal(dec26.endDate.getMonth(), 0);
  assert.equal(dec26.endDate.getDate(), 24);
});

test('Vault crypto: PBKDF2 hashing, AES-256-GCM encryption, and DEK wrapping', async () => {
  const cred = await hashSecret('StrongPass1', undefined, 10_000);
  assert.equal(await verifySecretHash('StrongPass1', cred.hash, cred.salt, 10_000), true);
  assert.equal(await verifySecretHash('WrongPass1', cred.hash, cred.salt, 10_000), false);

  const dek = generateDek();
  const payload = await encryptJson({ salary: 5200, currency: 'GHS' }, dek);
  const decrypted = await decryptJson<{ salary: number; currency: string }>(payload, dek);
  assert.deepEqual(decrypted, { salary: 5200, currency: 'GHS' });

  const wrongDek = generateDek();
  await assert.rejects(() => decryptJson(payload, wrongDek));

  const wrapped = await wrapDek(dek, 'WrapPass123', 10_000);
  const unwrapped = await unwrapDek(wrapped, 'WrapPass123');
  assert.deepEqual(unwrapped, dek);
  await assert.rejects(() => unwrapDek(wrapped, 'BadPass123'));
});

test('Database migrations are idempotent and separate accounts, licensing, and vault stores', async () => {
  const driver = new MemoryStorageDriver();
  const firstRun = await runMigrations(driver);
  const secondRun = await runMigrations(driver);
  assert.equal(firstRun.length, 1);
  assert.equal(secondRun.length, 1);
  assert.equal(firstRun[0].version, 1);

  const db = new SalaryPilotDatabase(driver);
  const prefs = await db.getUiPreferences();
  assert.equal(prefs.theme, 'system');
  assert.equal(prefs.platformOverride, 'auto');
});

test('AuthService lifecycle: register, email verify, login, PIN unlock, profile update, recovery, backup restore, and deletion', async () => {
  const driver = new MemoryStorageDriver();
  const db = new SalaryPilotDatabase(driver);
  const auth = new AuthService(db);

  // Registration validation
  await assert.rejects(() =>
    auth.register({
      email: 'invalid-email',
      password: 'Password1',
      fullName: 'Kwame Mensah',
    })
  );
  await assert.rejects(() =>
    auth.register({
      email: 'kwame@example.com',
      password: 'short',
      fullName: 'Kwame Mensah',
    })
  );

  const reg = await auth.register({
    email: 'Kwame.Mensah@Company.com.gh',
    password: 'Password123',
    fullName: 'Kwame Mensah',
    employeeId: 'EMP-009',
    department: 'Production',
    jobTitle: 'Line Operator',
    pin: '135790',
  });

  assert.equal(reg.session.email, 'kwame.mensah@company.com.gh');
  assert.equal(reg.session.emailVerified, false);
  assert.equal(reg.session.vault.profile.fullName, 'Kwame Mensah');

  // Verify encrypted vault does NOT store plaintext profile in raw store
  const rawVault = await db.getEncryptedVault(reg.session.accountId);
  assert.ok(rawVault);
  assert.equal(JSON.stringify(rawVault).includes('Kwame Mensah'), false);

  // Verify license is separated from financial vault
  const license = await db.getLicense(reg.session.accountId);
  assert.equal(license?.tier, 'basic');

  // Email verification
  await assert.rejects(() => auth.verifyEmail(reg.session.accountId, '000000'));
  const verifiedAccount = await auth.verifyEmail(
    reg.session.accountId,
    reg.verificationPreviewCode
  );
  assert.equal(verifiedAccount.emailVerified, true);

  // Login with password
  const loggedIn = await auth.login('kwame.mensah@company.com.gh', 'Password123');
  assert.equal(loggedIn.vault.profile.employeeId, 'EMP-009');

  // Update profile without creating new account
  const updatedSession = await auth.updateProfile(loggedIn, {
    jobTitle: 'Senior Production Operator',
    phone: '+233 24 555 0199',
  });
  assert.equal(updatedSession.vault.profile.jobTitle, 'Senior Production Operator');

  // Unlock with 6-digit PIN
  await assert.rejects(() => auth.unlockWithPin(reg.session.accountId, '999999'));
  const pinSession = await auth.unlockWithPin(reg.session.accountId, '135790');
  assert.equal(pinSession.vault.profile.jobTitle, 'Senior Production Operator');

  // Export encrypted backup
  const backup = await auth.exportEncryptedBackup(reg.session.accountId);
  assert.equal(backup.format, 'salarypilot-ghana-vault-v1');
  assert.equal(JSON.stringify(backup).includes('Senior Production Operator'), false);

  // Password reset via Recovery Key preserves encrypted profile
  const resetRes = await auth.resetPasswordWithRecoveryKey(
    'kwame.mensah@company.com.gh',
    reg.recoveryKey,
    'NewPassword99'
  );
  assert.notEqual(resetRes.newRecoveryKey, reg.recoveryKey);

  // Old password no longer works; new password decrypts updated profile
  await assert.rejects(() => auth.login('kwame.mensah@company.com.gh', 'Password123'));
  const afterResetSession = await auth.login('kwame.mensah@company.com.gh', 'NewPassword99');
  assert.equal(afterResetSession.vault.profile.jobTitle, 'Senior Production Operator');

  // Restore encrypted backup into a completely clean database
  const freshDb = new SalaryPilotDatabase(new MemoryStorageDriver());
  const freshAuth = new AuthService(freshDb);
  const restored = await freshAuth.restoreEncryptedBackup(backup, 'Password123');
  assert.equal(restored.vault.profile.phone, '+233 24 555 0199');

  // Avatar validation rejects unsafe or non-image data URLs
  assert.throws(() => validateSafeAvatarDataUrl('javascript:alert(1)'));
  assert.throws(() => validateSafeAvatarDataUrl('data:text/html;base64,PGh0bWw+'));

  // Account deletion removes account, license, and vault
  await assert.rejects(() => auth.deleteAccount(reg.session.accountId, 'WrongPass1'));
  await auth.deleteAccount(reg.session.accountId, 'NewPassword99');
  assert.equal(await db.getAccountById(reg.session.accountId), null);
  assert.equal(await db.getLicense(reg.session.accountId), null);
  assert.equal(await db.getEncryptedVault(reg.session.accountId), null);
});
