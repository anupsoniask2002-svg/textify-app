import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import type { CallType } from '../types';

/**
 * Native Android + Web bridge for Textify v1.1.1:
 * - FCM HTTP v1 token registration, refresh listener, active-chat suppression & push prefs
 * - Instant IncomingCallActivity handoff (consumePendingCall + cancelCallNotification)
 * - Native device lock / biometric authentication (BiometricPrompt + KeyguardManager fallback)
 * - Notifications (8 channels respecting sound/vibrate toggles, shared notified_keys dedup)
 * - Direct Gmail support launcher
 * - Dynamic Light/Dark status bar icon contrast
 * - Native MediaProjection Screen Share (frames delivered to JS for WebRTC DataChannel)
 */

export interface PendingCallPayload {
  callId: string;
  callerId: string;
  callerName: string;
  callerHandle: string;
  type: CallType;
  autoAccept: boolean;
}

interface TextifyNativePluginInterface {
  isNotificationsEnabled: () => Promise<{ enabled: boolean }>;
  requestNotifications: () => Promise<{ enabled?: boolean; requested?: boolean; openedSettings?: boolean }>;
  showNotification: (opts: {
    title: string;
    body: string;
    chatId?: string;
    dedupKey?: string;
    isCall?: boolean;
    sound?: boolean;
    vibrate?: boolean;
  }) => Promise<{ shown: boolean; reason?: string }>;
  consumePendingChatId: () => Promise<{ chatId: string }>;
  consumePendingCall: () => Promise<{
    hasCall: boolean;
    callId?: string;
    callerId?: string;
    callerName?: string;
    callerHandle?: string;
    type?: string;
    autoAccept?: boolean;
  }>;
  cancelCallNotification: () => Promise<void>;
  canUseDeviceAuth: () => Promise<{ available: boolean }>;
  authenticateDevice: (opts: {
    title?: string;
    subtitle?: string;
  }) => Promise<{ ok: boolean; reason?: string }>;
  setStatusBarStyle: (opts: { dark: boolean }) => Promise<void>;
  openEmail: (opts: { to: string; subject: string; body?: string }) => Promise<void>;
  saveFileToDownloads: (opts: {
    fileName: string;
    mimeType: string;
    dataBase64: string;
    folder: 'pictures' | 'movies' | 'downloads';
  }) => Promise<{ saved: boolean; location: string }>;
  startScreenShare: () => Promise<{ started: boolean }>;
  stopScreenShare: () => Promise<void>;
  setCallAudioRoute: (opts: { active: boolean; speaker: boolean }) => Promise<{
    active?: boolean;
    speaker?: boolean;
    applied?: boolean;
  }>;
  getFcmToken: () => Promise<{ token: string; deviceId: string }>;
  setActiveChatId: (opts: { chatId: string }) => Promise<void>;
  syncPushPrefs: (opts: {
    uid: string;
    deviceId: string;
    idToken: string;
    refreshToken: string;
    tokenExpiryMs: number;
    apiKey: string;
    projectId: string;
    sound: boolean;
    vibrate: boolean;
    callAlerts: boolean;
    blockedIds: string[];
  }) => Promise<void>;
  clearPushPrefs: () => Promise<void>;
  canUseFullScreenIntent: () => Promise<{ allowed: boolean }>;
  requestFullScreenIntentPermission: () => Promise<void>;
  getAppVersionInfo: () => Promise<{ versionName: string; versionCode: number }>;
  canInstallUpdates: () => Promise<{ allowed: boolean }>;
  openInstallPermissionSettings: () => Promise<void>;
  downloadUpdate: (opts: {
    url: string;
    expectedSize?: number;
  }) => Promise<{ downloaded: boolean; size: number; canInstall: boolean }>;
  installDownloadedUpdate: () => Promise<{
    launched: boolean;
    needsPermission?: boolean;
    error?: string;
  }>;
  addListener(
    eventName: 'screenFrame',
    cb: (ev: { data: string }) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'screenStopped',
    cb: () => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'fcmToken',
    cb: (ev: { token: string; deviceId: string }) => void
  ): Promise<PluginListenerHandle>;
  addListener(
    eventName: 'updateProgress',
    cb: (ev: { received: number; total: number; percent: number }) => void
  ): Promise<PluginListenerHandle>;
}

