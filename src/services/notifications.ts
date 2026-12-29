/**
 * Native Android + Web notification helper for Textify.
 * Uses window.TextifyNative (injected in MainActivity.java on Android) with zero npm deps,
 * and falls back gracefully to the Web Notification API in browsers.
 */

interface TextifyNativeBridge {
  showNotification: (title: string, body: string, chatId: string, isCall: boolean) => void;
  isNotificationsEnabled: () => boolean;
  requestNotifications: () => void;
  consumePendingChatId: () => string;
}

declare global {
  interface Window {
    TextifyNative?: TextifyNativeBridge;
    __textifyOpenChat?: (chatId: string) => void;
  }
}

export function isNativeAndroid(): boolean {
  return Boolean(window.TextifyNative);
}

export function isSystemNotificationsEnabled(): boolean {
  try {
    if (window.TextifyNative) {
      return Boolean(window.TextifyNative.isNotificationsEnabled());
    }
    if (typeof Notification !== 'undefined') {
      return Notification.permission === 'granted';
    }
  } catch {
    // Ignore
  }
  return false;
}

export function requestSystemNotificationPermission(): void {
  try {
    if (window.TextifyNative) {
      window.TextifyNative.requestNotifications();
      return;
    }
    if (typeof Notification !== 'undefined' && Notification.permission === 'default') {
      void Notification.requestPermission().catch(() => {});
    }
  } catch {
    // Ignore
  }
}

export function showSystemNotification(params: {
  title: string;
  body: string;
  chatId?: string;
  isCall?: boolean;
}): void {
  try {
    if (window.TextifyNative) {
      window.TextifyNative.showNotification(
        params.title,
        params.body,
        params.chatId || '',
        Boolean(params.isCall)
      );
      return;
    }
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      const n = new Notification(params.title, {
        body: params.body,
        icon: '/textify-logo-512.png',
        tag: params.chatId || (params.isCall ? 'textify-call' : 'textify-msg'),
      });
      if (params.chatId) {
        n.onclick = () => {
          window.focus();
          window.__textifyOpenChat?.(params.chatId!);
          n.close();
        };
      }
    }
  } catch {
    // Non-fatal
  }
}

export function consumePendingNotificationChatId(): string {
  try {
    if (window.TextifyNative) {
      return window.TextifyNative.consumePendingChatId() || '';
    }
  } catch {
    // Ignore
  }
  return '';
}
