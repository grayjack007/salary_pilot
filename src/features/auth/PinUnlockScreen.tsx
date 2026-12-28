import React, { useEffect, useState } from 'react';
import { Fingerprint, KeyRound, Lock } from 'lucide-react';
import { authService } from '../../core/auth/authService';
import { verifyBiometricAssertion } from '../../core/auth/biometrics';
import type { PlatformPersonality, UnlockedSession } from '../../core/types/domain';
import { Button, PinCodePad, SurfaceCard } from '../../components/ui/Primitives';

interface PinUnlockScreenProps {
  platform: PlatformPersonality;
  preferredAccountId?: string;
  onUnlocked: (session: UnlockedSession) => void;
  onUsePasswordInstead: () => void;
}

export const PinUnlockScreen: React.FC<PinUnlockScreenProps> = ({
  platform,
  preferredAccountId,
  onUnlocked,
  onUsePasswordInstead,
}) => {
  const [accounts, setAccounts] = useState<
    Array<{
      id: string;
      email: string;
      pinEnabled: boolean;
      biometricEnabled: boolean;
    }>
  >([]);
  const [selectedAccountId, setSelectedAccountId] = useState<string>(preferredAccountId ?? '');
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [biometricCredId, setBiometricCredId] = useState<string | null>(null);

  useEffect(() => {
    authService.listAccountSummaries().then((list) => {
      const pinAccounts = list.filter((a) => a.pinEnabled);
      setAccounts(pinAccounts);
      const targetId =
        preferredAccountId && pinAccounts.some((a) => a.id === preferredAccountId)
          ? preferredAccountId
          : pinAccounts[0]?.id ?? '';
      setSelectedAccountId(targetId);
    });
  }, [preferredAccountId]);

  useEffect(() => {
    if (!selectedAccountId) return;
    authService
      .getAccountSecuritySummary(selectedAccountId)
      .then((summary) => {
        setBiometricCredId(
          summary.biometricEnabled ? summary.biometricCredentialId : null
        );
      })
      .catch(() => setBiometricCredId(null));
  }, [selectedAccountId]);

  const handlePinComplete = async (enteredPin: string) => {
    if (!selectedAccountId || busy) return;
    setError(null);
    setBusy(true);
    try {
      const session = await authService.unlockWithPin(selectedAccountId, enteredPin);
      onUnlocked(session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to unlock with PIN.');
      setPin('');
    } finally {
      setBusy(false);
    }
  };

  const handleBiometricUnlock = async () => {
    if (!biometricCredId || !selectedAccountId) return;
    setError(null);
    setBusy(true);
    try {
      const ok = await verifyBiometricAssertion(biometricCredId);
      if (ok) {
        // Biometric confirms user presence; prompt or explain that local key requires PIN/password if DEK isn't in memory
        setError(
          'Biometric identity verified. Enter your 6-digit PIN once to decrypt your vault key.'
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Biometric verification failed.');
    } finally {
      setBusy(false);
    }
  };

  const selectedAccount = accounts.find((a) => a.id === selectedAccountId);

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#070D19] text-slate-900 dark:text-slate-100 flex items-center justify-center p-4">
      <SurfaceCard platform={platform} className="w-full max-w-md p-6 sm:p-8 space-y-6">
        <div className="text-center space-y-2">
          <div className="w-12 h-12 rounded-xl bg-blue-700 dark:bg-blue-600 text-yellow-300 flex items-center justify-center mx-auto">
            <Lock className="w-6 h-6" />
          </div>
          <h1 className="font-display font-bold text-xl text-slate-900 dark:text-white">
            Unlock SalaryPilot Ghana
          </h1>
          {selectedAccount && (
            <p className="text-sm text-slate-600 dark:text-slate-400">
              {selectedAccount.email}
            </p>
          )}
        </div>

        {accounts.length > 1 && (
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-slate-600 dark:text-slate-400">
              Select Account
            </label>
            <select
              value={selectedAccountId}
              onChange={(e) => {
                setSelectedAccountId(e.target.value);
                setPin('');
                setError(null);
              }}
              className="w-full min-h-[44px] rounded-lg border border-slate-300 dark:border-[#24365C] bg-white dark:bg-[#0B1324] px-3 text-sm"
            >
              {accounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {acc.email}
                </option>
              ))}
            </select>
          </div>
        )}

        <PinCodePad
          value={pin}
          onChange={setPin}
          onComplete={handlePinComplete}
          disabled={busy || !selectedAccountId}
          label="Enter your 6-digit PIN"
        />

        {error && (
          <p className="text-sm text-center font-medium text-red-600 dark:text-red-400" role="alert">
            {error}
          </p>
        )}

        <div className="space-y-2.5 pt-1">
          {biometricCredId && (
            <Button
              type="button"
              variant="secondary"
              fullWidth
              platform={platform}
              disabled={busy}
              onClick={handleBiometricUnlock}
            >
              <Fingerprint className="w-4 h-4" />
              <span>Verify Biometrics</span>
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            fullWidth
            platform={platform}
            onClick={onUsePasswordInstead}
          >
            <KeyRound className="w-4 h-4" />
            <span>Sign in with Email &amp; Password</span>
          </Button>
        </div>
      </SurfaceCard>
    </div>
  );
};