const TextifyNative = registerPlugin<TextifyNativePluginInterface>('TextifyNative');

declare global {
  interface Window {
    __textifyOpenChat?: (chatId: string) => void;
    __textifyIncomingCall?: (payload: Partial<PendingCallPayload> & { callId?: string }) => void;
    __textifyResume?: () => void;
  }
}

export function isNativeAndroid(): boolean {
  return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
}

export async function isSystemNotificationsEnabled(): Promise<boolean> {
  try {
    if (isNativeAndroid()) {
      const res = await TextifyNative.isNotificationsEnabled();
      return Boolean(res?.enabled);
    }
    if (typeof Notification !== 'undefined') {
      return Notification.permission === 'granted';
    }
  } catch {
    // Ignore
  }
  return false;
}

export async function requestSystemNotificationPermission(): Promise<void> {
  try {
    if (isNativeAndroid()) {
      await TextifyNative.requestNotifications();
      return;
    }
    if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
      await Notification.requestPermission().catch(() => {});
    }
  } catch {
    // Ignore
  }
}

export async function showSystemNotification(params: {
  title: string;
  body: string;
  chatId?: string;
  dedupKey?: string;
  isCall?: boolean;
  sound?: boolean;
  vibrate?: boolean;
}): Promise<{ shown: boolean; reason?: string }> {
  try {
    if (isNativeAndroid()) {
      return await TextifyNative.showNotification({
        title: params.title,
        body: params.body,
        chatId: params.chatId || '',
        dedupKey: params.dedupKey || '',
        isCall: Boolean(params.isCall),
        sound: params.sound ?? true,
        vibrate: params.vibrate ?? true,
      });
    }
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      const n = new Notification(params.title, {
        body: params.body,
        icon: '/textify-logo-512.png',
        tag: params.chatId || (params.isCall ? 'textify-call' : 'textify-msg'),
        silent: params.sound === false,
      });
      if (params.chatId) {
        n.onclick = () => {
          window.focus();
          window.__textifyOpenChat?.(params.chatId!);
          n.close();
        };
      }
      return { shown: true };
    }
    return { shown: false, reason: 'permission_denied' };
  } catch (err) {
    return { shown: false, reason: err instanceof Error ? err.message : 'failed' };
  }
}

export async function consumePendingNotificationChatId(): Promise<string> {
  try {
    if (isNativeAndroid()) {
      const res = await TextifyNative.consumePendingChatId();
      return res?.chatId || '';
    }
  } catch {
    // Ignore
  }
  return '';
}

export async function consumePendingCall(): Promise<PendingCallPayload | null> {
  try {
    if (!isNativeAndroid()) return null;
    const res = await TextifyNative.consumePendingCall();
    if (res?.hasCall && res.callId) {
      return {
        callId: res.callId,
        callerId: res.callerId || '',
        callerName: res.callerName || 'Friend',
        callerHandle: res.callerHandle || '@friend',
        type: res.type === 'video' ? 'video' : 'voice',
        autoAccept: Boolean(res.autoAccept),
      };
    }
  } catch {
    // Ignore
  }
  return null;
}

export async function cancelNativeCallNotification(): Promise<void> {
  try {
    if (isNativeAndroid()) {
      await TextifyNative.cancelCallNotification();
    }
  } catch {
    // Ignore
  }
}

export async function canUseNativeDeviceAuth(): Promise<boolean> {
  try {
    if (isNativeAndroid()) {
      const res = await TextifyNative.canUseDeviceAuth();
      return Boolean(res?.available);
    }
  } catch {
    // Ignore
  }
  return false;
}

export async function authenticateNativeDevice(opts: {
  title?: string;
  subtitle?: string;
}): Promise<{ ok: boolean; reason?: string }> {
  if (!isNativeAndroid()) return { ok: false, reason: 'unavailable' };
  try {
    const res = await TextifyNative.authenticateDevice({
      title: opts.title || 'Unlock Textify',
      subtitle: opts.subtitle || 'Confirm your fingerprint, face, or phone PIN',
    });
    return { ok: Boolean(res?.ok), reason: res?.reason };
  } catch {
    return { ok: false, reason: 'failed' };
  }
}

