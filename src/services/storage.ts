import { SEED_STATE } from '../data/seed';
import type { TextifyState } from '../types';

/**
 * Local UI preferences persistence (theme, font size, notification toggles, welcome banner).
 * Account data, chats, files, and call logs are stored in Firebase Cloud Firestore.
 */
const STORAGE_KEY = 'textify_prefs_v2';

export function loadLocalState(): TextifyState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(SEED_STATE);
    const parsed = JSON.parse(raw) as Partial<TextifyState>;
    return {
      ...structuredClone(SEED_STATE),
      welcomeDismissed: Boolean(parsed.welcomeDismissed),
      settings: {
        ...SEED_STATE.settings,
        ...(parsed.settings ?? {}),
      },
      blockedContactIds: Array.isArray(parsed.blockedContactIds)
        ? parsed.blockedContactIds
        : [],
      chats: [],
      calls: [],
    };
  } catch {
    return structuredClone(SEED_STATE);
  }
}

export function saveLocalState(state: TextifyState): void {
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        welcomeDismissed: state.welcomeDismissed,
        settings: state.settings,
        blockedContactIds: state.blockedContactIds,
      })
    );
  } catch {
    // Ignore storage quota errors in restricted WebViews
  }
}

export function resetLocalState(): TextifyState {
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore
  }
  return structuredClone(SEED_STATE);
}

export function getLocalStorageUsageBytes(): number {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY) ?? '';
    return new Blob([raw]).size;
  } catch {
    return 0;
  }
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatDuration(totalSec: number): string {
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

export function formatDurationCallClock(totalSec: number): string {
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(h)}:${pad(m)}:${pad(s)}`;
}

export function formatCurrentTime(): string {
  return new Date().toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function formatDateDivider(ms: number): string {
  const d = new Date(ms);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return 'Today';
  const y = new Date(now);
  y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return 'Yesterday';
  return d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
}

export function formatDurationHuman(totalSec: number): string {
  if (totalSec <= 0) return 'Not answered';
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  if (m === 0) return `${s}s`;
  if (s === 0) return `${m} min`;
  return `${m} min ${s} sec`;
}
