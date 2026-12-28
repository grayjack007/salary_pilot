import { APP_CONFIG } from '../config/appConfig';
import type { CiphertextPayload, WrappedKeyPayload } from '../types/domain';

function getCrypto(): Crypto {
  if (typeof globalThis.crypto !== 'undefined' && globalThis.crypto.subtle) {
    return globalThis.crypto;
  }
  throw new Error('WebCrypto API is unavailable in this environment.');
}

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export function toBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

export function fromBase64(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function randomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  getCrypto().getRandomValues(bytes);
  return bytes;
}

export function randomId(): string {
  const c = getCrypto();
  if (typeof c.randomUUID === 'function') {
    return c.randomUUID();
  }
  const bytes = randomBytes(16);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function generateSixDigitCode(): string {
  const arr = new Uint32Array(1);
  getCrypto().getRandomValues(arr);
  const code = arr[0] % 1_000_000;
  return String(code).padStart(6, '0');
}

export function generateRecoveryKey(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = randomBytes(16);
  let chars = '';
  for (let i = 0; i < bytes.length; i++) {
    chars += alphabet[bytes[i] % alphabet.length];
  }
  return `SPG-${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}-${chars.slice(12, 16)}`;
}

export function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

async function deriveKeyBits(
  secret: string,
  salt: Uint8Array,
  iterations: number,
  lengthBits: number = 256
): Promise<Uint8Array> {
  const subtle = getCrypto().subtle;
  const keyMaterial = await subtle.importKey(
    'raw',
    textEncoder.encode(secret),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const saltBuffer = new Uint8Array(salt).buffer;
  const bits = await subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: saltBuffer,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    lengthBits
  );
  return new Uint8Array(bits);
}

export async function hashSecret(
  secret: string,
  existingSaltBase64?: string,
  iterations: number = APP_CONFIG.pbkdf2Iterations
): Promise<{ hash: string; salt: string; iterations: number }> {
  const salt = existingSaltBase64 ? fromBase64(existingSaltBase64) : randomBytes(16);
  const derived = await deriveKeyBits(secret, salt, iterations, 256);
  return {
    hash: toBase64(derived),
    salt: toBase64(salt),
    iterations,
  };
}

export async function verifySecretHash(
  secret: string,
  expectedHashBase64: string,
  saltBase64: string,
  iterations: number
): Promise<boolean> {
  const computed = await deriveKeyBits(secret, fromBase64(saltBase64), iterations, 256);
  const expected = fromBase64(expectedHashBase64);
  return constantTimeEqual(computed, expected);
}

export function generateDek(): Uint8Array {
  return randomBytes(32);
}

async function importAesKey(rawKeyBytes: Uint8Array, usages: KeyUsage[]): Promise<CryptoKey> {
  const keyBuffer = new Uint8Array(rawKeyBytes).buffer;
  return getCrypto().subtle.importKey(
    'raw',
    keyBuffer,
    { name: 'AES-GCM' },
    false,
    usages
  );
}

export async function encryptBytes(
  plaintext: Uint8Array,
  keyBytes: Uint8Array
): Promise<CiphertextPayload> {
  const iv = randomBytes(12);
  const key = await importAesKey(keyBytes, ['encrypt']);
  const ivBuffer = new Uint8Array(iv).buffer;
  const ptBuffer = new Uint8Array(plaintext).buffer;
  const encrypted = await getCrypto().subtle.encrypt(
    { name: 'AES-GCM', iv: ivBuffer },
    key,
    ptBuffer
  );
  return {
    iv: toBase64(iv),
    ciphertext: toBase64(new Uint8Array(encrypted)),
    algorithm: 'AES-GCM',
  };
}

export async function decryptBytes(
  payload: CiphertextPayload,
  keyBytes: Uint8Array
): Promise<Uint8Array> {
  const iv = fromBase64(payload.iv);
  const ciphertext = fromBase64(payload.ciphertext);
  const key = await importAesKey(keyBytes, ['decrypt']);
  const ivBuffer = new Uint8Array(iv).buffer;
  const ctBuffer = new Uint8Array(ciphertext).buffer;
  const decrypted = await getCrypto().subtle.decrypt(
    { name: 'AES-GCM', iv: ivBuffer },
    key,
    ctBuffer
  );
  return new Uint8Array(decrypted);
}

export async function encryptJson<T>(data: T, dekBytes: Uint8Array): Promise<CiphertextPayload> {
  const encoded = textEncoder.encode(JSON.stringify(data));
  return encryptBytes(encoded, dekBytes);
}

export async function decryptJson<T>(payload: CiphertextPayload, dekBytes: Uint8Array): Promise<T> {
  const bytes = await decryptBytes(payload, dekBytes);
  return JSON.parse(textDecoder.decode(bytes)) as T;
}

export async function wrapDek(
  dekBytes: Uint8Array,
  passphrase: string,
  iterations: number = APP_CONFIG.pbkdf2Iterations
): Promise<WrappedKeyPayload> {
  const salt = randomBytes(16);
  const kek = await deriveKeyBits(passphrase, salt, iterations, 256);
  const encrypted = await encryptBytes(dekBytes, kek);
  return {
    ...encrypted,
    salt: toBase64(salt),
    iterations,
  };
}

export async function unwrapDek(
  wrapped: WrappedKeyPayload,
  passphrase: string
): Promise<Uint8Array> {
  const kek = await deriveKeyBits(
    passphrase,
    fromBase64(wrapped.salt),
    wrapped.iterations,
    256
  );
  return decryptBytes(wrapped, kek);
}