export async function syncNativeStatusBar(dark: boolean): Promise<void> {
  try {
    if (isNativeAndroid()) {
      await TextifyNative.setStatusBarStyle({ dark });
    }
  } catch {
    // Ignore
  }
}

export async function getNativeFcmToken(): Promise<{ token: string; deviceId: string } | null> {
  if (!isNativeAndroid()) return null;
  try {
    const res = await TextifyNative.getFcmToken();
    if (res?.token && res?.deviceId) {
      return { token: res.token, deviceId: res.deviceId };
    }
    return null;
  } catch {
    return null;
  }
}

export async function listenFcmTokenRefresh(
  cb: (info: { token: string; deviceId: string }) => void
): Promise<() => void> {
  if (!isNativeAndroid()) return () => {};
  try {
    const handle = await TextifyNative.addListener('fcmToken', (ev) => {
      if (ev?.token && ev?.deviceId) {
        cb({ token: ev.token, deviceId: ev.deviceId });
      }
    });
    return () => {
      void handle.remove();
    };
  } catch {
    return () => {};
  }
}

export async function setNativeActiveChatId(chatId: string): Promise<void> {
  try {
    if (isNativeAndroid()) {
      await TextifyNative.setActiveChatId({ chatId: chatId || '' });
    }
  } catch {
    // Ignore
  }
}

export async function syncNativePushPrefs(params: {
  uid: string;
  deviceId: string;
  idToken: string;
  refreshToken: string;
  tokenExpiryMs: number;
  apiKey: string;
  projectId: string;
  sound: boolean;
  vibrate: boolean;
  callAlerts: boolean;
  blockedIds: string[];
}): Promise<void> {
  try {
    if (isNativeAndroid()) {
      await TextifyNative.syncPushPrefs(params);
    }
  } catch {
    // Ignore
  }
}

export async function clearNativePushPrefs(): Promise<void> {
  try {
    if (isNativeAndroid()) {
      await TextifyNative.clearPushPrefs();
    }
  } catch {
    // Ignore
  }
}

export async function canUseFullScreenCallAlerts(): Promise<boolean> {
  try {
    if (isNativeAndroid()) {
      const res = await TextifyNative.canUseFullScreenIntent();
      return Boolean(res?.allowed);
    }
  } catch {
    // Ignore
  }
  return true;
}

export async function requestFullScreenCallPermission(): Promise<void> {
  try {
    if (isNativeAndroid()) {
      await TextifyNative.requestFullScreenIntentPermission();
    }
  } catch {
    // Ignore
  }
}

export async function startNativeScreenShare(): Promise<boolean> {
  if (!isNativeAndroid()) return false;
  const res = await TextifyNative.startScreenShare();
  return Boolean(res?.started);
}

export async function stopNativeScreenShare(): Promise<void> {
  if (!isNativeAndroid()) return;
  await TextifyNative.stopScreenShare().catch(() => {});
}

export async function setNativeCallAudioRoute(active: boolean, speaker: boolean): Promise<void> {
  if (!isNativeAndroid()) return;
  await TextifyNative.setCallAudioRoute({ active, speaker }).catch(() => {});
}

export async function listenNativeScreenShare(handlers: {
  onFrame: (dataUrl: string) => void;
  onStopped: () => void;
}): Promise<() => void> {
  if (!isNativeAndroid()) return () => {};
  const h1 = await TextifyNative.addListener('screenFrame', (ev) => {
    if (ev?.data) handlers.onFrame(ev.data);
  });
  const h2 = await TextifyNative.addListener('screenStopped', () => {
    handlers.onStopped();
  });
  return () => {
    void h1.remove();
    void h2.remove();
  };
}

export async function getNativeAppVersionInfo(): Promise<{
  versionName: string;
  versionCode: number;
} | null> {
  if (!isNativeAndroid()) return null;
  try {
    return await TextifyNative.getAppVersionInfo();
  } catch {
    return null;
  }
}

export async function canInstallNativeUpdates(): Promise<boolean> {
  if (!isNativeAndroid()) return false;
  try {
    const res = await TextifyNative.canInstallUpdates();
    return Boolean(res?.allowed);
  } catch {
    return false;
  }
}

