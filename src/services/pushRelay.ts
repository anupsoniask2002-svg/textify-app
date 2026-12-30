import { auth } from './firebase';

/**
 * Persistent outgoing FCM push relay queue for Textify v1.1.0.
 *
 * When a user sends a message or starts a call, the push job is written to
 * localStorage IMMEDIATELY (even before Firestore acknowledges an offline write).
 * If the sender is offline or the Worker returns 404 (offline batch not synced yet)
 * or 5xx, it retries automatically with exponential backoff on reconnect/resume.
 */

export const FCM_RELAY_URL = String(import.meta.env.VITE_FCM_RELAY_URL || '')
  .trim()
  .replace(/\/+$/, '');

export const isPushRelayConfigured = Boolean(FCM_RELAY_URL);

const QUEUE_KEY = 'textify_push_queue_v1';
const MAX_MSG_AGE_MS = 24 * 60 * 60 * 1000;
const MAX_CALL_AGE_MS = 90 * 1000;
const BACKOFF_MS = [2000, 5000, 15000, 30000, 60000];

export interface PushJob {
  id: string;
  kind: 'message' | 'call';
  chatId?: string;
  msgId?: string;
  callId?: string;
  attempts: number;
  createdAt: number;
  nextTryAt: number;
}

let flushing = false;
let retryTimer: number | null = null;

function readQueue(): PushJob[] {
  try {
    const raw = localStorage.getItem(QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PushJob[]) : [];
  } catch {
    return [];
  }
}

function writeQueue(jobs: PushJob[]): void {
  try {
    localStorage.setItem(QUEUE_KEY, JSON.stringify(jobs.slice(-100)));
  } catch {
    // Ignore storage quota issues
  }
}

export function cancelMessagePush(msgId: string): void {
  if (!msgId) return;
  const id = `msg:${msgId}`;
  const jobs = readQueue();
  const next = jobs.filter((j) => j.id !== id);
  if (next.length !== jobs.length) {
    writeQueue(next);
  }
}

export function clearPushQueue(): void {
  if (retryTimer !== null) {
    window.clearTimeout(retryTimer);
    retryTimer = null;
  }
  try {
    localStorage.removeItem(QUEUE_KEY);
  } catch {
    // Ignore
  }
}

function scheduleRetry(delayMs: number): void {
  if (retryTimer !== null) window.clearTimeout(retryTimer);
  retryTimer = window.setTimeout(() => {
    retryTimer = null;
    void flushPushQueue();
  }, Math.max(1000, delayMs));
}

export function enqueueMessagePush(chatId: string, msgId: string, deferFlush = false): void {
  if (!isPushRelayConfigured || !chatId || !msgId) return;
  const jobs = readQueue();
  const id = `msg:${msgId}`;
  if (!jobs.some((j) => j.id === id)) {
    const now = Date.now();
    jobs.push({
      id,
      kind: 'message',
      chatId,
      msgId,
      attempts: 0,
      createdAt: now,
      nextTryAt: now,
    });
    writeQueue(jobs);
  }
  if (!deferFlush) {
    void flushPushQueue();
  }
}

export function enqueueCallPush(callId: string): void {
  if (!isPushRelayConfigured || !callId) return;
  const jobs = readQueue();
  const id = `call:${callId}`;
  if (!jobs.some((j) => j.id === id)) {
    const now = Date.now();
    jobs.push({
      id,
      kind: 'call',
      callId,
      attempts: 0,
      createdAt: now,
      nextTryAt: now,
    });
    writeQueue(jobs);
  }
  void flushPushQueue();
}

export async function flushPushQueue(): Promise<void> {
  if (!isPushRelayConfigured || flushing) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  const user = auth.currentUser;
  if (!user) return;

  const now = Date.now();
  const all = readQueue().filter((j) => {
    const maxAge = j.kind === 'call' ? MAX_CALL_AGE_MS : MAX_MSG_AGE_MS;
    return now - j.createdAt < maxAge;
  });
  if (all.length === 0) {
    writeQueue([]);
    return;
  }

  flushing = true;
  try {
    let idToken = '';
    try {
      idToken = await user.getIdToken();
    } catch {
      writeQueue(all);
      scheduleRetry(5000);
      return;
    }

    const remaining: PushJob[] = [];
    let soonestRetryMs = Number.POSITIVE_INFINITY;

    for (const job of all) {
      if (job.nextTryAt > Date.now()) {
        remaining.push(job);
        soonestRetryMs = Math.min(soonestRetryMs, job.nextTryAt - Date.now());
        continue;
      }

      try {
        const res = await fetch(`${FCM_RELAY_URL}/send`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify(
            job.kind === 'call'
              ? { kind: 'call', callId: job.callId }
              : { kind: 'message', chatId: job.chatId, msgId: job.msgId }
          ),
        });

        if (res.ok) {
          continue;
        }
        // Drop permanent errors (bad payload / unauthorized participant)
        if (res.status === 400 || res.status === 403) {
          continue;
        }
        // Refresh token once on 401 and retry
        if (res.status === 401 && job.attempts < 2) {
          try {
            idToken = await user.getIdToken(true);
          } catch {
            // Fall through to retry
          }
        }
        // 404 (offline Firestore batch not synced yet), 401, 429, 5xx -> retry with backoff
        const delay = BACKOFF_MS[Math.min(job.attempts, BACKOFF_MS.length - 1)];
        remaining.push({
          ...job,
          attempts: job.attempts + 1,
          nextTryAt: Date.now() + delay,
        });
        soonestRetryMs = Math.min(soonestRetryMs, delay);
      } catch {
        const delay = BACKOFF_MS[Math.min(job.attempts, BACKOFF_MS.length - 1)];
        remaining.push({
          ...job,
          attempts: job.attempts + 1,
          nextTryAt: Date.now() + delay,
        });
        soonestRetryMs = Math.min(soonestRetryMs, delay);
      }
    }

    writeQueue(remaining);
    if (remaining.length > 0 && Number.isFinite(soonestRetryMs)) {
      scheduleRetry(soonestRetryMs);
    }
  } finally {
    flushing = false;
  }
}
