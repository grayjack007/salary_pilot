import { randomId } from '../crypto/vaultCrypto';
import type { SalaryPilotDatabase } from '../db/database';
import type { SubscriptionBillingCycle, SubscriptionTier } from '../types/domain';

/**
 * Public-key ONLY verification key (ECDSA P-256).
 * Client application NEVER embeds or accesses any private signing key.
 */
export const EMBEDDED_LICENSE_PUBLIC_KEY_JWK: JsonWebKey = {
  kty: 'EC',
  crv: 'P-256',
  x: 'f83OJ3D2xF1Bg8vub9tLe1gHMzV76e8Tus9uPHvRVEU',
  y: 'x_FEzRu9m36HLN_tue659LNpXW6pCyStikYjKIWI5a0',
  ext: true,
};

export interface OfflineLicensePayload {
  tokenId: string;
  accountId: string;
  email: string;
  tier: SubscriptionTier;
  billingCycle: SubscriptionBillingCycle;
  issuedAt: string; // ISO
  expiresAt: string; // ISO
  offlineGraceDays: number;
  maxDevices: number;
  allowedDeviceIds?: string[];
  revoked?: boolean;
}

export type OfflineLicenseValidationStatus =
  | 'valid'
  | 'grace_period'
  | 'expired'
  | 'revoked'
  | 'invalid_signature'
  | 'malformed'
  | 'account_mismatch'
  | 'device_limit_exceeded'
  | 'clock_tamper_detected';

export interface OfflineLicenseVerificationResult {
  ok: boolean;
  status: OfflineLicenseValidationStatus;
  payload: OfflineLicensePayload | null;
  reason: string;
  graceEndsAt: string | null;
  clockTamperDetected: boolean;
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

export function fromBase64Url(str: string): Uint8Array {
  const normalized = str.replace(/-/g, '+').replace(/_/g, '/');
  const padLen = (4 - (normalized.length % 4)) % 4;
  const padded = normalized + '='.repeat(padLen);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function getSubtleCrypto(): SubtleCrypto {
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.subtle) {
    return globalThis.crypto.subtle;
  }
  throw new Error('WebCrypto SubtleCrypto is unavailable in this environment.');
}

/**
 * Resolves or initializes a persistent local device identifier in the isolated `licensing` store.
 */
export async function getOrRegisterLocalDeviceId(db: SalaryPilotDatabase): Promise<string> {
  const existing = await db.getSystemLicensingMeta<string>('device_id');
  if (existing && typeof existing === 'string' && existing.length >= 8) {
    return existing;
  }
  const created = `dev-${randomId()}`;
  await db.saveSystemLicensingMeta('device_id', created);
  return created;
}

/**
 * Checks and updates monotonic UTC clock checkpoint to detect backward clock tampering (>5 min drift).
 */
export async function checkAndAdvanceClockCheckpoint(
  db: SalaryPilotDatabase,
  nowMs: number = Date.now()
): Promise<{ tampered: boolean; lastCheckpointMs: number | null }> {
  const lastMs = await db.getSystemLicensingMeta<number>('clock_checkpoint_ms');
  const CLOCK_SKEW_TOLERANCE_MS = 5 * 60_000;

  if (typeof lastMs === 'number' && nowMs + CLOCK_SKEW_TOLERANCE_MS < lastMs) {
    return { tampered: true, lastCheckpointMs: lastMs };
  }

  if (typeof lastMs !== 'number' || nowMs > lastMs) {
    await db.saveSystemLicensingMeta('clock_checkpoint_ms', nowMs);
  }
  return { tampered: false, lastCheckpointMs: lastMs ?? nowMs };
}

/**
 * Verifies a signed offline license token (`SPG1.<payload>.<signature>`) using ECDSA P-256 public key ONLY.
 */
export async function verifySignedOfflineLicense(params: {
  token: string;
  accountId: string;
  email: string;
  deviceId: string;
  registeredDeviceIds?: string[];
  revokedTokenIds?: string[];
  publicKeyJwk?: JsonWebKey;
  nowMs?: number;
  clockTamperDetected?: boolean;
}): Promise<OfflineLicenseVerificationResult> {
  const trimmed = params.token.trim();
  const parts = trimmed.split('.');
  if (parts.length !== 3 || parts[0] !== 'SPG1') {
    return {
      ok: false,
      status: 'malformed',
      payload: null,
      reason: 'License token format is invalid. Expected SPG1 signed license token.',
      graceEndsAt: null,
      clockTamperDetected: Boolean(params.clockTamperDetected),
    };
  }

  let payloadBytes: Uint8Array;
  let signatureBytes: Uint8Array;
  let payload: OfflineLicensePayload;

  try {
    payloadBytes = fromBase64Url(parts[1]);
    signatureBytes = fromBase64Url(parts[2]);
    payload = JSON.parse(textDecoder.decode(payloadBytes)) as OfflineLicensePayload;
  } catch {
    return {
      ok: false,
      status: 'malformed',
      payload: null,
      reason: 'License token payload could not be decoded.',
      graceEndsAt: null,
      clockTamperDetected: Boolean(params.clockTamperDetected),
    };
  }

  if (
    !payload ||
    typeof payload.tokenId !== 'string' ||
    typeof payload.accountId !== 'string' ||
    typeof payload.email !== 'string' ||
    !['basic', 'pro', 'premium'].includes(payload.tier) ||
    !['monthly', 'annual'].includes(payload.billingCycle) ||
    typeof payload.issuedAt !== 'string' ||
    typeof payload.expiresAt !== 'string'
  ) {
    return {
      ok: false,
      status: 'malformed',
      payload: null,
      reason: 'License payload is missing required licensing fields.',
      graceEndsAt: null,
      clockTamperDetected: Boolean(params.clockTamperDetected),
    };
  }

  // Verify ECDSA P-256 SHA-256 signature with PUBLIC key only
  try {
    const subtle = getSubtleCrypto();
    const pubKey = await subtle.importKey(
      'jwk',
      params.publicKeyJwk ?? EMBEDDED_LICENSE_PUBLIC_KEY_JWK,
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['verify']
    );

    const signedData = textEncoder.encode(`${parts[0]}.${parts[1]}`);
    const sigOk = await subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      pubKey,
      new Uint8Array(signatureBytes).buffer,
      new Uint8Array(signedData).buffer
    );

    if (!sigOk) {
      return {
        ok: false,
        status: 'invalid_signature',
        payload: null,
        reason: 'License signature failed public-key verification.',
        graceEndsAt: null,
        clockTamperDetected: Boolean(params.clockTamperDetected),
      };
    }
  } catch {
    return {
      ok: false,
      status: 'invalid_signature',
      payload: null,
      reason: 'Unable to cryptographically verify license signature.',
      graceEndsAt: null,
      clockTamperDetected: Boolean(params.clockTamperDetected),
    };
  }

