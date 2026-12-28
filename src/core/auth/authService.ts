import { APP_CONFIG } from '../config/appConfig';
import {
  decryptJson,
  encryptJson,
  generateDek,
  generateRecoveryKey,
  generateSixDigitCode,
  hashSecret,
  randomId,
  unwrapDek,
  verifySecretHash,
  wrapDek,
} from '../crypto/vaultCrypto';
import { SalaryPilotDatabase, appDatabase } from '../db/database';
import type {
  AccountRecord,
  EmployeeProfile,
  EncryptedBackupEnvelope,
  FinancialVaultData,
  LicenseRecord,
  UnlockedSession,
} from '../types/domain';

export interface RegisterAccountInput {
  email: string;
  password: string;
  fullName: string;
  phone?: string;
  employeeId?: string;
  department?: string;
  jobTitle?: string;
  employmentCategory?: string;
  pin?: string;
}

export interface RegisterAccountResult {
  session: UnlockedSession;
  recoveryKey: string;
  verificationPreviewCode: string;
}

export function validateEmail(email: string): string {
  const trimmed = email.trim().toLowerCase();
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(trimmed)) {
    throw new Error('Enter a valid email address.');
  }
  return trimmed;
}

export function validatePasswordStrength(password: string): void {
  if (password.length < 8) {
    throw new Error('Password must be at least 8 characters long.');
  }
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    throw new Error('Password must contain at least one letter and one number.');
  }
}

export function validateSixDigitPin(pin: string): void {
  if (!/^\d{6}$/.test(pin)) {
    throw new Error('Application PIN must be exactly 6 numeric digits.');
  }
}

export function validateSafeAvatarDataUrl(dataUrl: string | null): string | null {
  if (!dataUrl) return null;
  if (!/^data:image\/(png|jpeg|jpg|webp);base64,[A-Za-z0-9+/=]+$/.test(dataUrl)) {
    throw new Error('Invalid profile image format. Please upload a PNG, JPEG, or WebP image.');
  }
  if (dataUrl.length > 600_000) {
    throw new Error('Profile image is too large. Please choose an image under 400 KB.');
  }
  return dataUrl;
}

export class AuthService {
  private readonly db: SalaryPilotDatabase;

  constructor(db: SalaryPilotDatabase = appDatabase) {
    this.db = db;
  }

  async hasAnyAccount(): Promise<boolean> {
    const accounts = await this.db.listAccounts();
    return accounts.length > 0;
  }

  async listAccountSummaries(): Promise<
    Array<{ id: string; email: string; emailVerified: boolean; pinEnabled: boolean; biometricEnabled: boolean }>
  > {
    const accounts = await this.db.listAccounts();
    return accounts.map((a) => ({
      id: a.id,
      email: a.email,
      emailVerified: a.emailVerified,
      pinEnabled: a.pinEnabled,
      biometricEnabled: a.biometricEnabled,
    }));
  }

