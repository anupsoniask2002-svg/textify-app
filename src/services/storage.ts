import { SEED_STATE } from '../data/seed';
import type { TextifyState } from '../types';

const STORAGE_KEY = 'textify_local_state_v2';

export function loadLocalState(): TextifyState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return structuredClone(SEED_STATE);
    const parsed = JSON.parse(raw) as Partial<TextifyState>;
    return {
      ...structuredClone(SEED_STATE),
      ...parsed,
      profile: { ...SEED_STATE.profile, ...(parsed.profile ?? {}) },
      settings: { ...SEED_STATE.settings, ...(parsed.settings ?? {}) },
      blockedContactIds: Array.isArray(parsed.blockedContactIds)
        ? parsed.blockedContactIds
        : [],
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
        settings: state.settings,
        welcomeDismissed: state.welcomeDismissed,
        blockedContactIds: state.blockedContactIds,
      })
    );
  } catch {
    // Ignore storage quota errors
  }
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
  return new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

export function formatDurationHuman(totalSec: number): string {
  if (totalSec <= 0) return 'Not answered';
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  if (m === 0) return `${s}s`;
  if (s === 0) return `${m} min`;
  return `${m} min ${s} sec`;
}
