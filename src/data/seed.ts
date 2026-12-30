import type { TextifyState } from '../types';

export const APP_VERSION = '1.1.9';

/**
 * Clean default local preferences state.
 * All users, friends, chats, messages, and call logs live in Firebase (textify-9ba00).
 */
export const SEED_STATE: TextifyState = {
  profile: {
    uid: '',
    name: '',
    email: '',
    username: '',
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
    twoStep: false,
    autoDownloadWifi: true,
    language: 'English',
    simulatedReplies: false,
    backgroundService: true,
  },
  chats: [],
  calls: [],
};