  async register(input: RegisterAccountInput): Promise<RegisterAccountResult> {
    const email = validateEmail(input.email);
    validatePasswordStrength(input.password);
    const fullName = input.fullName.trim();
    if (fullName.length < 2) {
      throw new Error('Please enter your full name.');
    }
    if (input.pin) {
      validateSixDigitPin(input.pin);
    }

    const existing = await this.db.getAccountByEmail(email);
    if (existing) {
      throw new Error('An account with this email already exists on this device.');
    }

    const now = new Date().toISOString();
    const accountId = randomId();
    const dek = generateDek();
    const recoveryKey = generateRecoveryKey();
    const verificationCode = generateSixDigitCode();

    const [
      passwordCred,
      recoveryCred,
      verificationCred,
      wrappedByPassword,
      wrappedByRecovery,
      wrappedByPin,
      pinCred,
    ] = await Promise.all([
      hashSecret(input.password),
      hashSecret(recoveryKey),
      hashSecret(verificationCode, undefined, 50_000),
      wrapDek(dek, input.password),
      wrapDek(dek, recoveryKey),
      input.pin ? wrapDek(dek, input.pin) : Promise.resolve(null),
      input.pin ? hashSecret(input.pin) : Promise.resolve(null),
    ]);

    const account: AccountRecord = {
      id: accountId,
      email,
      emailVerified: false,
      verificationCodeHash: verificationCred.hash,
      verificationCodeSalt: verificationCred.salt,
      verificationExpiresAt: Date.now() + APP_CONFIG.verificationCodeTtlMs,
      passwordHash: passwordCred.hash,
      passwordSalt: passwordCred.salt,
      passwordIterations: passwordCred.iterations,
      pinEnabled: Boolean(input.pin),
      pinHash: pinCred ? pinCred.hash : null,
      pinSalt: pinCred ? pinCred.salt : null,
      pinFailedAttempts: 0,
      pinLockedUntil: null,
      biometricEnabled: false,
      biometricCredentialId: null,
      wrappedDekByPassword: wrappedByPassword,
      wrappedDekByPin: wrappedByPin,
      wrappedDekByRecovery: wrappedByRecovery,
      recoveryKeyHash: recoveryCred.hash,
      recoveryKeySalt: recoveryCred.salt,
      loginFailedAttempts: 0,
      loginLockedUntil: null,
      createdAt: now,
      updatedAt: now,
      lastLoginAt: now,
    };

    const license: LicenseRecord = {
      accountId,
      tier: 'basic',
      billingCycle: 'monthly',
      status: 'active',
      currency: 'GHS',
      startedAt: now,
      expiresAt: null,
      graceEndsAt: null,
      trialEndsAt: null,
      cancelledAt: null,
      offlineToken: null,
      registeredDevices: [],
      history: [
        {
          id: randomId(),
          timestamp: now,
          action: 'activated',
          toTier: 'basic',
          billingCycle: 'monthly',
          notes: 'Initialized Basic free tier on account registration.',
        },
      ],
      updatedAt: now,
    };

    const initialVault: FinancialVaultData = {
      schemaVersion: 1,
      profile: {
        accountId,
        fullName,
        phone: (input.phone ?? '').trim(),
        employeeId: (input.employeeId ?? '').trim(),
        department: (input.department ?? '').trim(),
        jobTitle: (input.jobTitle ?? '').trim(),
        employmentCategory: (input.employmentCategory ?? 'Permanent Staff').trim(),
        avatarDataUrl: null,
        updatedAt: now,
      },
      employerConfig: {
        employerName: 'Default Employer Configuration',
        payrollPeriodStartDay: APP_CONFIG.defaultPayrollStartDay,
        payrollPeriodEndDay: APP_CONFIG.defaultPayrollEndDay,
        standardDailyHours: APP_CONFIG.defaultStandardDailyHours,
      },
      salaryHistory: [],
      payslips: [],
      attendanceRecords: [],
      overtimeRecords: [],
      bonuses: [],
      deductions: [],
      forecastSnapshots: [],
      lastUpdatedAt: now,
      targets: {
        minimumNetTarget: null,
        desiredNetTarget: null,
      },
    };

    const encryptedPayload = await encryptJson(initialVault, dek);

    await this.db.saveAccount(account);
    await this.db.saveLicense(license);
    await this.db.saveEncryptedVault({
      accountId,
      schemaVersion: initialVault.schemaVersion,
      payload: encryptedPayload,
      updatedAt: now,
    });

    return {
      session: {
        accountId,
        email,
        emailVerified: false,
        dekBytes: dek,
        vault: initialVault,
        license,
        isLocked: false,
        unlockedAt: Date.now(),
      },
      recoveryKey,
      verificationPreviewCode: verificationCode,
    };
  }

