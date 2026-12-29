import { initializeApp, getApps, getApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';
import {
  disableNetwork,
  enableNetwork,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
} from 'firebase/firestore';
import { getStorage } from 'firebase/storage';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY as string,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN as string,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID as string,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET as string,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID as string,
  appId: import.meta.env.VITE_FIREBASE_APP_ID as string,
};

export const isFirebaseConfigured = Boolean(
  firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.appId
);

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);

export const auth = getAuth(app);

let dbInstance;
try {
  // experimentalAutoDetectLongPolling prevents stalled WebChannel streams on
  // Android WebView and Indian mobile carrier NAT (Jio / Airtel).
  dbInstance = initializeFirestore(app, {
    experimentalAutoDetectLongPolling: true,
    localCache: persistentLocalCache({
      tabManager: persistentMultipleTabManager(),
    }),
  });
} catch {
  dbInstance = getFirestore(app);
}

export const db = dbInstance;
export const storage = getStorage(app);
export const appConfig = firebaseConfig;

let reconnecting = false;
/**
 * Forces Firestore to tear down any half-open/frozen WebChannel socket after
 * Android background resume and immediately reconnect.
 */
export async function reconnectFirestore(): Promise<void> {
  if (!isFirebaseConfigured || reconnecting) return;
  reconnecting = true;
  try {
    await disableNetwork(db).catch(() => {});
    await new Promise((r) => setTimeout(r, 150));
    await enableNetwork(db).catch(() => {});
  } finally {
    reconnecting = false;
  }
}
