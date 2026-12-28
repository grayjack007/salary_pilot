import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  KeyRound,
  Lock,
  MailCheck,
  Monitor,
  Moon,
  ShieldCheck,
  Sun,
  Upload,
} from 'lucide-react';
import { authService } from '../../core/auth/authService';
import type {
  EncryptedBackupEnvelope,
  PlatformPersonality,
  ThemePreference,
  UnlockedSession,
} from '../../core/types/domain';
import { Button, PinCodePad, SurfaceCard, TextInput } from '../../components/ui/Primitives';

type AuthTab = 'login' | 'register' | 'recover' | 'restore';

interface AuthScreenProps {
  theme: ThemePreference;
  onChangeTheme: (theme: ThemePreference) => void;
  platform: PlatformPersonality;
  onAuthenticated: (session: UnlockedSession) => void;
  onSwitchToPinUnlock?: () => void;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  theme,
  onChangeTheme,
  platform,
  onAuthenticated,
  onSwitchToPinUnlock,
}) => {
  const [tab, setTab] = useState<AuthTab>('login');
  const [existingAccounts, setExistingAccounts] = useState<
    Array<{ id: string; email: string; pinEnabled: boolean }>
  >([]);

  // Login state
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  // Register state
  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regEmployeeId, setRegEmployeeId] = useState('');
  const [regDepartment, setRegDepartment] = useState('');
  const [regJobTitle, setRegJobTitle] = useState('');
  const [regPin, setRegPin] = useState('');

  // Post-registration onboarding (Recovery Key + Email Verification)
  const [pendingSession, setPendingSession] = useState<UnlockedSession | null>(null);
  const [recoveryKey, setRecoveryKey] = useState<string | null>(null);
  const [recoveryConfirmed, setRecoveryConfirmed] = useState(false);
  const [copiedRecovery, setCopiedRecovery] = useState(false);
  const [verificationPreviewCode, setVerificationPreviewCode] = useState<string | null>(null);
  const [verificationInput, setVerificationInput] = useState('');

  // Recovery state
  const [recEmail, setRecEmail] = useState('');
  const [recKey, setRecKey] = useState('');
  const [recNewPassword, setRecNewPassword] = useState('');
  const [newRecoveryKeyAfterReset, setNewRecoveryKeyAfterReset] = useState<string | null>(null);

  // Restore backup state
  const [backupFileName, setBackupFileName] = useState('');
  const [backupEnvelope, setBackupEnvelope] = useState<EncryptedBackupEnvelope | null>(null);
  const [backupPassword, setBackupPassword] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    authService.listAccountSummaries().then((list) => {
      setExistingAccounts(list);
      if (list.length === 0) {
        setTab('register');
      } else if (list[0]) {
        setLoginEmail(list[0].email);
      }
    });
  }, []);

  const clearFeedback = () => {
    setError(null);
    setNotice(null);
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    setBusy(true);
    try {
      const session = await authService.login(loginEmail, loginPassword);
      onAuthenticated(session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setBusy(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    setBusy(true);
    try {
      const result = await authService.register({
        email: regEmail,
        password: regPassword,
        fullName: regName,
        employeeId: regEmployeeId,
        department: regDepartment,
        jobTitle: regJobTitle,
        pin: regPin.trim() ? regPin.trim() : undefined,
      });
      setPendingSession(result.session);
      setRecoveryKey(result.recoveryKey);
      setVerificationPreviewCode(result.verificationPreviewCode);
      setRecoveryConfirmed(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create account.');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyAndContinue = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pendingSession) return;
    clearFeedback();
    if (!recoveryConfirmed) {
      setError('Please confirm that you have saved your recovery key before continuing.');
      return;
    }
    setBusy(true);
    try {
      if (verificationInput.trim()) {
        await authService.verifyEmail(pendingSession.accountId, verificationInput);
        onAuthenticated({
          ...pendingSession,
          emailVerified: true,
        });
      } else {
        onAuthenticated(pendingSession);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleResendCode = async () => {
    if (!pendingSession) return;
    clearFeedback();
    try {
      const nextCode = await authService.resendVerificationCode(pendingSession.accountId);
      setVerificationPreviewCode(nextCode);
      setNotice('A new 6-digit verification code has been generated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate verification code.');
    }
  };

  const handleRecover = async (e: React.FormEvent) => {
    e.preventDefault();
    clearFeedback();
    setBusy(true);
    try {
      const res = await authService.resetPasswordWithRecoveryKey(
        recEmail,
        recKey,
        recNewPassword
      );
      setNewRecoveryKeyAfterReset(res.newRecoveryKey);
      setNotice('Password updated and encrypted vault re-keyed. Save your new recovery key.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Password recovery failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleBackupFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    clearFeedback();
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as EncryptedBackupEnvelope;
      if (parsed.format !== 'salarypilot-ghana-vault-v1') {
        throw new Error('Selected file is not a valid SalaryPilot Ghana encrypted backup.');
      }
      setBackupEnvelope(parsed);
      setBackupFileName(file.name);
    } catch (err) {
      setBackupEnvelope(null);
      setBackupFileName('');
      setError(err instanceof Error ? err.message : 'Could not read backup file.');
    }
  };

  const handleRestoreBackup = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!backupEnvelope) {
      setError('Select an encrypted backup file first.');
      return;
    }
    clearFeedback();
    setBusy(true);
    try {
      const session = await authService.restoreEncryptedBackup(backupEnvelope, backupPassword);
      onAuthenticated(session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to restore backup.');
    } finally {
      setBusy(false);
    }
  };

  const copyRecoveryKey = async () => {
    if (!recoveryKey) return;
    try {
      await navigator.clipboard.writeText(recoveryKey);
      setCopiedRecovery(true);
      setTimeout(() => setCopiedRecovery(false), 2000);
    } catch {
      // Clipboard might be blocked; user can select manually
    }
  };

  const hasPinAccount = existingAccounts.some((a) => a.pinEnabled);

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#070D19] text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Top Bar */}
      <header className="w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-blue-700 dark:bg-blue-600 flex items-center justify-center text-yellow-300 font-display font-bold text-base">
            SP
          </div>
          <span className="font-display font-bold text-lg tracking-tight text-slate-900 dark:text-white whitespace-nowrap">
            SalaryPilot Ghana
          </span>
        </div>

        <div
          role="group"
          aria-label="Appearance mode"
          className="flex items-center gap-1 p-1 rounded-lg bg-white dark:bg-[#111C33] border border-slate-200 dark:border-[#1E2E4D]"
        >
          {(
            [
              { id: 'light', label: 'Light', icon: Sun },
              { id: 'dark', label: 'Dark', icon: Moon },
              { id: 'system', label: 'System', icon: Monitor },
            ] as const
          ).map((mode) => {
            const Icon = mode.icon;
            const active = theme === mode.id;
            return (
              <button
                key={mode.id}
                type="button"
                onClick={() => onChangeTheme(mode.id)}
                className={`min-h-[34px] px-2.5 py-1 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-blue-700 text-white dark:bg-blue-600'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{mode.label}</span>
              </button>
            );
          })}
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6 lg:py-12 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
        {/* Left Context Column */}
        <section className="lg:col-span-5 space-y-6 pt-2">
          <div className="space-y-3">
            <p className="text-sm font-medium text-blue-700 dark:text-yellow-400">
              Ghana Cedi (GH₵) Payroll Intelligence
            </p>
            <h1
              className="font-display font-bold text-3xl sm:text-4xl tracking-tight text-slate-900 dark:text-white leading-tight"
              style={{ textWrap: 'balance' }}
            >
              Clarity over every cedi you earn, every payroll cycle.
            </h1>
            <p className="text-base text-slate-600 dark:text-slate-300 leading-relaxed max-w-prose">
              Calculate take-home pay, track overtime and leave balances, verify payslips, and forecast monthly targets with encrypted local-first storage.
            </p>
          </div>

          <div className="border-t border-slate-200 dark:border-[#1E2E4D] pt-6 space-y-4">
            <div className="flex items-start gap-3">
              <ShieldCheck className="w-5 h-5 text-blue-700 dark:text-blue-400 shrink-0 mt-0.5" />
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                  AES-256 Encrypted Financial Vault
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  Salary records stay encrypted on your device and separated from account licensing metadata.
                </p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <Lock className="w-5 h-5 text-yellow-600 dark:text-yellow-400 shrink-0 mt-0.5" />
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                  6-Digit PIN &amp; Device Biometrics
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-400">
                  Quick lock screen protection with offline recovery keys and encrypted backup portability.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Right Interactive Auth Card */}
        <section className="lg:col-span-7">
          <SurfaceCard platform={platform} className="p-6 sm:p-8">
            {pendingSession && recoveryKey ? (
              <form onSubmit={handleVerifyAndContinue} className="space-y-6">
                <div className="space-y-1.5">
                  <h2 className="font-display font-bold text-xl text-slate-900 dark:text-white">
                    Save Your Recovery Key &amp; Verify Email
                  </h2>
                  <p className="text-sm text-slate-600 dark:text-slate-400">
                    Your local vault has been encrypted. Store this recovery key offline to regain access if you ever forget your password.
                  </p>
                </div>

                {/* Recovery Key Box */}
                <div className="p-4 rounded-xl bg-yellow-50 dark:bg-yellow-950/30 border border-yellow-300 dark:border-yellow-700/60 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-yellow-900 dark:text-yellow-300">
                      Offline Recovery Key
                    </span>
                    <button
                      type="button"
                      onClick={copyRecoveryKey}
                      className="text-xs font-medium text-blue-700 dark:text-yellow-300 inline-flex items-center gap-1 hover:underline cursor-pointer"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      <span>{copiedRecovery ? 'Copied' : 'Copy key'}</span>
                    </button>
                  </div>
                  <p className="font-mono text-base sm:text-lg font-semibold tracking-wider text-slate-950 dark:text-yellow-200 select-all break-all">
                    {recoveryKey}
                  </p>
                  <label className="flex items-start gap-2.5 text-sm text-slate-800 dark:text-slate-200 cursor-pointer pt-1">
                    <input
                      type="checkbox"
                      checked={recoveryConfirmed}
                      onChange={(e) => setRecoveryConfirmed(e.target.checked)}
                      className="mt-1 h-4 w-4 rounded border-slate-400 text-blue-700 focus:ring-blue-600"
                    />
                    <span>I have written down or safely stored this recovery key.</span>
                  </label>
                </div>

                {/* Offline Email Verification Box */}
                <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#0B1324] border border-slate-200 dark:border-[#1E2E4D] space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-semibold text-slate-900 dark:text-white inline-flex items-center gap-2">
                      <MailCheck className="w-4 h-4 text-blue-700 dark:text-blue-400" />
                      Verify {pendingSession.email}
                    </span>
                    <button
                      type="button"
                      onClick={handleResendCode}
                      className="text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      Resend code
                    </button>
                  </div>
                  {verificationPreviewCode && (
                    <p className="text-xs text-slate-600 dark:text-slate-400">
                      Offline mode verification code:{' '}
                      <span className="font-mono font-semibold text-slate-900 dark:text-yellow-300">
                        {verificationPreviewCode}
                      </span>
                    </p>
                  )}
                  <TextInput
                    label="6-digit email verification code (optional now, can verify in Account settings)"
                    placeholder="Enter 6-digit code"
                    inputMode="numeric"
                    maxLength={6}
                    value={verificationInput}
                    onChange={(e) => setVerificationInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  />
                </div>

                {error && (
                  <p className="text-sm font-medium text-red-600 dark:text-red-400" role="alert">
                    {error}
                  </p>
                )}
                {notice && (
                  <p className="text-sm font-medium text-green-700 dark:text-green-400">
                    {notice}
                  </p>
                )}

                <Button type="submit" variant="primary" fullWidth platform={platform} disabled={busy}>
                  {verificationInput.length === 6 ? 'Verify Email & Open Workspace' : 'Continue to Workspace'}
                </Button>
              </form>
            ) : (
              <div className="space-y-6">
                {/* Segmented Tabs */}
                <div className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#0B1324] border border-slate-200 dark:border-[#1E2E4D]">
                  {(
                    [
                      { id: 'login', label: 'Sign In' },
                      { id: 'register', label: 'Create Account' },
                      { id: 'recover', label: 'Recover' },
                      { id: 'restore', label: 'Restore Backup' },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => {
                        setTab(item.id);
                        clearFeedback();
                      }}
                      className={`flex-1 min-h-[40px] px-3 py-2 text-xs sm:text-sm font-medium rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                        tab === item.id
                          ? 'bg-white dark:bg-[#162442] text-blue-700 dark:text-yellow-400 shadow-sm'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>

                {error && (
                  <div
                    role="alert"
                    className="p-3.5 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-sm text-red-700 dark:text-red-300"
                  >
                    {error}
                  </div>
                )}

                {notice && (
                  <div className="p-3.5 rounded-lg bg-green-50 dark:bg-green-950/40 border border-green-200 dark:border-green-800 text-sm text-green-800 dark:text-green-300 flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>{notice}</span>
                  </div>
                )}

                {tab === 'login' && (
                  <form onSubmit={handleLogin} className="space-y-4">
                    <TextInput
                      label="Work or Personal Email"
                      type="email"
                      autoComplete="email"
                      placeholder="kwame.mensah@company.com.gh"
                      value={loginEmail}
                      onChange={(e) => setLoginEmail(e.target.value)}
                      required
                    />
                    <TextInput
                      label="Password"
                      type="password"
                      autoComplete="current-password"
                      allowToggleVisibility
                      placeholder="Enter your password"
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      required
                    />

                    <div className="flex flex-col sm:flex-row gap-3 pt-2">
                      <Button
                        type="submit"
                        variant="primary"
                        fullWidth
                        platform={platform}
                        disabled={busy}
                      >
                        {busy ? 'Unlocking Vault...' : 'Sign In'}
                      </Button>
                      {hasPinAccount && onSwitchToPinUnlock && (
                        <Button
                          type="button"
                          variant="secondary"
                          platform={platform}
                          onClick={onSwitchToPinUnlock}
                        >
                          <KeyRound className="w-4 h-4" />
                          <span>Use 6-Digit PIN</span>
                        </Button>
                      )}
                    </div>
                  </form>
                )}

                {tab === 'register' && (
                  <form onSubmit={handleRegister} className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <TextInput
                        label="Full Name"
                        placeholder="Abena Osei-Bonsu"
                        value={regName}
                        onChange={(e) => setRegName(e.target.value)}
                        required
                      />
                      <TextInput
                        label="Email Address"
                        type="email"
                        placeholder="abena@employer.com.gh"
                        value={regEmail}
                        onChange={(e) => setRegEmail(e.target.value)}
                        required
                      />
                    </div>

                    <TextInput
                      label="Password"
                      type="password"
                      allowToggleVisibility
                      hint="Minimum 8 characters with at least one letter and one number."
                      placeholder="Create a strong password"
                      value={regPassword}
                      onChange={(e) => setRegPassword(e.target.value)}
                      required
                    />

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <TextInput
                        label="Employee ID"
                        placeholder="EMP-1042"
                        value={regEmployeeId}
                        onChange={(e) => setRegEmployeeId(e.target.value)}
                      />
                      <TextInput
                        label="Department"
                        placeholder="Production"
                        value={regDepartment}
                        onChange={(e) => setRegDepartment(e.target.value)}
                      />
                      <TextInput
                        label="Job Title"
                        placeholder="Shift Supervisor"
                        value={regJobTitle}
                        onChange={(e) => setRegJobTitle(e.target.value)}
                      />
                    </div>

                    <div className="pt-2 border-t border-slate-200 dark:border-[#1E2E4D]">
                      <PinCodePad
                        label="Optional 6-Digit Quick Unlock PIN"
                        value={regPin}
                        onChange={setRegPin}
                        showKeypad={false}
                      />
                      <TextInput
                        label="6-Digit PIN (Optional)"
                        inputMode="numeric"
                        maxLength={6}
                        placeholder="e.g. 240915"
                        hint="Leave blank if you prefer password-only login for now."
                        value={regPin}
                        onChange={(e) => setRegPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      />
                    </div>

                    <Button
                      type="submit"
                      variant="primary"
                      fullWidth
                      platform={platform}
                      disabled={busy}
                    >
                      {busy ? 'Creating Encrypted Vault...' : 'Create Account'}
                    </Button>
                  </form>
                )}

                {tab === 'recover' && (
                  <form onSubmit={handleRecover} className="space-y-4">
                    <p className="text-sm text-slate-600 dark:text-slate-400">
                      Reset your password using your offline Recovery Key. Your encrypted salary vault will remain intact.
                    </p>
                    <TextInput
                      label="Account Email"
                      type="email"
                      placeholder="you@company.com.gh"
                      value={recEmail}
                      onChange={(e) => setRecEmail(e.target.value)}
                      required
                    />
                    <TextInput
                      label="Recovery Key"
                      placeholder="SPG-XXXX-XXXX-XXXX-XXXX"
                      value={recKey}
                      onChange={(e) => setRecKey(e.target.value)}
                      required
                    />
                    <TextInput
                      label="New Password"
                      type="password"
                      allowToggleVisibility
                      value={recNewPassword}
                      onChange={(e) => setRecNewPassword(e.target.value)}
                      required
                    />

                    {newRecoveryKeyAfterReset && (
                      <div className="p-4 rounded-xl bg-yellow-50 dark:bg-yellow-950/30 border border-yellow-300 dark:border-yellow-700/60 space-y-1">
                        <span className="text-xs font-semibold text-yellow-900 dark:text-yellow-300">
                          New Recovery Key (Previous key is now retired)
                        </span>
                        <p className="font-mono text-sm font-semibold text-slate-950 dark:text-yellow-200 select-all">
                          {newRecoveryKeyAfterReset}
                        </p>
                      </div>
                    )}

                    <Button type="submit" variant="primary" fullWidth platform={platform} disabled={busy}>
                      {busy ? 'Re-keying Vault...' : 'Reset Password'}
                    </Button>
                  </form>
                )}

                {tab === 'restore' && (
                  <form onSubmit={handleRestoreBackup} className="space-y-4">
                    <p className="text-sm text-slate-600 dark:text-slate-400">
                      Import an encrypted <span className="font-mono text-xs">.spgvault</span> backup exported from SalaryPilot Ghana.
                    </p>
                    <label className="flex flex-col items-center justify-center gap-2 p-5 rounded-xl border border-dashed border-slate-300 dark:border-[#2A3E68] bg-slate-50 dark:bg-[#0B1324] hover:border-blue-600 dark:hover:border-blue-400 cursor-pointer transition-colors">
                      <Upload className="w-5 h-5 text-blue-700 dark:text-blue-400" />
                      <span className="text-sm font-medium text-slate-800 dark:text-slate-200">
                        {backupFileName || 'Choose encrypted backup file (.spgvault / .json)'}
                      </span>
                      <input
                        type="file"
                        accept=".spgvault,.json,application/json"
                        onChange={handleBackupFileSelected}
                        className="sr-only"
                      />
                    </label>
                    <TextInput
                      label="Backup Account Password"
                      type="password"
                      allowToggleVisibility
                      value={backupPassword}
                      onChange={(e) => setBackupPassword(e.target.value)}
                      required
                    />
                    <Button type="submit" variant="primary" fullWidth platform={platform} disabled={busy}>
                      {busy ? 'Decrypting & Restoring...' : 'Restore Encrypted Vault'}
                    </Button>
                  </form>
                )}
              </div>
            )}
          </SurfaceCard>
        </section>
      </main>
    </div>
  );
};