  async login(emailRaw: string, password: string): Promise<UnlockedSession> {
    const email = validateEmail(emailRaw);
    const account = await this.db.getAccountByEmail(email);
    if (!account) {
      throw new Error('Invalid email or password.');
    }

    if (account.loginLockedUntil && Date.now() < account.loginLockedUntil) {
      const waitSec = Math.ceil((account.loginLockedUntil - Date.now()) / 1000);
      throw new Error(`Too many failed sign-in attempts. Try again in ${waitSec}s.`);
    }

    const valid = await verifySecretHash(
      password,
      account.passwordHash,
      account.passwordSalt,
      account.passwordIterations
    );

    if (!valid) {
      const nextAttempts = account.loginFailedAttempts + 1;
      const shouldLock = nextAttempts >= APP_CONFIG.maxLoginAttempts;
      account.loginFailedAttempts = shouldLock ? 0 : nextAttempts;
      account.loginLockedUntil = shouldLock ? Date.now() + APP_CONFIG.loginLockoutMs : null;
      account.updatedAt = new Date().toISOString();
      await this.db.saveAccount(account);
      throw new Error(
        shouldLock
          ? 'Too many failed sign-in attempts. Sign-in is temporarily locked for 60 seconds.'
          : 'Invalid email or password.'
      );
    }

    const dek = await unwrapDek(account.wrappedDekByPassword, password);
    const encryptedVault = await this.db.getEncryptedVault(account.id);
    if (!encryptedVault) {
      throw new Error('Encrypted vault record could not be located for this account.');
    }

    const vault = await decryptJson<FinancialVaultData>(encryptedVault.payload, dek);
    const license = (await this.db.getLicense(account.id)) ?? {
      accountId: account.id,
      tier: 'basic',
      billingCycle: 'monthly',
      status: 'active',
      updatedAt: new Date().toISOString(),
    };

    account.loginFailedAttempts = 0;
    account.loginLockedUntil = null;
    account.lastLoginAt = new Date().toISOString();
    account.updatedAt = account.lastLoginAt;
    await this.db.saveAccount(account);

    return {
      accountId: account.id,
      email: account.email,
      emailVerified: account.emailVerified,
      dekBytes: dek,
      vault,
      license,
      isLocked: false,
      unlockedAt: Date.now(),
    };
  }

  async resendVerificationCode(accountId: string): Promise<string> {
    const account = await this.db.getAccountById(accountId);
    if (!account) {
      throw new Error('Account not found.');
    }
    const code = generateSixDigitCode();
    const cred = await hashSecret(code, undefined, 50_000);
    account.verificationCodeHash = cred.hash;
    account.verificationCodeSalt = cred.salt;
    account.verificationExpiresAt = Date.now() + APP_CONFIG.verificationCodeTtlMs;
    account.updatedAt = new Date().toISOString();
    await this.db.saveAccount(account);
    return code;
  }

  async verifyEmail(accountId: string, code: string): Promise<AccountRecord> {
    const account = await this.db.getAccountById(accountId);
    if (!account) {
      throw new Error('Account not found.');
    }
    if (account.emailVerified) {
      return account;
    }
    if (
      !account.verificationCodeHash ||
      !account.verificationCodeSalt ||
      !account.verificationExpiresAt
    ) {
      throw new Error('No active verification code found. Request a new code.');
    }
    if (Date.now() > account.verificationExpiresAt) {
      throw new Error('Verification code expired. Please request a new verification code.');
    }
    const cleaned = code.trim();
    const ok = await verifySecretHash(
      cleaned,
      account.verificationCodeHash,
      account.verificationCodeSalt,
      50_000
    );
    if (!ok) {
      throw new Error('Incorrect verification code. Check the 6-digit code and try again.');
    }

    account.emailVerified = true;
    account.verificationCodeHash = null;
    account.verificationCodeSalt = null;
    account.verificationExpiresAt = null;
    account.updatedAt = new Date().toISOString();
    await this.db.saveAccount(account);
    return account;
  }