export async function openNativeInstallPermissionSettings(): Promise<void> {
  if (!isNativeAndroid()) return;
  await TextifyNative.openInstallPermissionSettings().catch(() => {});
}

export async function downloadNativeUpdate(
  url: string,
  expectedSize = 0
): Promise<{ downloaded: boolean; size: number; canInstall: boolean }> {
  return TextifyNative.downloadUpdate({ url, expectedSize });
}

export async function installNativeDownloadedUpdate(): Promise<{
  launched: boolean;
  needsPermission?: boolean;
  error?: string;
}> {
  if (!isNativeAndroid()) return { launched: false, error: 'Unsupported platform' };
  try {
    return await TextifyNative.installDownloadedUpdate();
  } catch (err) {
    return {
      launched: false,
      error: err instanceof Error ? err.message : 'Could not open installer',
    };
  }
}

export async function listenNativeUpdateProgress(
  cb: (ev: { received: number; total: number; percent: number }) => void
): Promise<() => void> {
  if (!isNativeAndroid()) return () => {};
  try {
    const handle = await TextifyNative.addListener('updateProgress', (ev) => {
      cb({
        received: Number(ev?.received ?? 0),
        total: Number(ev?.total ?? 0),
        percent: Number(ev?.percent ?? 0),
      });
    });
    return () => {
      void handle.remove();
    };
  } catch {
    return () => {};
  }
}

export const SUPPORT_EMAIL = 'anupsoni.in@gmail.com';

async function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const s = String(reader.result || '');
      const idx = s.indexOf(',');
      resolve(idx >= 0 ? s.slice(idx + 1) : s);
    };
    reader.onerror = () => reject(new Error('Could not read file bytes'));
    reader.readAsDataURL(blob);
  });
}

/**
 * Saves an attachment directly to the phone's Gallery (Pictures/Textify or Movies/Textify)
 * or Downloads/Textify folder via Android MediaStore — solving Android WebView ignoring <a download>!
 * Falls back cleanly to standard browser download on desktop/web.
 */
export async function saveFileToDevice(
  fileName: string,
  mimeType: string | undefined,
  url: string
): Promise<{ saved: boolean; location: string; error?: string }> {
  const safeMime = mimeType || 'application/octet-stream';
  const folder: 'pictures' | 'movies' | 'downloads' = safeMime.startsWith('image/')
    ? 'pictures'
    : safeMime.startsWith('video/')
      ? 'movies'
      : 'downloads';

  if (isNativeAndroid()) {
    try {
      let base64 = '';
      if (url.startsWith('data:')) {
        const comma = url.indexOf(',');
        base64 = comma >= 0 ? url.slice(comma + 1) : url;
      } else {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`Download failed (${res.status})`);
        base64 = await blobToBase64(await res.blob());
      }
      const result = await TextifyNative.saveFileToDownloads({
        fileName,
        mimeType: safeMime,
        dataBase64: base64,
        folder,
      });
      return { saved: Boolean(result?.saved), location: result?.location || `Downloads/Textify/${fileName}` };
    } catch (err) {
      return {
        saved: false,
        location: '',
        error: err instanceof Error ? err.message : 'Could not save file on device',
      };
    }
  }

  // Standard web browser download
  try {
    let href = url;
    let revoke = false;
    if (url.startsWith('data:')) {
      const bin = atob(url.split(',')[1] || '');
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
      href = URL.createObjectURL(new Blob([bytes], { type: safeMime }));
      revoke = true;
    }
    const a = document.createElement('a');
    a.href = href;
    a.download = fileName;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    document.body.appendChild(a);
    a.click();
    a.remove();
    if (revoke) window.setTimeout(() => URL.revokeObjectURL(href), 4000);
    return { saved: true, location: `Downloads/${fileName}` };
  } catch (err) {
    return {
      saved: false,
      location: '',
      error: err instanceof Error ? err.message : 'Could not download file',
    };
  }
}

export async function openSupportEmail(subject = 'Textify App Support', body = ''): Promise<boolean> {
  try {
    if (isNativeAndroid()) {
      await TextifyNative.openEmail({ to: SUPPORT_EMAIL, subject, body });
      return true;
    }
  } catch {
    // Fall through to mailto: link
  }
  try {
    const url = `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    window.location.href = url;
    return true;
  } catch {
    return false;
  }
}
