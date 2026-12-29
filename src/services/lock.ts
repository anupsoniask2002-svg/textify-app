import { authenticateNativeDevice, canUseNativeDeviceAuth } from './notifications';

/**
 * Local salted SHA-256 PIN lock storage for Textify (App Lock + Two-Step Verification).
 * PINs are NEVER stored in plaintext and NEVER uploaded to publicly readable Firestore user docs.
 * Stored hashes are scoped to `ownerUid` so switching accounts on the same phone never locks
 * another user out with someone else's PIN.
 */

const STORAGE_KEY = 'textify_lock_v1';

interface LockRecord {
  ownerUid: string;
  appPinHash?: string;
  appPinSalt?: string;
  appDeviceLock?: boolean;
  twoStepPinHash?: string;
  twoStepPinSalt?: string;
}

function readRecord(uid?: string): LockRecord {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ownerUid: uid || '' };
    const parsed = JSON.parse(raw) as Partial<LockRecord>;
    if (uid && parsed.ownerUid && parsed.ownerUid !== uid) {
      return { ownerUid: uid };
    }
    return {
      ownerUid: parsed.ownerUid || uid || '',
      appPinHash: typeof parsed.appPinHash === 'string' ? parsed.appPinHash : undefined,
      appPinSalt: typeof parsed.appPinSalt === 'string' ? parsed.appPinSalt : undefined,
      appDeviceLock: Boolean(parsed.appDeviceLock),
      twoStepPinHash: typeof parsed.twoStepPinHash === 'string' ? parsed.twoStepPinHash : undefined,
      twoStepPinSalt: typeof parsed.twoStepPinSalt === 'string' ? parsed.twoStepPinSalt : undefined,
    };
  } catch {
    return { ownerUid: uid || '' };
  }
}

function writeRecord(rec: LockRecord): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(rec));
  } catch {
    // Ignore storage quota errors
  }
}

function randomSalt(): string {
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

async function sha256Hex(value: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const data = new TextEncoder().encode(value);
    const digest = await crypto.subtle.digest('SHA-256', data);
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  }
  // Fallback non-subtle deterministic mix (only reached in insecure non-WebView dev contexts)
  let h1 = 0xdeadbeef ^ value.length;
  let h2 = 0x41c6ce57 ^ value.length;
  for (let i = 0; i < value.length; i += 1) {
    const ch = value.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

export function isValidPin(pin: string): boolean {
  return /^\d{4}$/.test(pin);
}

export function hasAppPin(uid?: string): boolean {
  const rec = readRecord(uid);
  return Boolean(rec.appPinHash && rec.appPinSalt);
}

export function isAppDeviceLockEnabled(uid?: string): boolean {
  return Boolean(readRecord(uid).appDeviceLock);
}

export function setAppDeviceLockEnabled(uid: string, enabled: boolean): void {
  const rec = readRecord(uid);
  writeRecord({ ...rec, ownerUid: uid, appDeviceLock: enabled });
}

export async function setAppPin(uid: string, pin: string): Promise<void> {
  const salt = randomSalt();
  const hash = await sha256Hex(`${salt}:app:${pin}`);
  const rec = readRecord(uid);
  writeRecord({ ...rec, ownerUid: uid, appPinHash: hash, appPinSalt: salt });
}

export async function verifyAppPin(uid: string, pin: string): Promise<boolean> {
  const rec = readRecord(uid);
  if (!rec.appPinHash || !rec.appPinSalt) return false;
  const candidate = await sha256Hex(`${rec.appPinSalt}:app:${pin}`);
  return candidate === rec.appPinHash;
}

export function clearAppPin(uid: string): void {
  const rec = readRecord(uid);
  writeRecord({
    ...rec,
    ownerUid: uid,
    appPinHash: undefined,
    appPinSalt: undefined,
    appDeviceLock: false,
  });
}

export function hasTwoStepPin(uid?: string): boolean {
  const rec = readRecord(uid);
  return Boolean(rec.twoStepPinHash && rec.twoStepPinSalt);
}

export async function setTwoStepPin(uid: string, pin: string): Promise<void> {
  const salt = randomSalt();
  const hash = await sha256Hex(`${salt}:2fa:${pin}`);
  const rec = readRecord(uid);
  writeRecord({ ...rec, ownerUid: uid, twoStepPinHash: hash, twoStepPinSalt: salt });
}

export async function verifyTwoStepPin(uid: string, pin: string): Promise<boolean> {
  const rec = readRecord(uid);
  if (!rec.twoStepPinHash || !rec.twoStepPinSalt) return false;
  const candidate = await sha256Hex(`${rec.twoStepPinSalt}:2fa:${pin}`);
  return candidate === rec.twoStepPinHash;
}

export function clearTwoStepPin(uid: string): void {
  const rec = readRecord(uid);
  writeRecord({
    ...rec,
    ownerUid: uid,
    twoStepPinHash: undefined,
    twoStepPinSalt: undefined,
  });
}

export function clearAllLockData(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore
  }
}

export async function canUseDeviceLock(): Promise<boolean> {
  return canUseNativeDeviceAuth();
}

export async function authenticateDeviceLock(
  title = 'Unlock Textify',
  subtitle = 'Confirm your phone fingerprint, face, or screen lock'
): Promise<{ ok: boolean; reason?: string }> {
  return authenticateNativeDevice({ title, subtitle });
}
