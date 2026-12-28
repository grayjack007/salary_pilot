import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Download,
  Fingerprint,
  KeyRound,
  LogOut,
  MailCheck,
  Monitor,
  Moon,
  Shield,
  Sun,
  Trash2,
} from 'lucide-react';
import { authService } from '../../core/auth/authService';
import {
  checkBiometricSupport,
  enrollBiometricCredential,
  type BiometricSupportStatus,
} from '../../core/auth/biometrics';
import type {
  PlatformOverride,
  PlatformPersonality,
  ThemePreference,
  UnlockedSession,
} from '../../core/types/domain';
import { Button, SurfaceCard, TextInput, UserAvatar } from '../../components/ui/Primitives';

interface AccountManagementViewProps {
  session: UnlockedSession;
  platform: PlatformPersonality;
  platformOverride: PlatformOverride;
  theme: ThemePreference;
  onChangeTheme: (theme: ThemePreference) => void;
  onChangePlatformOverride: (override: PlatformOverride) => void;
  onSessionUpdated: (nextSession: UnlockedSession) => void;
  onOpenLicensing?: () => void;
  onLogout: () => void;
  onAccountDeleted: () => void;
}

const EMPLOYMENT_CATEGORIES = [
  'Permanent Staff',
  'Production-Line Staff',
  'Warehouse Issuing Officer',
  'Contract Staff',
  'Management',
];

