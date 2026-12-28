import { fromBase64, randomBytes, toBase64 } from '../crypto/vaultCrypto';

export interface BiometricSupportStatus {
  supported: boolean;
  platformAuthenticatorAvailable: boolean;
  reason?: string;
}

export async function checkBiometricSupport(): Promise<BiometricSupportStatus> {
  if (
    typeof window === 'undefined' ||
    typeof PublicKeyCredential === 'undefined' ||
    !navigator.credentials
  ) {
    return {
      supported: false,
      platformAuthenticatorAvailable: false,
      reason: 'WebAuthn biometric authentication is not supported on this browser or device.',
    };
  }

  try {
    const available =
      await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
    return {
      supported: true,
      platformAuthenticatorAvailable: available,
      reason: available
        ? undefined
        : 'No platform biometric sensor (Touch ID, Face ID, Windows Hello, Android Biometrics) detected.',
    };
  } catch {
    return {
      supported: false,
      platformAuthenticatorAvailable: false,
      reason: 'Biometric capability check was blocked by the host environment.',
    };
  }
}

export async function enrollBiometricCredential(
  accountId: string,
  email: string,
  displayName: string
): Promise<{ credentialId: string }> {
  const support = await checkBiometricSupport();
  if (!support.supported) {
    throw new Error(support.reason || 'Biometric enrollment is not supported here.');
  }

  const challenge = randomBytes(32);
  const userIdBytes = new TextEncoder().encode(accountId);

  try {
    const credential = (await navigator.credentials.create({
      publicKey: {
        challenge: new Uint8Array(challenge).buffer,
        rp: {
          name: 'SalaryPilot Ghana',
        },
        user: {
          id: new Uint8Array(userIdBytes).buffer,
          name: email,
          displayName: displayName || email,
        },
        pubKeyCredParams: [
          { type: 'public-key', alg: -7 }, // ES256
          { type: 'public-key', alg: -257 }, // RS256
        ],
        authenticatorSelection: {
          authenticatorAttachment: 'platform',
          userVerification: 'required',
        },
        timeout: 60_000,
      },
    })) as PublicKeyCredential | null;

    if (!credential) {
      throw new Error('Biometric setup was cancelled.');
    }

    return {
      credentialId: toBase64(new Uint8Array(credential.rawId)),
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Biometric enrollment failed.';
    if (message.includes('NotAllowedError') || message.includes('SecurityError')) {
      throw new Error(
        'Biometric prompt was cancelled or blocked in this preview frame. You can still use your 6-digit PIN.'
      );
    }
    throw new Error(message);
  }
}

export async function verifyBiometricAssertion(credentialIdBase64: string): Promise<boolean> {
  if (typeof PublicKeyCredential === 'undefined' || !navigator.credentials) {
    throw new Error('Biometrics are unavailable in this runtime.');
  }

  const challenge = randomBytes(32);
  const rawId = fromBase64(credentialIdBase64);

  try {
    const assertion = await navigator.credentials.get({
      publicKey: {
        challenge: new Uint8Array(challenge).buffer,
        allowCredentials: [
          {
            type: 'public-key',
            id: new Uint8Array(rawId).buffer,
          },
        ],
        userVerification: 'required',
        timeout: 60_000,
      },
    });
    return Boolean(assertion);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Biometric verification failed.';
    throw new Error(
      message.includes('NotAllowedError')
        ? 'Biometric unlock cancelled. Enter your 6-digit PIN or password.'
        : message
    );
  }
}
