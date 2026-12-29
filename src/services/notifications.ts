import { Capacitor, registerPlugin } from '@capacitor/core';

/**
 * Native Android + Web notification & Gmail helper for Textify.
 * Uses the registered Capacitor plugin `TextifyNative` on Android (guaranteed ready before frame #1!)
 * and falls back gracefully to the Web Notification API and mailto: in browsers.
 */

interface TextifyNativePluginInterface {
  isNotificationsEnabled: () => Promise<{ enabled: boolean }>;
  requestNotifications: () => Promise<{ enabled?: boolean; requested?: boolean; openedSettings?: boolean }>;
  showNotification: (opts: {
    title: string;
    body: string;
    chatId?: string;
    isCall?: boolean;
    sound?: boolean;
    vibrate?: boolean;
  }) => Promise<{ shown: boolean; reason?: string }>;
  consumePendingChatId: () => Promise<{ chatId: string }>;
  setStatusBarStyle: (opts: { dark: boolean }) => Promise<void>;
  openEmail: (opts: { to: string; subject: string; body?: string }) => Promise<void>;
}

const TextifyNative = registerPlugin<TextifyNativePluginInterface>('TextifyNative');

declare global {
  interface Window {
    __textifyOpenChat?: (chatId: string) => void;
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

export async function syncNativeStatusBar(dark: boolean): Promise<void> {
  try {
    if (isNativeAndroid()) {
      await TextifyNative.setStatusBarStyle({ dark });
    }
  } catch {
    // Ignore
  }
}

export const SUPPORT_EMAIL = 'anupsoni.in@gmail.com';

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
