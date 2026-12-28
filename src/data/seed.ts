import type { TextifyState } from '../types';

export const APP_VERSION = '1.0.0';

export const SEED_STATE: TextifyState = {
  profile: {
    uid: 'guest',
    name: 'Textify User',
    email: '',
    username: '@user',
    bio: 'Simple. Private. Fast.',
    avatar: '',
  },
  welcomeDismissed: false,
  blockedContactIds: [],
  settings: {
    theme: 'light',
    fontSize: 'medium',
    chatWallpaper: true,
    messageSounds: true,
    vibration: true,
    callAlerts: true,
    readReceipts: true,
    lastSeenVisible: true,
    appLock: false,
    twoStep: true,
    autoDownloadWifi: true,
    language: 'English',
    simulatedReplies: false,
  },
  chats: [],
  calls: [],
};