  async resetPasswordWithRecoveryKey(
    emailRaw: string,
    recoveryKeyRaw: string,
    newPassword: string
  ): Promise<{ newRecoveryKey: string }> {
    const email = validateEmail(emailRaw);
    validatePasswordStrength(newPassword);
    const recoveryKey = recoveryKeyRaw.trim().toUpperCase();

    const account = await this.db.getAccountByEmail(email);
    if (!account) {
      throw new Error('No account matches that email address.');
    }

    const ok = await verifySecretHash(
      recoveryKey,
      account.recoveryKeyHash,
      account.recoveryKeySalt,
      APP_CONFIG.pbkdf2Iterations
    );
    if (!ok) {
      throw new Error('Recovery key is invalid. Double-check all characters.');
    }

    // Unwrap DEK using recovery key, then re-wrap with new password and a fresh recovery key
    const dek = await unwrapDek(account.wrappedDekByRecovery, recoveryKey);
    const nextRecoveryKey = generateRecoveryKey();

    const [passwordCred, wrappedByPassword, recoveryCred, wrappedByRecovery] = await Promise.all([
      hashSecret(newPassword),
      wrapDek(dek, newPassword),
      hashSecret(nextRecoveryKey),
      wrapDek(dek, nextRecoveryKey),
    ]);

    account.passwordHash = passwordCred.hash;
    account.passwordSalt = passwordCred.salt;
    account.passwordIterations = passwordCred.iterations;
    account.wrappedDekByPassword = wrappedByPassword;
    account.recoveryKeyHash = recoveryCred.hash;
    account.recoveryKeySalt = recoveryCred.salt;
    account.wrappedDekByRecovery = wrappedByRecovery;
    account.loginFailedAttempts = 0;
    account.loginLockedUntil = null;
    account.updatedAt = new Date().toISOString();

    await this.db.saveAccount(account);
    return { newRecoveryKey: nextRecoveryKey };
  }

  async changePassword(
    accountId: string,
    currentPassword: string,
    newPassword: string
  ): Promise<void> {
    validatePasswordStrength(newPassword);
    const account = await this.db.getAccountById(accountId);
    if (!account) throw new Error('Account not found.');

    const ok = await verifySecretHash(
      currentPassword,
      account.passwordHash,
      account.passwordSalt,
      account.passwordIterations
    );
    if (!ok) {
      throw new Error('Current password is incorrect.');
    }

    const dek = await unwrapDek(account.wrappedDekByPassword, currentPassword);
    const [cred, wrapped] = await Promise.all([
      hashSecret(newPassword),
      wrapDek(dek, newPassword),
    ]);

    account.passwordHash = cred.hash;
    account.passwordSalt = cred.salt;
    account.passwordIterations = cred.iterations;
    account.wrappedDekByPassword = wrapped;
    account.updatedAt = new Date().toISOString();
    await this.db.saveAccount(account);
  }

  async configurePin(accountId: string, pin: string, dekBytes: Uint8Array): Promise<AccountRecord> {
    validateSixDigitPin(pin);
    const account = await this.db.getAccountById(accountId);
    if (!account) throw new Error('Account not found.');

    const [pinCred, wrappedByPin] = await Promise.all([
      hashSecret(pin),
      wrapDek(dekBytes, pin),
    ]);

    account.pinEnabled = true;
    account.pinHash = pinCred.hash;
    account.pinSalt = pinCred.salt;
    account.wrappedDekByPin = wrappedByPin;
    account.pinFailedAttempts = 0;
    account.pinLockedUntil = null;
    account.updatedAt = new Date().toISOString();
    await this.db.saveAccount(account);
    return account;
  }

  async disablePin(accountId: string): Promise<AccountRecord> {
    const account = await this.db.getAccountById(accountId);
    if (!account) throw new Error('Account not found.');

    account.pinEnabled = false;
    account.pinHash = null;
    account.pinSalt = null;
    account.wrappedDekByPin = null;
    account.pinFailedAttempts = 0;
    account.pinLockedUntil = null;
    account.updatedAt = new Date().toISOString();
    await this.db.saveAccount(account);
    return account;
  }