  if (
    params.clockTamperDetected ||
    (params.nowMs !== undefined && params.nowMs < Date.parse(payload.issuedAt) - 300_000)
  ) {
    return {
      ok: false,
      status: 'clock_tamper_detected',
      payload,
      reason:
        'System clock appears rolled backward relative to previous license verification or issue time. Connect online to resync licensing.',
      graceEndsAt: null,
      clockTamperDetected: true,
    };
  }

  if (
    payload.accountId !== params.accountId &&
    payload.email.toLowerCase() !== params.email.toLowerCase()
  ) {
    return {
      ok: false,
      status: 'account_mismatch',
      payload,
      reason: 'License token belongs to a different SalaryPilot Ghana account.',
      graceEndsAt: null,
      clockTamperDetected: false,
    };
  }

  if (payload.revoked || (params.revokedTokenIds ?? []).includes(payload.tokenId)) {
    return {
      ok: false,
      status: 'revoked',
      payload,
      reason: 'This license token has been revoked.',
      graceEndsAt: null,
      clockTamperDetected: false,
    };
  }

  // Device registration & limit check
  const allowedList = payload.allowedDeviceIds ?? [];
  const registeredSet = new Set(params.registeredDeviceIds ?? []);
  registeredSet.add(params.deviceId);
  if (
    (allowedList.length > 0 && !allowedList.includes(params.deviceId)) ||
    registeredSet.size > Math.max(1, payload.maxDevices)
  ) {
    return {
      ok: false,
      status: 'device_limit_exceeded',
      payload,
      reason: `Device limit (${payload.maxDevices}) exceeded for this license.`,
      graceEndsAt: null,
      clockTamperDetected: false,
    };
  }

  const nowMs = params.nowMs ?? Date.now();
  const expiresMs = Date.parse(payload.expiresAt);
  const graceDays = Math.max(0, payload.offlineGraceDays || 0);
  const graceEndMs = expiresMs + graceDays * 86_400_000;
  const graceEndsAt = new Date(graceEndMs).toISOString();

  if (Number.isNaN(expiresMs)) {
    return {
      ok: false,
      status: 'malformed',
      payload,
      reason: 'License expiration timestamp is invalid.',
      graceEndsAt: null,
      clockTamperDetected: false,
    };
  }

  if (nowMs <= expiresMs) {
    return {
      ok: true,
      status: 'valid',
      payload,
      reason: 'Offline license cryptographically verified and active.',
      graceEndsAt,
      clockTamperDetected: false,
    };
  }

  if (nowMs <= graceEndMs) {
    return {
      ok: true,
      status: 'grace_period',
      payload,
      reason: `License expired on ${payload.expiresAt.slice(0, 10)}; offline grace period active until ${graceEndsAt.slice(0, 10)}.`,
      graceEndsAt,
      clockTamperDetected: false,
    };
  }

  return {
    ok: false,
    status: 'expired',
    payload,
    reason: `License expired on ${payload.expiresAt.slice(0, 10)} and offline grace period ended.`,
    graceEndsAt,
    clockTamperDetected: false,
  };
}

export async function refreshOfflineLicenseOnline(params: {
  refreshEndpoint?: string | null;
  accountId: string;
  deviceId: string;
  currentToken: string;
  fetcher?: typeof fetch;
}): Promise<{ refreshed: boolean; token: string | null; message: string }> {
  const endpoint = params.refreshEndpoint?.trim();
  if (!endpoint) {
    return {
      refreshed: false,
      token: null,
      message:
        'Online license refresh endpoint is not configured yet. Continuing on verified local offline grace rules.',
    };
  }

  try {
    const fetchImpl = params.fetcher ?? fetch;
    const res = await fetchImpl(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        accountId: params.accountId,
        deviceId: params.deviceId,
        currentToken: params.currentToken,
      }),
    });
    if (!res.ok) {
      return {
        refreshed: false,
        token: null,
        message: `License server returned HTTP ${res.status}. Existing local license preserved.`,
      };
    }
    const json = (await res.json()) as { token?: string };
    if (typeof json.token !== 'string' || !json.token.startsWith('SPG1.')) {
      return {
        refreshed: false,
        token: null,
        message: 'License server response did not contain a valid SPG1 token.',
      };
    }
    return {
      refreshed: true,
      token: json.token,
      message: 'Offline license refreshed from server.',
    };
  } catch {
    return {
      refreshed: false,
      token: null,
      message: 'Device is offline or license server unreachable. Existing local license preserved.',
    };
  }
}