async function resizeImageToDataUrl(file: File): Promise<string> {
  if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
    throw new Error('Please choose a PNG, JPEG, or WebP image file.');
  }
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not load selected image.'));
      el.src = objectUrl;
    });
    const maxDim = 256;
    const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Image processing is unavailable.');
    ctx.drawImage(img, 0, 0, width, height);
    return canvas.toDataURL('image/jpeg', 0.86);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export const AccountManagementView: React.FC<AccountManagementViewProps> = ({
  session,
  platform,
  platformOverride,
  theme,
  onChangeTheme,
  onChangePlatformOverride,
  onSessionUpdated,
  onOpenLicensing,
  onLogout,
  onAccountDeleted,
}) => {
  const { profile } = session.vault;

  // Profile form state
  const [fullName, setFullName] = useState(profile.fullName);
  const [phone, setPhone] = useState(profile.phone);
  const [employeeId, setEmployeeId] = useState(profile.employeeId);
  const [department, setDepartment] = useState(profile.department);
  const [jobTitle, setJobTitle] = useState(profile.jobTitle);
  const [employmentCategory, setEmploymentCategory] = useState(profile.employmentCategory);

  // Security summary state
  const [pinEnabled, setPinEnabled] = useState(false);
  const [biometricEnabled, setBiometricEnabled] = useState(false);
  const [biometricSupport, setBiometricSupport] = useState<BiometricSupportStatus | null>(null);

  // Email verification state
  const [verificationCodePreview, setVerificationCodePreview] = useState<string | null>(null);
  const [verificationInput, setVerificationInput] = useState('');

  // PIN management state
  const [newPin, setNewPin] = useState('');

  // Password change state
  const [currentPassword, setCurrentPassword] = useState('');
  const [nextPassword, setNextPassword] = useState('');

  // Recovery key regeneration
  const [freshRecoveryKey, setFreshRecoveryKey] = useState<string | null>(null);

  // Account deletion state
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');

  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    authService.getAccountSecuritySummary(session.accountId).then((summary) => {
      setPinEnabled(summary.pinEnabled);
      setBiometricEnabled(summary.biometricEnabled);
    });
    checkBiometricSupport().then(setBiometricSupport);
  }, [session.accountId]);

  const showSuccess = (text: string) => setMessage({ type: 'success', text });
  const showError = (err: unknown) =>
    setMessage({
      type: 'error',
      text: err instanceof Error ? err.message : 'An unexpected error occurred.',
    });

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);
    setBusy(true);
    try {
      const updated = await authService.updateProfile(session, {
        fullName,
        phone,
        employeeId,
        department,
        jobTitle,
        employmentCategory,
      });
      onSessionUpdated(updated);
      showSuccess('Profile and employment details saved to encrypted vault.');
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setMessage(null);
    setBusy(true);
    try {
      const dataUrl = await resizeImageToDataUrl(file);
      const updated = await authService.updateProfile(session, { avatarDataUrl: dataUrl });
      onSessionUpdated(updated);
      showSuccess('Profile picture updated.');
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveAvatar = async () => {
    setMessage(null);
    setBusy(true);
    try {
      const updated = await authService.updateProfile(session, { avatarDataUrl: null });
      onSessionUpdated(updated);
      showSuccess('Profile picture removed.');
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  const handleSendVerificationCode = async () => {
    setMessage(null);
    try {
      const code = await authService.resendVerificationCode(session.accountId);
      setVerificationCodePreview(code);
      showSuccess('Generated a new 6-digit email verification code.');
    } catch (err) {
      showError(err);
    }
  };

  const handleVerifyEmail = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);
    setBusy(true);
    try {
      await authService.verifyEmail(session.accountId, verificationInput);
      onSessionUpdated({ ...session, emailVerified: true });
      setVerificationCodePreview(null);
      setVerificationInput('');
      showSuccess('Email address verified.');
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  const handleSavePin = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);
    setBusy(true);
    try {
      await authService.configurePin(session.accountId, newPin, session.dekBytes);
      setPinEnabled(true);
      setNewPin('');
      showSuccess('6-digit application PIN enabled.');
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  const handleDisablePin = async () => {
    setMessage(null);
    setBusy(true);
    try {
      await authService.disablePin(session.accountId);
      setPinEnabled(false);
      showSuccess('6-digit application PIN disabled.');
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  const handleToggleBiometrics = async () => {
    setMessage(null);
    setBusy(true);
    try {
      if (biometricEnabled) {
        await authService.setBiometricCredential(session.accountId, false, null);
        setBiometricEnabled(false);
        showSuccess('Biometric authentication disabled.');
      } else {
        const { credentialId } = await enrollBiometricCredential(
          session.accountId,
          session.email,
          profile.fullName
        );
        await authService.setBiometricCredential(session.accountId, true, credentialId);
        setBiometricEnabled(true);
        showSuccess('Biometric authentication enrolled on this device.');
      }
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);
    setBusy(true);
    try {
      await authService.changePassword(session.accountId, currentPassword, nextPassword);
      setCurrentPassword('');
      setNextPassword('');
      showSuccess('Account password updated and vault key re-wrapped.');
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  const handleRegenerateRecoveryKey = async () => {
    setMessage(null);
    setBusy(true);
    try {
      const key = await authService.regenerateRecoveryKey(session.accountId, session.dekBytes);
      setFreshRecoveryKey(key);
      showSuccess('New recovery key generated. Save it securely offline.');
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  const triggerDownload = (filename: string, content: string) => {
    const blob = new Blob([content], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleExportEncryptedBackup = async () => {
    setMessage(null);
    try {
      const envelope = await authService.exportEncryptedBackup(session.accountId);
      const dateStr = new Date().toISOString().slice(0, 10);
      triggerDownload(
        `salarypilot-ghana-backup-${dateStr}.spgvault`,
        JSON.stringify(envelope, null, 2)
      );
      showSuccess('Encrypted vault backup downloaded.');
    } catch (err) {
      showError(err);
    }
  };

  const handleExportPlaintextData = () => {
    setMessage(null);
    const dateStr = new Date().toISOString().slice(0, 10);
    triggerDownload(
      `salarypilot-ghana-export-${dateStr}.json`,
      JSON.stringify(
        {
          exportedAt: new Date().toISOString(),
          email: session.email,
          vault: session.vault,
        },
        null,
        2
      )
    );
    showSuccess('Personal data JSON exported.');
  };

  const handleDeleteAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);
    setBusy(true);
    try {
      await authService.deleteAccount(session.accountId, deletePassword);
      onAccountDeleted();
    } catch (err) {
      showError(err);
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Summary */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="font-display font-bold text-2xl text-slate-900 dark:text-white">
            Account &amp; Security
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            {session.email}
            <span aria-hidden="true" className="mx-2">·</span>
            <span>{session.emailVerified ? 'Email verified' : 'Email verification pending'}</span>
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {onOpenLicensing && (
            <Button type="button" variant="accent" platform={platform} onClick={onOpenLicensing}>
              <Shield className="w-4 h-4" />
              <span>Plans &amp; License ({session.license.tier.toUpperCase()})</span>
            </Button>
          )}
          <Button type="button" variant="secondary" platform={platform} onClick={onLogout}>
            <LogOut className="w-4 h-4" />
            <span>Sign Out</span>
          </Button>
        </div>
      </div>

      {message && (
        <div
          role={message.type === 'error' ? 'alert' : 'status'}
          className={`p-4 rounded-xl border text-sm flex items-center gap-2.5 ${
            message.type === 'error'
              ? 'bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800 text-red-700 dark:text-red-300'
              : 'bg-green-50 dark:bg-green-950/40 border-green-200 dark:border-green-800 text-green-800 dark:text-green-300'
          }`}
        >
          {message.type === 'error' ? (
            <AlertTriangle className="w-4 h-4 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 shrink-0" />
          )}
          <span>{message.text}</span>
        </div>
      )}

      {/* Email Verification Alert Banner when unverified */}
      {!session.emailVerified && (
        <SurfaceCard platform={platform} className="p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3">
              <MailCheck className="w-5 h-5 text-yellow-600 dark:text-yellow-400 shrink-0 mt-0.5" />
              <div>
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Verify Your Email Address
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Confirm ownership of {session.email} to complete account verification.
                </p>
              </div>
            </div>
            <Button
              type="button"
              variant="accent"
              size="sm"
              platform={platform}
              onClick={handleSendVerificationCode}
            >
              Generate Code
            </Button>
          </div>

          {verificationCodePreview && (
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Offline mode verification code:{' '}
              <span className="font-mono font-semibold text-slate-900 dark:text-yellow-300">
                {verificationCodePreview}
              </span>
            </p>
          )}

          <form onSubmit={handleVerifyEmail} className="flex flex-col sm:flex-row gap-3 items-end">
            <div className="flex-1 w-full">
              <TextInput
                label="6-Digit Verification Code"
                inputMode="numeric"
                maxLength={6}
                placeholder="Enter 6-digit code"
                value={verificationInput}
                onChange={(e) => setVerificationInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
              />
            </div>
            <Button type="submit" variant="primary" platform={platform} disabled={busy || verificationInput.length !== 6}>
              Verify Email
            </Button>
          </form>
        </SurfaceCard>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Profile & Employment Form */}
        <SurfaceCard platform={platform} className="lg:col-span-7 p-6 space-y-6">
          <div className="flex flex-wrap items-center gap-4 pb-5 border-b border-slate-200 dark:border-[#1E2E4D]">
            <UserAvatar
              fullName={fullName || profile.fullName}
              avatarDataUrl={profile.avatarDataUrl}
              size="lg"
            />
            <div className="space-y-2">
              <div>
                <h3 className="font-display font-semibold text-base text-slate-900 dark:text-white">
                  Employee Profile
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Update employment details anytime without creating a new account.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-[#24365C] bg-slate-50 dark:bg-[#0B1324] hover:bg-slate-100 dark:hover:bg-[#172542] text-xs font-medium cursor-pointer transition-colors">
                  <Camera className="w-3.5 h-3.5" />
                  <span>Upload Photo</span>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={handleAvatarUpload}
                    className="sr-only"
                  />
                </label>
                {profile.avatarDataUrl && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    platform={platform}
                    onClick={handleRemoveAvatar}
                  >
                    Remove
                  </Button>
                )}
              </div>
            </div>
          </div>

          <form onSubmit={handleSaveProfile} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <TextInput
                label="Full Name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                required
              />
              <TextInput
                label="Contact Phone"
                type="tel"
                placeholder="+233 24 000 0000"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <TextInput
                label="Employee ID"
                placeholder="EMP-1042"
                value={employeeId}
                onChange={(e) => setEmployeeId(e.target.value)}
              />
              <TextInput
                label="Department"
                placeholder="Production / Operations"
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <TextInput
                label="Job Title"
                placeholder="Production Operator"
                value={jobTitle}
                onChange={(e) => setJobTitle(e.target.value)}
              />
              <div className="space-y-1.5">
                <label className="block text-sm font-medium text-slate-800 dark:text-slate-200">
                  Employment Category
                </label>
                <select
                  value={employmentCategory}
                  onChange={(e) => setEmploymentCategory(e.target.value)}
                  className="w-full min-h-[44px] rounded-lg border border-slate-300 dark:border-[#24365C] bg-white dark:bg-[#0B1324] px-3 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  {EMPLOYMENT_CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="pt-2">
              <Button type="submit" variant="primary" platform={platform} disabled={busy}>
                Save Profile Details
              </Button>
            </div>
          </form>
        </SurfaceCard>

        {/* Appearance & Platform Adaptation */}
        <div className="lg:col-span-5 space-y-6">
          <SurfaceCard platform={platform} className="p-6 space-y-5">
            <div>
              <h3 className="font-display font-semibold text-base text-slate-900 dark:text-white">
                Appearance &amp; Platform Layout
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Choose your visual theme and operating system interface personality.
              </p>
            </div>

            <div className="space-y-2">
              <span className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                Color Mode
              </span>
              <div className="grid grid-cols-3 gap-2">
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
                      className={`min-h-[44px] px-3 py-2 rounded-lg border text-xs font-medium flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
                        active
                          ? 'border-blue-700 bg-blue-700 text-white dark:border-blue-500 dark:bg-blue-600'
                          : 'border-slate-200 dark:border-[#24365C] text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-[#172542]'
                      }`}
                    >
                      <Icon className="w-4 h-4" />
                      <span>{mode.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2">
              <span className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                Platform Personality
              </span>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {(
                  [
                    { id: 'auto', label: 'Auto' },
                    { id: 'windows', label: 'Windows' },
                    { id: 'android', label: 'Android' },
                    { id: 'ios', label: 'iOS' },
                  ] as const
                ).map((opt) => {
                  const active = platformOverride === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => onChangePlatformOverride(opt.id)}
                      className={`min-h-[40px] px-2.5 py-1.5 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${
                        active
                          ? 'border-blue-700 bg-blue-50 text-blue-800 dark:border-yellow-400 dark:bg-yellow-400/15 dark:text-yellow-300'
                          : 'border-slate-200 dark:border-[#24365C] text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-[#172542]'
                      }`}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </SurfaceCard>

          {/* PIN & Biometrics */}
          <SurfaceCard platform={platform} className="p-6 space-y-5">
            <div className="flex items-start gap-3">
              <Shield className="w-5 h-5 text-blue-700 dark:text-blue-400 shrink-0 mt-0.5" />
              <div>
                <h3 className="font-display font-semibold text-base text-slate-900 dark:text-white">
                  6-Digit PIN &amp; Biometrics
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  PIN status: {pinEnabled ? 'Active' : 'Not configured'}
                </p>
              </div>
            </div>

            <form onSubmit={handleSavePin} className="space-y-3">
              <TextInput
                label={pinEnabled ? 'Change 6-Digit PIN' : 'Set 6-Digit PIN'}
                inputMode="numeric"
                maxLength={6}
                placeholder="Enter 6 digits"
                value={newPin}
                onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
              />
              <div className="flex flex-wrap gap-2">
                <Button
                  type="submit"
                  variant="primary"
                  size="sm"
                  platform={platform}
                  disabled={busy || newPin.length !== 6}
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>{pinEnabled ? 'Update PIN' : 'Enable PIN'}</span>
                </Button>
                {pinEnabled && (
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    platform={platform}
                    disabled={busy}
                    onClick={handleDisablePin}
                  >
                    Disable PIN
                  </Button>
                )}
              </div>
            </form>

            <div className="pt-4 border-t border-slate-200 dark:border-[#1E2E4D] space-y-2.5">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-medium text-slate-900 dark:text-white">
                    Biometric Authentication
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {biometricEnabled
                      ? 'Enrolled on this device'
                      : biometricSupport?.reason ?? 'Optional Touch ID, Face ID, or Windows Hello'}
                  </p>
                </div>
                <Button
                  type="button"
                  variant={biometricEnabled ? 'secondary' : 'primary'}
                  size="sm"
                  platform={platform}
                  disabled={busy}
                  onClick={handleToggleBiometrics}
                >
                  <Fingerprint className="w-4 h-4" />
                  <span>{biometricEnabled ? 'Disable' : 'Enroll'}</span>
                </Button>
              </div>
            </div>
          </SurfaceCard>
        </div>
      </div>

      {/* Password, Recovery Key, Backup & Account Deletion */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <SurfaceCard platform={platform} className="p-6 space-y-5">
          <h3 className="font-display font-semibold text-base text-slate-900 dark:text-white">
            Password &amp; Recovery Key
          </h3>

          <form onSubmit={handleChangePassword} className="space-y-3">
            <TextInput
              label="Current Password"
              type="password"
              allowToggleVisibility
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              required
            />
            <TextInput
              label="New Password"
              type="password"
              allowToggleVisibility
              hint="Minimum 8 characters with at least one letter and one number."
              value={nextPassword}
              onChange={(e) => setNextPassword(e.target.value)}
              required
            />
            <Button type="submit" variant="primary" size="sm" platform={platform} disabled={busy}>
              Update Password
            </Button>
          </form>

          <div className="pt-4 border-t border-slate-200 dark:border-[#1E2E4D] space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-medium text-slate-900 dark:text-white">
                  Offline Recovery Key
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Rotating invalidates your previous recovery key.
                </p>
              </div>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                platform={platform}
                disabled={busy}
                onClick={handleRegenerateRecoveryKey}
              >
                Rotate Key
              </Button>
            </div>
            {freshRecoveryKey && (
              <div className="p-3 rounded-lg bg-yellow-50 dark:bg-yellow-950/30 border border-yellow-300 dark:border-yellow-700/60">
                <p className="font-mono text-sm font-semibold text-slate-950 dark:text-yellow-200 select-all">
                  {freshRecoveryKey}
                </p>
              </div>
            )}
          </div>
        </SurfaceCard>

        <SurfaceCard platform={platform} className="p-6 space-y-5">
          <h3 className="font-display font-semibold text-base text-slate-900 dark:text-white">
            Data Backup, Export &amp; Account Deletion
          </h3>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Your salary data stays local and encrypted. Export an encrypted backup to move devices safely, or export readable JSON for your own records.
          </p>

          <div className="flex flex-wrap gap-3">
            <Button
              type="button"
              variant="primary"
              size="sm"
              platform={platform}
              onClick={handleExportEncryptedBackup}
            >
              <Download className="w-4 h-4" />
              <span>Export Encrypted Backup (.spgvault)</span>
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              platform={platform}
              onClick={handleExportPlaintextData}
            >
              <Download className="w-4 h-4" />
              <span>Export Readable JSON</span>
            </Button>
          </div>

          <div className="pt-4 border-t border-slate-200 dark:border-[#1E2E4D] space-y-3">
            {!confirmDeleteOpen ? (
              <Button
                type="button"
                variant="danger"
                size="sm"
                platform={platform}
                onClick={() => setConfirmDeleteOpen(true)}
              >
                <Trash2 className="w-4 h-4" />
                <span>Delete Local Account &amp; Vault</span>
              </Button>
            ) : (
              <form
                onSubmit={handleDeleteAccount}
                className="p-4 rounded-xl bg-red-50 dark:bg-red-950/30 border border-red-200 dark:border-red-800 space-y-3"
              >
                <p className="text-xs font-medium text-red-800 dark:text-red-300">
                  This permanently erases your local account, license record, and encrypted salary vault. Enter your password to confirm.
                </p>
                <TextInput
                  label="Confirm Password"
                  type="password"
                  value={deletePassword}
                  onChange={(e) => setDeletePassword(e.target.value)}
                  required
                />
                <div className="flex gap-2">
                  <Button type="submit" variant="danger" size="sm" platform={platform} disabled={busy}>
                    Permanently Delete
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    platform={platform}
                    onClick={() => {
                      setConfirmDeleteOpen(false);
                      setDeletePassword('');
                    }}
                  >
                    Cancel
                  </Button>
                </div>
              </form>
            )}
          </div>
        </SurfaceCard>
      </div>
    </div>
  );
};