  async unlockWithPin(accountId: string, pin: string): Promise<UnlockedSession> {
    validateSixDigitPin(pin);
    const account = await this.db.getAccountById(accountId);
    if (!account || !account.pinEnabled || !account.pinHash || !account.pinSalt || !account.wrappedDekByPin) {
      throw new Error('Six-digit PIN unlock is not enabled for this account.');
    }

    if (account.pinLockedUntil && Date.now() < account.pinLockedUntil) {
      const waitSec = Math.ceil((account.pinLockedUntil - Date.now()) / 1000);
      throw new Error(`PIN entry temporarily locked. Wait ${waitSec}s or sign in with your password.`);
    }

    const ok = await verifySecretHash(pin, account.pinHash, account.pinSalt, APP_CONFIG.pbkdf2Iterations);
    if (!ok) {
      const nextAttempts = account.pinFailedAttempts + 1;
      const shouldLock = nextAttempts >= APP_CONFIG.maxPinAttempts;
      account.pinFailedAttempts = shouldLock ? 0 : nextAttempts;
      account.pinLockedUntil = shouldLock ? Date.now() + APP_CONFIG.pinLockoutMs : null;
      account.updatedAt = new Date().toISOString();
      await this.db.saveAccount(account);
      throw new Error(
        shouldLock
          ? 'Too many incorrect PIN attempts. PIN unlock locked for 60 seconds.'
          : `Incorrect 6-digit PIN. ${APP_CONFIG.maxPinAttempts - nextAttempts} attempts remaining.`
      );
    }

    const dek = await unwrapDek(account.wrappedDekByPin, pin);
    const encryptedVault = await this.db.getEncryptedVault(account.id);
    if (!encryptedVault) {
      throw new Error('Encrypted vault record not found.');
    }
    const vault = await decryptJson<FinancialVaultData>(encryptedVault.payload, dek);
    const license = (await this.db.getLicense(account.id)) ?? {
      accountId: account.id,
      tier: 'basic',
      billingCycle: 'monthly',
      status: 'active',
      updatedAt: new Date().toISOString(),
    };

    account.pinFailedAttempts = 0;
    account.pinLockedUntil = null;
    account.updatedAt = new Date().toISOString();
    await this.db.saveAccount(account);

    return {
      accountId: account.id,
      email: account.email,
      emailVerified: account.emailVerified,
      dekBytes: dek,
      vault,
      license,
      isLocked: false,
      unlockedAt: Date.now(),
    };
  }

  async setBiometricCredential(
    accountId: string,
    enabled: boolean,
    credentialId: string | null
  ): Promise<AccountRecord> {
    const account = await this.db.getAccountById(accountId);
    if (!account) throw new Error('Account not found.');
    account.biometricEnabled = enabled;
    account.biometricCredentialId = enabled ? credentialId : null;
    account.updatedAt = new Date().toISOString();
    await this.db.saveAccount(account);
    return account;
  }

  async updateProfile(
    session: UnlockedSession,
    updates: Partial<Omit<EmployeeProfile, 'accountId' | 'updatedAt'>>
  ): Promise<UnlockedSession> {
    const nextAvatar =
      updates.avatarDataUrl !== undefined
        ? validateSafeAvatarDataUrl(updates.avatarDataUrl)
        : session.vault.profile.avatarDataUrl;

    const fullName =
      updates.fullName !== undefined ? updates.fullName.trim() : session.vault.profile.fullName;
    if (fullName.length < 2) {
      throw new Error('Full name must be at least 2 characters.');
    }

    const now = new Date().toISOString();
    const nextVault: FinancialVaultData = {
      ...session.vault,
      profile: {
        ...session.vault.profile,
        ...updates,
        fullName,
        phone: (updates.phone ?? session.vault.profile.phone).trim(),
        employeeId: (updates.employeeId ?? session.vault.profile.employeeId).trim(),
        department: (updates.department ?? session.vault.profile.department).trim(),
        jobTitle: (updates.jobTitle ?? session.vault.profile.jobTitle).trim(),
        employmentCategory: (
          updates.employmentCategory ?? session.vault.profile.employmentCategory
        ).trim(),
        avatarDataUrl: nextAvatar,
        updatedAt: now,
      },
    };

    const encrypted = await encryptJson(nextVault, session.dekBytes);
    await this.db.saveEncryptedVault({
      accountId: session.accountId,
      schemaVersion: nextVault.schemaVersion,
      payload: encrypted,
      updatedAt: now,
    });

    return {
      ...session,
      vault: nextVault,
    };
  }

  async regenerateRecoveryKey(
    accountId: string,
    dekBytes: Uint8Array
  ): Promise<string> {
    const account = await this.db.getAccountById(accountId);
    if (!account) throw new Error('Account not found.');
    const nextRecoveryKey = generateRecoveryKey();
    const [recoveryCred, wrappedByRecovery] = await Promise.all([
      hashSecret(nextRecoveryKey),
      wrapDek(dekBytes, nextRecoveryKey),
    ]);
    account.recoveryKeyHash = recoveryCred.hash;
    account.recoveryKeySalt = recoveryCred.salt;
    account.wrappedDekByRecovery = wrappedByRecovery;
    account.updatedAt = new Date().toISOString();
    await this.db.saveAccount(account);
    return nextRecoveryKey;
  }

  async exportEncryptedBackup(accountId: string): Promise<EncryptedBackupEnvelope> {
    const account = await this.db.getAccountById(accountId);
    const encryptedVault = await this.db.getEncryptedVault(accountId);
    if (!account || !encryptedVault) {
      throw new Error('Account or encrypted vault could not be found.');
    }
    return {
      format: 'salarypilot-ghana-vault-v1',
      exportedAt: new Date().toISOString(),
      accountMeta: {
        email: account.email,
        createdAt: account.createdAt,
      },
      wrappedDekByPassword: account.wrappedDekByPassword,
      wrappedDekByRecovery: account.wrappedDekByRecovery,
      encryptedVault,
    };
  }

  async restoreEncryptedBackup(
    envelope: EncryptedBackupEnvelope,
    password: string
  ): Promise<UnlockedSession> {
    if (!envelope || typeof envelope !== 'object' || envelope.format !== 'salarypilot-ghana-vault-v1') {
      throw new Error('Unsupported or malformed backup file format.');
    }
    if (
      !envelope.wrappedDekByPassword ||
      envelope.wrappedDekByPassword.algorithm !== 'AES-GCM' ||
      typeof envelope.wrappedDekByPassword.iv !== 'string' ||
      typeof envelope.wrappedDekByPassword.ciphertext !== 'string' ||
      typeof envelope.wrappedDekByPassword.salt !== 'string' ||
      typeof envelope.wrappedDekByPassword.iterations !== 'number' ||
      !envelope.encryptedVault?.payload ||
      envelope.encryptedVault.payload.algorithm !== 'AES-GCM' ||
      typeof envelope.encryptedVault.payload.iv !== 'string' ||
      typeof envelope.encryptedVault.payload.ciphertext !== 'string'
    ) {
      throw new Error('Encrypted backup file is missing required cryptographic envelope fields.');
    }
    if (!envelope.accountMeta?.email) {
      throw new Error('Encrypted backup metadata is missing account email.');
    }

    validatePasswordStrength(password);
    const email = validateEmail(envelope.accountMeta.email);

    let dek: Uint8Array;
    try {
      dek = await unwrapDek(envelope.wrappedDekByPassword, password);
    } catch {
      throw new Error('Incorrect password or corrupted key wrapper in encrypted backup file.');
    }

    let vault: FinancialVaultData;
    try {
      vault = await decryptJson<FinancialVaultData>(envelope.encryptedVault.payload, dek);
    } catch {
      dek.fill(0);
      throw new Error('Encrypted backup payload failed integrity verification or appears tampered.');
    }

    if (
      !vault ||
      typeof vault !== 'object' ||
      !vault.profile ||
      typeof vault.profile.fullName !== 'string' ||
      !Array.isArray(vault.salaryHistory) ||
      !Array.isArray(vault.payslips)
    ) {
      dek.fill(0);
      throw new Error('Decrypted backup payload is structurally invalid and was rejected.');
    }

    const existingAccount = await this.db.getAccountByEmail(email);
    const now = new Date().toISOString();
    const passwordCred = await hashSecret(password);

    let account: AccountRecord;
    let isNewAccount = false;

    if (!existingAccount) {
      isNewAccount = true;
      const recoveryKey = generateRecoveryKey();
      const [recoveryCred, wrappedByRecovery] = await Promise.all([
        hashSecret(recoveryKey),
        wrapDek(dek, recoveryKey),
      ]);
      const accountId = vault.profile.accountId || randomId();
      account = {
        id: accountId,
        email,
        emailVerified: true,
        verificationCodeHash: null,
        verificationCodeSalt: null,
        verificationExpiresAt: null,
        passwordHash: passwordCred.hash,
        passwordSalt: passwordCred.salt,
        passwordIterations: passwordCred.iterations,
        pinEnabled: false,
        pinHash: null,
        pinSalt: null,
        pinFailedAttempts: 0,
        pinLockedUntil: null,
        biometricEnabled: false,
        biometricCredentialId: null,
        wrappedDekByPassword: envelope.wrappedDekByPassword,
        wrappedDekByPin: null,
        wrappedDekByRecovery: wrappedByRecovery,
        recoveryKeyHash: recoveryCred.hash,
        recoveryKeySalt: recoveryCred.salt,
        loginFailedAttempts: 0,
        loginLockedUntil: null,
        createdAt: envelope.accountMeta.createdAt || now,
        updatedAt: now,
        lastLoginAt: now,
      };
    } else {
      account = {
        ...existingAccount,
        passwordHash: passwordCred.hash,
        passwordSalt: passwordCred.salt,
        passwordIterations: passwordCred.iterations,
        wrappedDekByPassword: envelope.wrappedDekByPassword,
        wrappedDekByRecovery: envelope.wrappedDekByRecovery ?? existingAccount.wrappedDekByRecovery,
        updatedAt: now,
      };
    }

    const restoredVault: FinancialVaultData = {
      ...vault,
      profile: {
        ...vault.profile,
        accountId: account.id,
      },
    };
    const reEncrypted = await encryptJson(restoredVault, dek);

    const prevAccountSnapshot = existingAccount ? structuredClone(existingAccount) : null;
    const prevVaultSnapshot = existingAccount
      ? await this.db.getEncryptedVault(existingAccount.id)
      : null;
    const existingLicense = await this.db.getLicense(account.id);

    try {
      await this.db.saveAccount(account);
      if (!existingLicense) {
        await this.db.saveLicense({
          accountId: account.id,
          tier: 'basic',
          billingCycle: 'monthly',
          status: 'active',
          currency: 'GHS',
          startedAt: now,
          updatedAt: now,
        });
      }
      await this.db.saveEncryptedVault({
        accountId: account.id,
        schemaVersion: restoredVault.schemaVersion,
        payload: reEncrypted,
        updatedAt: now,
      });
    } catch (err) {
      // Roll back partial writes so interrupted restore never leaves corrupted account/vault state
      try {
        if (isNewAccount) {
          await this.db.deleteAccount(account.id);
        } else if (prevAccountSnapshot) {
          await this.db.saveAccount(prevAccountSnapshot);
          if (prevVaultSnapshot) {
            await this.db.saveEncryptedVault(prevVaultSnapshot);
          }
        }
      } catch {
        // Best-effort rollback
      }
      dek.fill(0);
      throw err;
    }

    const license = (await this.db.getLicense(account.id)) ?? {
      accountId: account.id,
      tier: 'basic',
      billingCycle: 'monthly',
      status: 'active',
      updatedAt: now,
    };

    return {
      accountId: account.id,
      email: account.email,
      emailVerified: account.emailVerified,
      dekBytes: dek,
      vault: restoredVault,
      license,
      isLocked: false,
      unlockedAt: Date.now(),
    };
  }

  async deleteAccount(accountId: string, password: string): Promise<void> {
    const account = await this.db.getAccountById(accountId);
    if (!account) throw new Error('Account not found.');

    const ok = await verifySecretHash(
      password,
      account.passwordHash,
      account.passwordSalt,
      account.passwordIterations
    );
    if (!ok) {
      throw new Error('Password confirmation is incorrect.');
    }

    await this.db.deleteAccount(accountId);
  }

  async getAccountSecuritySummary(accountId: string): Promise<{
    emailVerified: boolean;
    pinEnabled: boolean;
    biometricEnabled: boolean;
    biometricCredentialId: string | null;
    lastLoginAt: string | null;
    createdAt: string;
  }> {
    const account = await this.db.getAccountById(accountId);
    if (!account) throw new Error('Account not found.');
    return {
      emailVerified: account.emailVerified,
      pinEnabled: account.pinEnabled,
      biometricEnabled: account.biometricEnabled,
      biometricCredentialId: account.biometricCredentialId,
      lastLoginAt: account.lastLoginAt,
      createdAt: account.createdAt,
    };
  }
}

export const authService = new AuthService();
