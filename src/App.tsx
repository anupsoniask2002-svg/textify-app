import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, onIdTokenChanged } from 'firebase/auth';
import { appConfig, auth, isFirebaseConfigured, reconnectFirestore } from './services/firebase';
import {
  addGroupMembers,
  answerLiveWebRtcCall,
  clearRemoteChat,
  configureRelayHooks,
  createGroupChat,
  deleteCallRecord,
  deleteCurrentAccount,
  deleteMessageForMe,
  deleteMessagesForMe,
  deleteRemoteMessage,
  deleteRemoteMessages,
  ensureUserProfile,
  findUserByQuery,
  flushLocalOutbox,
  getCallById,
  isSignupInProgress,
  leaveGroupChat,
  loginWithEmail,
  logoutUser,
  markChatRead,
  openOrCreateDirectChat,
  registerUserDeviceToken,
  reloadAndCheckVerified,
  removeFriendAndChat,
  resendVerificationEmail,
  resetPassword,
  sendFileMessage,
  sendStickerMessage,
  sendTextMessage,
  setChatTyping,
  setUserPresence,
  signUpWithEmail,
  startLiveWebRtcCall,
  subscribeCallHistory,
  subscribeChats,
  subscribeIncomingCalls,
  subscribeMessages,
  subscribeUserPresence,
  unregisterUserDeviceToken,
  updateCallStatus,
  updateRemoteBlockedIds,
  updateRemoteUserProfile,
  updateUserDeviceCallAlerts,
  type LiveCallController,
} from './services/firebaseService';
import { deleteOwnerLocalData, openLocalDb } from './services/localDb';
import { loadLocalState, saveLocalState } from './services/storage';
import { clearAllLockData } from './services/lock';
import { playMessageChime, triggerHaptic, unlockAudio } from './services/imageUtils';
import {
  cancelNativeCallNotification,
  clearNativePushPrefs,
  consumePendingCall,
  consumePendingNotificationChatId,
  getNativeFcmToken,
  isNativeAndroid,
  listenFcmTokenRefresh,
  requestSystemNotificationPermission,
  setNativeActiveChatId,
  setNativeCallAudioRoute,
  showSystemNotification,
  syncNativePushPrefs,
  syncNativeStatusBar,
  type PendingCallPayload,
} from './services/notifications';
import { clearPushQueue, flushPushQueue, isPushRelayConfigured } from './services/pushRelay';
import {
  checkForAppUpdate,
  dismissUpdateTag,
  type AppUpdateInfo,
} from './services/updater';
import type {
  ActiveCallSession,
  AppSettings,
  CallRecord,
  CallType,
  ChatMessage,
  ChatThread,
  HomeTab,
  IncomingCallDoc,
  ParticipantProfile,
  ScreenRoute,
  UserProfile,
} from './types';
import { SplashScreen } from './screens/SplashScreen';
import { AuthScreen } from './screens/AuthScreen';
import { HomeScreen } from './screens/HomeScreen';
import { ChatScreen } from './screens/ChatScreen';
import { MiniCallBar } from './components/MiniCallBar';
import { IncomingCallModal } from './components/IncomingCallModal';
import { MessageBanner, type MessageBannerData } from './components/MessageBanner';
import { LockScreen } from './components/LockScreen';
import { Toast } from './components/Toast';
import { adminLogin } from './services/adminService';

const CallScreen = lazy(() =>
  import('./screens/CallScreen').then((m) => ({ default: m.CallScreen }))
);
const CallDetailsScreen = lazy(() =>
  import('./screens/CallDetailsScreen').then((m) => ({ default: m.CallDetailsScreen }))
);
const SettingsScreen = lazy(() =>
  import('./screens/SettingsScreen').then((m) => ({ default: m.SettingsScreen }))
);
const FriendProfileModal = lazy(() =>
  import('./components/FriendProfileModal').then((m) => ({ default: m.FriendProfileModal }))
);
const CreateGroupModal = lazy(() =>
  import('./components/CreateGroupModal').then((m) => ({ default: m.CreateGroupModal }))
);
const QrModal = lazy(() =>
  import('./components/QrScannerModal').then((m) => ({ default: m.QrModal }))
);
const ProfileEditModal = lazy(() =>
  import('./components/AppModals').then((m) => ({ default: m.ProfileEditModal }))
);
const AdminPanel = lazy(() =>
  import('./components/AdminPanel').then((m) => ({ default: m.AdminPanel }))
);
const UpdateModal = lazy(() =>
  import('./components/UpdateModal').then((m) => ({ default: m.UpdateModal }))
);

const CACHED_PROFILE_KEY = 'textify_cached_profile_v1';

function readCachedProfile(uid: string): UserProfile | null {
  try {
    const raw = window.localStorage.getItem(CACHED_PROFILE_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as UserProfile;
    return p && p.uid === uid ? p : null;
  } catch {
    return null;
  }
}

function writeCachedProfile(p: UserProfile | null): void {
  try {
    if (!p) {
      window.localStorage.removeItem(CACHED_PROFILE_KEY);
      return;
    }
    // Strip oversized avatar from localStorage cache if huge; fresh copy refreshes in background
    window.localStorage.setItem(CACHED_PROFILE_KEY, JSON.stringify(p));
  } catch {
    // Ignore quota issues
  }
}

export const App: React.FC = () => {
  const initialLocal = useMemo(() => loadLocalState(), []);
  const [settings, setSettings] = useState<AppSettings>(initialLocal.settings);
  const [welcomeDismissed, setWelcomeDismissed] = useState(initialLocal.welcomeDismissed);
  const [blockedIds, setBlockedIds] = useState<string[]>(initialLocal.blockedContactIds);

  const [splashDone, setSplashDone] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [emailVerified, setEmailVerified] = useState<boolean>(false);
  const [appLocked, setAppLocked] = useState<boolean>(() => Boolean(initialLocal.settings.appLock));
  const [connectingPendingCall, setConnectingPendingCall] = useState<PendingCallPayload | null>(null);

  const [route, setRoute] = useState<ScreenRoute>({ name: 'splash' });
  const [homeTab, setHomeTab] = useState<HomeTab>('chats');

  const [chats, setChats] = useState<ChatThread[]>([]);
  const [chatsLoaded, setChatsLoaded] = useState(false);
  const [fcmRegistered, setFcmRegistered] = useState(false);
  const [activeMessages, setActiveMessages] = useState<ChatMessage[]>([]);
  const [peerPresence, setPeerPresence] = useState<{
    online: boolean;
    lastSeen: string;
    name?: string;
    avatar?: string;
    deleted?: boolean;
  } | null>(null);
  const [calls, setCalls] = useState<CallRecord[]>([]);
  const [incomingCall, setIncomingCall] = useState<IncomingCallDoc | null>(null);

  const [activeCall, setActiveCall] = useState<ActiveCallSession | null>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const [remoteScreenFrame, setRemoteScreenFrame] = useState<string | null>(null);
  const [localScreenPreview, setLocalScreenPreview] = useState<string | null>(null);
  const [peerScreenSharing, setPeerScreenSharing] = useState<boolean>(false);
  const callCtrlRef = useRef<LiveCallController | null>(null);
  const callAttemptIdRef = useRef<number>(0);
  const lastHiddenAtRef = useRef<number>(0);
  const prevMsgCountRef = useRef<number>(0);

  const [qrOpen, setQrOpen] = useState(false);
  const [createGroupOpen, setCreateGroupOpen] = useState(false);
  const [editProfileOpen, setEditProfileOpen] = useState(false);
  const [friendProfileChatId, setFriendProfileChatId] = useState<string | null>(null);
  const [msgBanner, setMsgBanner] = useState<MessageBannerData | null>(null);
  const [typingNowMs, setTypingNowMs] = useState<number>(() => Date.now());
  const [availableUpdate, setAvailableUpdate] = useState<AppUpdateInfo | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Refs to keep Firestore listeners stable without missing or duplicating notifications
  const activeChatIdRef = useRef<string>('');
  const blockedIdsRef = useRef<string[]>(blockedIds);
  const settingsRef = useRef<AppSettings>(settings);
  const activeCallRef = useRef<ActiveCallSession | null>(activeCall);
  const incomingCallRef = useRef<IncomingCallDoc | null>(incomingCall);
  const nativeIncomingIdRef = useRef<string>('');
  const connectingPendingCallRef = useRef<PendingCallPayload | null>(connectingPendingCall);
  const screenBackHandlerRef = useRef<(() => boolean) | null>(null);
  const fcmInfoRef = useRef<{ token: string; deviceId: string } | null>(null);
  const nativeFcmActiveRef = useRef<boolean>(false);
  const chatsInitializedRef = useRef(false);
  const seenChatTimesRef = useRef<Map<string, number>>(new Map());
  const seenChatTextsRef = useRef<Map<string, string>>(new Map());
  const seenChatMsgIdsRef = useRef<Map<string, string>>(new Map());

  const chatsRef = useRef<ChatThread[]>(chats);
  const notifiedMsgIdsRef = useRef<Set<string>>(new Set());

  blockedIdsRef.current = blockedIds;
  settingsRef.current = settings;
  activeCallRef.current = activeCall;
  incomingCallRef.current = incomingCall;
  connectingPendingCallRef.current = connectingPendingCall;
  chatsRef.current = chats;
  nativeFcmActiveRef.current = isNativeAndroid() && isPushRelayConfigured && fcmRegistered;

  const registerBackHandler = useCallback((fn: () => boolean) => {
    screenBackHandlerRef.current = fn;
    return () => {
      if (screenBackHandlerRef.current === fn) {
        screenBackHandlerRef.current = null;
      }
    };
  }, []);

  const showToast = useCallback((msg: string) => setToast(msg), []);

  // Persist local UI prefs
  useEffect(() => {
    saveLocalState({
      ...initialLocal,
      settings,
      welcomeDismissed,
      blockedContactIds: blockedIds,
    });
  }, [settings, welcomeDismissed, blockedIds, initialLocal]);

  // Theme tokens
  useEffect(() => {
    const root = document.documentElement;
    const apply = () => {
      const dark =
        settings.theme === 'dark' ||
        (settings.theme === 'system' &&
          window.matchMedia('(prefers-color-scheme: dark)').matches);
      root.dataset.theme = dark ? 'dark' : 'light';
      const metaTheme = document.querySelector('meta[name="theme-color"]');
      if (metaTheme) metaTheme.setAttribute('content', dark ? '#16110E' : '#FFFBF6');
      void syncNativeStatusBar(dark);
    };
    apply();
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [settings.theme]);

  // Unlock Web Audio on first touch/click so chimes play reliably on Android WebView
  useEffect(() => {
    const onFirstGesture = () => {
      unlockAudio();
      window.removeEventListener('pointerdown', onFirstGesture);
    };
    window.addEventListener('pointerdown', onFirstGesture, { passive: true });
    return () => window.removeEventListener('pointerdown', onFirstGesture);
  }, []);

  // Hardware Android Back button integration via MainActivity.java
  useEffect(() => {
    const handler = (): boolean => {
      if (
        profile &&
        emailVerified &&
        settings.appLock &&
        appLocked &&
        !incomingCall &&
        !(activeCall && !activeCall.minimized) &&
        !connectingPendingCall
      ) {
        return false;
      }
      if (availableUpdate) {
        setAvailableUpdate(null);
        return true;
      }
      if (friendProfileChatId) {
        setFriendProfileChatId(null);
        return true;
      }
      if (editProfileOpen) {
        setEditProfileOpen(false);
        return true;
      }
      if (createGroupOpen) {
        setCreateGroupOpen(false);
        return true;
      }
      if (qrOpen) {
        setQrOpen(false);
        return true;
      }
      if (activeCall && !activeCall.minimized) {
        setActiveCall((prev) => (prev ? { ...prev, minimized: true } : null));
        return true;
      }
      if (screenBackHandlerRef.current?.()) {
        return true;
      }
      if (route.name === 'chat' || route.name === 'settings') {
        setRoute({ name: 'home' });
        return true;
      }
      if (route.name === 'call-details') {
        setHomeTab('calls');
        setRoute({ name: 'home' });
        return true;
      }
      return false;
    };
    (window as unknown as { __textifyHandleBack?: () => boolean }).__textifyHandleBack = handler;
    return () => {
      delete (window as unknown as { __textifyHandleBack?: () => boolean }).__textifyHandleBack;
    };
  }, [
    profile,
    emailVerified,
    settings.appLock,
    appLocked,
    incomingCall,
    connectingPendingCall,
    availableUpdate,
    friendProfileChatId,
    editProfileOpen,
    createGroupOpen,
    qrOpen,
    activeCall,
    route.name,
  ]);

  // Listen to Firebase Auth state (skip racing during signUpWithEmail!)
  useEffect(() => {
    if (!isFirebaseConfigured) {
      setAuthReady(true);
      return;
    }
    const unsub = onAuthStateChanged(auth, async (user) => {
      if (isSignupInProgress()) return;
      if (user) {
        const cached = readCachedProfile(user.uid);
        // Fast path: unlock UI immediately (< 5 ms!) for already-verified returning users,
        // then refresh Auth + Firestore profile silently in the background!
        if (user.emailVerified) {
          const instantProfile: UserProfile = cached ?? {
            uid: user.uid,
            name: user.displayName || 'Textify User',
            email: (user.email || '').toLowerCase(),
            username: `@${user.uid.slice(0, 6).toLowerCase()}`,
            bio: 'Simple. Private. Fast.',
            avatar: '',
            online: true,
            emailVerified: true,
          };
          setProfile(instantProfile);
          setEmailVerified(true);
          if (instantProfile.blockedIds?.length) {
            setBlockedIds(instantProfile.blockedIds);
          }
          setAuthReady(true);

          // Non-blocking background refresh
          void (async () => {
            try {
              await user.reload().catch(() => {});
              const fresh = await ensureUserProfile(user);
              setProfile(fresh);
              writeCachedProfile(fresh);
              setEmailVerified(Boolean(user.emailVerified));
              if (fresh.blockedIds?.length) {
                setBlockedIds(fresh.blockedIds);
              }
              void setUserPresence(user.uid, true).catch(() => {});
            } catch {
              // Keep cached profile smoothly offline
            }
          })();
          return;
        }

        try {
          await user.reload().catch(() => {});
          const p = await ensureUserProfile(user);
          setProfile(p);
          writeCachedProfile(p);
          setEmailVerified(Boolean(user.emailVerified));
          if (p.blockedIds?.length) {
            setBlockedIds(p.blockedIds);
          }
          void setUserPresence(user.uid, true).catch(() => {});
        } catch {
          setProfile({
            uid: user.uid,
            name: user.displayName || 'Textify User',
            email: (user.email || '').toLowerCase(),
            username: `@${user.uid.slice(0, 6).toLowerCase()}`,
            bio: 'Simple. Private. Fast.',
            avatar: '',
            online: true,
            emailVerified: user.emailVerified,
          });
          setEmailVerified(Boolean(user.emailVerified));
        }
      } else {
        writeCachedProfile(null);
        setProfile(null);
        setEmailVerified(false);
        setChats([]);
        setChatsLoaded(false);
        setFcmRegistered(false);
        fcmInfoRef.current = null;
        setCalls([]);
        setActiveMessages([]);
        setIncomingCall(null);
      }
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  // Presence heartbeat on tab hide/close
  useEffect(() => {
    if (!profile || !emailVerified || !settings.lastSeenVisible) return;
    const onVis = () => void setUserPresence(profile.uid, !document.hidden).catch(() => {});
    const onUnload = () => void setUserPresence(profile.uid, false).catch(() => {});
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('beforeunload', onUnload);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('beforeunload', onUnload);
    };
  }, [profile?.uid, emailVerified, settings.lastSeenVisible]);

  // Route guard: enforce Splash -> Auth -> Email Verify -> Home
  useEffect(() => {
    if (!splashDone || !authReady) return;
    if (!profile || !emailVerified) {
      if (route.name !== 'auth') setRoute({ name: 'auth' });
      return;
    }
    if (route.name === 'splash' || route.name === 'auth') {
      setRoute({ name: 'home' });
    }
  }, [splashDone, authReady, profile, emailVerified, route.name]);

  // Subscribe to real-time chats (IndexedDB-first!), call history, and incoming WebRTC calls
  useEffect(() => {
    if (!profile || !emailVerified) return;
    chatsInitializedRef.current = false;
    setChatsLoaded(false);
    seenChatTimesRef.current.clear();
    seenChatTextsRef.current.clear();
    seenChatMsgIdsRef.current.clear();
    notifiedMsgIdsRef.current.clear();
    requestSystemNotificationPermission();
    void openLocalDb().then(() => flushLocalOutbox(profile.uid));

    configureRelayHooks({
      getActiveChatId: () => (document.hidden ? '' : activeChatIdRef.current),
      getReadReceipts: () => settingsRef.current.readReceipts,
      onIncomingMessage: ({ chatId, msgId, senderId, senderName, preview }) => {
        if (!msgId || notifiedMsgIdsRef.current.has(msgId)) return;
        notifiedMsgIdsRef.current.add(msgId);
        if (notifiedMsgIdsRef.current.size > 400) {
          const oldest = notifiedMsgIdsRef.current.values().next().value;
          if (oldest) notifiedMsgIdsRef.current.delete(oldest);
        }
        const chatMeta = chatsRef.current.find((c) => c.id === chatId);
        const peerId = chatMeta?.peerUid || senderId;
        if (blockedIdsRef.current.includes(peerId) || blockedIdsRef.current.includes(senderId)) {
          return;
        }
        if (activeChatIdRef.current === chatId && !document.hidden) return;
        const cur = settingsRef.current;
        const title = chatMeta?.name || senderName || 'Textify';
        const body = preview || 'New message';
        playMessageChime(cur.messageSounds);
        triggerHaptic(cur.vibration, [100, 50, 100]);
        if (!document.hidden) {
          setMsgBanner({
            id: Date.now() + Math.random(),
            chatId,
            senderName: title,
            preview: body,
            avatar: chatMeta?.avatar,
          });
        }
        if (!nativeFcmActiveRef.current) {
          void showSystemNotification({
            title,
            body,
            chatId,
            dedupKey: msgId,
            isCall: false,
            sound: cur.messageSounds,
            vibrate: cur.vibration,
          });
        }
      },
    });

    const unsubChats = subscribeChats(
      profile.uid,
      (list) => {
        setChats(list);
        setChatsLoaded(true);
        chatsInitializedRef.current = true;
      },
      (err) => showToast(`Chat sync error: ${err.message}`)
    );
    const unsubCalls = subscribeCallHistory(profile.uid, setCalls);
    const unsubIncoming = subscribeIncomingCalls(
      profile.uid,
      (inc) => {
        if (!inc) {
          if (!nativeIncomingIdRef.current) {
            setIncomingCall(null);
          }
          return;
        }
        nativeIncomingIdRef.current = '';
        if (blockedIdsRef.current.includes(inc.callerId)) {
          void cancelNativeCallNotification();
          void updateCallStatus(inc.callId, 'declined', 0);
          return;
        }
        const curCall = activeCallRef.current;
        if (curCall && inc.callId === curCall.callId) return;
        const cur = settingsRef.current;
        if (cur.callAlerts) {
          playMessageChime(cur.messageSounds);
          triggerHaptic(cur.vibration, [180, 100, 180]);
          setIncomingCall(inc);
          if (!nativeFcmActiveRef.current) {
            void showSystemNotification({
              title: `Incoming ${inc.type} call`,
              body: `${inc.callerName} is calling you…`,
              dedupKey: `call:${inc.callId}`,
              isCall: true,
              sound: cur.messageSounds,
              vibrate: cur.vibration,
            });
          }
        }
      },
      (err) => showToast(`Call sync error: ${err.message}`)
    );
    return () => {
      unsubChats();
      unsubCalls();
      unsubIncoming();
    };
  }, [profile?.uid, emailVerified, showToast]);

  // Subscribe to active chat messages & mark read + play chime on new incoming message
  const activeChatId = route.name === 'chat' ? route.chatId : '';
  const activeChatBase = route.name === 'chat' ? chats.find((c) => c.id === route.chatId) : undefined;
  const activeClearedAtMs = activeChatBase?.clearedAtMs ?? 0;
  activeChatIdRef.current = activeChatId;
  useEffect(() => {
    void setNativeActiveChatId(activeChatId);
  }, [activeChatId]);
  useEffect(() => {
    if (!activeChatId || !profile || !emailVerified) {
      setActiveMessages([]);
      prevMsgCountRef.current = 0;
      return;
    }
    const unsub = subscribeMessages(
      activeChatId,
      (msgs) => {
        const hasUnreadFromPeer = msgs.some(
          (m) => m.senderId !== profile.uid && m.status !== 'read' && m.status !== 'sending'
        );
        if (hasUnreadFromPeer) {
          void markChatRead(activeChatId, profile.uid, settings.readReceipts);
        }
        if (prevMsgCountRef.current > 0 && msgs.length > prevMsgCountRef.current) {
          const newest = msgs[msgs.length - 1];
          if (newest && newest.senderId !== profile.uid && !document.hidden) {
            playMessageChime(settings.messageSounds);
            triggerHaptic(settings.vibration, 20);
          }
        }
        prevMsgCountRef.current = msgs.length;
        setActiveMessages(msgs);
      },
      profile.uid,
      activeClearedAtMs
    );
    return () => unsub();
  }, [
    activeChatId,
    activeClearedAtMs,
    profile?.uid,
    emailVerified,
    settings.messageSounds,
    settings.vibration,
    settings.readReceipts,
  ]);

  // Live presence subscription for active chat peer
  const activePeerUid = activeChatBase && !activeChatBase.isGroup ? activeChatBase.peerUid : '';
  useEffect(() => {
    if (!activePeerUid || !emailVerified) {
      setPeerPresence(null);
      return;
    }
    const unsub = subscribeUserPresence(activePeerUid, setPeerPresence);
    return () => unsub();
  }, [activePeerUid, emailVerified]);

  // Tick typing clock only when someone recently typed so "typing..." clears cleanly after 5.5s
  const hasRecentTyping = chats.some(
    (c) => Boolean(c.peerTypingAt && Date.now() - c.peerTypingAt < 6500)
  );
  useEffect(() => {
    if (!hasRecentTyping) return;
    setTypingNowMs(Date.now());
    const id = window.setInterval(() => setTypingNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [hasRecentTyping]);

  // Auto-end unanswered outgoing calls after 45s so they don't hang on "Calling…" forever
  useEffect(() => {
    if (!activeCall || activeCall.direction !== 'outgoing' || activeCall.phase !== 'ringing') return;
    const callId = activeCall.callId;
    const contactName = activeCall.contactName;
    const id = window.setTimeout(() => {
      if (
        activeCallRef.current &&
        activeCallRef.current.callId === callId &&
        activeCallRef.current.phase === 'ringing'
      ) {
        const realCallId = callCtrlRef.current?.callId || callId;
        cleanupCallMedia();
        setActiveCall(null);
        if (!realCallId.startsWith('starting-')) {
          void updateCallStatus(realCallId, 'missed', 0);
        }
        showToast(`${contactName} didn't answer`);
      }
    }, 45_000);
    return () => window.clearTimeout(id);
  }, [activeCall?.callId, activeCall?.direction, activeCall?.phase]);

  // Live call duration timer
  useEffect(() => {
    if (!activeCall || activeCall.phase !== 'connected') return;
    const id = window.setInterval(() => {
      setActiveCall((prev) =>
        prev && prev.phase === 'connected' ? { ...prev, elapsedSec: prev.elapsedSec + 1 } : prev
      );
    }, 1000);
    return () => window.clearInterval(id);
  }, [activeCall?.phase, activeCall?.callId]);

  // Register FCM token + listen for rotations (owner-only users/{uid}/devices/{deviceId})
  useEffect(() => {
    if (!profile || !emailVerified || !isNativeAndroid()) return;
    let cancelled = false;
    let removeRefresh: (() => void) | null = null;

    const register = async (token: string, deviceId: string) => {
      if (cancelled || !token || !deviceId) return;
      fcmInfoRef.current = { token, deviceId };
      try {
        await registerUserDeviceToken(
          profile.uid,
          deviceId,
          token,
          settingsRef.current.callAlerts
        );
        if (!cancelled) setFcmRegistered(true);
      } catch {
        // Non-fatal; retry happens on next token refresh or launch
      }
    };

    void getNativeFcmToken().then((info) => {
      if (info && !cancelled) void register(info.token, info.deviceId);
    });
    void listenFcmTokenRefresh((info) => {
      void register(info.token, info.deviceId);
    }).then((unsub) => {
      if (cancelled) unsub();
      else removeRefresh = unsub;
    });

    return () => {
      cancelled = true;
      removeRefresh?.();
    };
  }, [profile?.uid, emailVerified]);

  // Keep callAlerts toggle mirrored in Firestore device doc for server-side filtering
  useEffect(() => {
    if (!profile || !emailVerified || !fcmInfoRef.current?.deviceId) return;
    void updateUserDeviceCallAlerts(
      profile.uid,
      fcmInfoRef.current.deviceId,
      settings.callAlerts
    );
  }, [profile?.uid, emailVerified, settings.callAlerts]);

  // Sync lightweight native prefs for TextifyMessagingService & DeliveredReceiptWorker (zero keep-alive service!)
  useEffect(() => {
    if (!isFirebaseConfigured) return;
    const syncToken = async (user: typeof auth.currentUser) => {
      if (!user || !user.emailVerified) {
        await clearNativePushPrefs();
        return;
      }
      try {
        const res = await user.getIdTokenResult();
        const expiryMs = Date.parse(res.expirationTime) || Date.now() + 3600_000;
        const cur = settingsRef.current;
        await syncNativePushPrefs({
          uid: user.uid,
          deviceId: fcmInfoRef.current?.deviceId || '',
          idToken: res.token,
          refreshToken: user.refreshToken || '',
          tokenExpiryMs: expiryMs,
          apiKey: appConfig.apiKey || '',
          projectId: appConfig.projectId || '',
          sound: cur.messageSounds,
          vibrate: cur.vibration,
          callAlerts: cur.callAlerts,
          blockedIds: blockedIdsRef.current,
        });
      } catch {
        // Ignore transient token fetch errors
      }
    };
    const unsub = onIdTokenChanged(auth, (user) => {
      void syncToken(user);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    const user = auth.currentUser;
    if (!profile || !emailVerified || !user) return;
    void user
      .getIdTokenResult()
      .then((res) =>
        syncNativePushPrefs({
          uid: user.uid,
          deviceId: fcmInfoRef.current?.deviceId || '',
          idToken: res.token,
          refreshToken: user.refreshToken || '',
          tokenExpiryMs: Date.parse(res.expirationTime) || Date.now() + 3600_000,
          apiKey: appConfig.apiKey || '',
          projectId: appConfig.projectId || '',
          sound: settings.messageSounds,
          vibrate: settings.vibration,
          callAlerts: settings.callAlerts,
          blockedIds,
        })
      )
      .catch(() => {});
  }, [
    profile?.uid,
    emailVerified,
    fcmRegistered,
    settings.messageSounds,
    settings.vibration,
    settings.callAlerts,
    blockedIds,
  ]);

  // Immediately intercept native IncomingCallActivity launches BEFORE splash/home renders!
  const applyNativePendingCall = useCallback((pending: PendingCallPayload) => {
    void cancelNativeCallNotification();
    if (activeCallRef.current?.callId === pending.callId) return;
    if (!pending.autoAccept && incomingCallRef.current?.callId === pending.callId) return;
    setSplashDone(true);
    setRoute((prev) => (prev.name === 'splash' ? { name: 'home' } : prev));
    if (pending.autoAccept) {
      nativeIncomingIdRef.current = '';
      setIncomingCall(null);
      setConnectingPendingCall(pending);
      setActiveCall({
        callId: pending.callId,
        contactId: pending.callerId,
        contactName: pending.callerName,
        contactHandle: pending.callerHandle,
        type: pending.type,
        direction: 'incoming',
        phase: 'ringing',
        elapsedSec: 0,
        speaker: true,
        muted: false,
        cameraOn: pending.type === 'video',
        minimized: false,
        participants: [],
        isLiveWebRtc: true,
      });
    } else {
      nativeIncomingIdRef.current = pending.callId;
      setIncomingCall({
        callId: pending.callId,
        callerId: pending.callerId,
        callerName: pending.callerName,
        callerHandle: pending.callerHandle,
        calleeId: '',
        type: pending.type,
        status: 'ringing',
      });
    }
  }, []);

  useEffect(() => {
    window.__textifyIncomingCall = (raw) => {
      if (!raw?.callId) return;
      applyNativePendingCall({
        callId: raw.callId,
        callerId: raw.callerId || '',
        callerName: raw.callerName || 'Friend',
        callerHandle: raw.callerHandle || '@friend',
        type: raw.type === 'video' ? 'video' : 'voice',
        autoAccept: Boolean(raw.autoAccept),
      });
    };
    void consumePendingCall().then((pending) => {
      if (pending) applyNativePendingCall(pending);
    });
    return () => {
      delete window.__textifyIncomingCall;
    };
  }, [applyNativePendingCall]);

  // Flush persistent offline push retry queue, reconnect Firestore & re-arm App Lock on resume
  useEffect(() => {
    if (profile && emailVerified) {
      void flushPushQueue();
    }
    const lockIfNeeded = (awayMs: number) => {
      if (
        settingsRef.current.appLock &&
        profile &&
        emailVerified &&
        awayMs > 5000 &&
        !incomingCallRef.current &&
        !activeCallRef.current &&
        !connectingPendingCallRef.current
      ) {
        setAppLocked(true);
      }
    };
    const onOnline = () => {
      if (profile && emailVerified) {
        void reconnectFirestore();
        void flushLocalOutbox(profile.uid);
        void flushPushQueue();
      }
    };
    const onHidden = () => {
      if (document.hidden) {
        lastHiddenAtRef.current = Date.now();
      } else {
        const awayMs = lastHiddenAtRef.current ? Date.now() - lastHiddenAtRef.current : 0;
        if (awayMs > 2500) {
          void reconnectFirestore();
        }
        lockIfNeeded(awayMs);
        if (profile && emailVerified) {
          void setUserPresence(profile.uid, true).catch(() => {});
          void flushLocalOutbox(profile.uid);
          void flushPushQueue();
          void setNativeActiveChatId(activeChatIdRef.current);
        }
      }
    };
    const onNativeResume = () => {
      const awayMs = lastHiddenAtRef.current ? Date.now() - lastHiddenAtRef.current : 5000;
      if (awayMs > 2500) {
        void reconnectFirestore();
      }
      void consumePendingCall().then((pendingCall) => {
        if (pendingCall) {
          applyNativePendingCall(pendingCall);
          return;
        }
        lockIfNeeded(awayMs);
        if (profile && emailVerified) {
          void consumePendingNotificationChatId().then((pending) => {
            if (pending) window.__textifyOpenChat?.(pending);
          });
        }
      });
      if (profile && emailVerified) {
        void setUserPresence(profile.uid, true).catch(() => {});
        void flushLocalOutbox(profile.uid);
        void flushPushQueue();
        void setNativeActiveChatId(activeChatIdRef.current);
      }
    };
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onHidden);
    window.addEventListener('textify-resume', onNativeResume);
    return () => {
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onHidden);
      window.removeEventListener('textify-resume', onNativeResume);
    };
  }, [profile?.uid, emailVerified, applyNativePendingCall]);

  const cleanupCallMedia = () => {
    callAttemptIdRef.current += 1;
    callCtrlRef.current?.cleanup();
    callCtrlRef.current = null;
    void setNativeCallAudioRoute(false, false);
    setLocalStream(null);
    setRemoteStream(null);
    setRemoteScreenFrame(null);
    setLocalScreenPreview(null);
    setPeerScreenSharing(false);
  };

  const handleStartCall = async (contact: {
    contactId: string;
    contactName: string;
    contactHandle: string;
    avatar?: string;
    type: CallType;
  }) => {
    if (!profile) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      showToast('Mic/Camera unavailable on this device');
      return;
    }
    cleanupCallMedia();
    const attemptId = callAttemptIdRef.current;
    try {
      const tempId = `starting-${Date.now()}`;
      setActiveCall({
        callId: tempId,
        contactId: contact.contactId,
        contactName: contact.contactName,
        contactHandle: contact.contactHandle,
        avatar: contact.avatar,
        type: contact.type,
        direction: 'outgoing',
        phase: 'ringing',
        elapsedSec: 0,
        speaker: true,
        muted: false,
        cameraOn: contact.type === 'video',
        minimized: false,
        participants: [],
        isLiveWebRtc: true,
      });
      void setNativeCallAudioRoute(true, true);

      const ctrl = await startLiveWebRtcCall({
        me: profile,
        callee: {
          uid: contact.contactId,
          name: contact.contactName,
          handle: contact.contactHandle,
          avatar: contact.avatar,
        },
        type: contact.type,
        isCancelled: () => callAttemptIdRef.current !== attemptId,
        onRemoteStream: (stream) => {
          if (callAttemptIdRef.current !== attemptId) return;
          setRemoteStream(stream);
        },
        onConnected: () => {
          if (callAttemptIdRef.current !== attemptId) return;
          setActiveCall((prev) => (prev ? { ...prev, phase: 'connected' } : null));
          void setNativeCallAudioRoute(true, activeCallRef.current?.speaker ?? true);
        },
        onRemoteEnded: () => {
          if (callAttemptIdRef.current !== attemptId) return;
          cleanupCallMedia();
          setActiveCall(null);
          showToast('Call ended');
        },
        onRemoteScreenFrame: (dataUrl) => {
          if (callAttemptIdRef.current !== attemptId) return;
          setRemoteScreenFrame(dataUrl);
        },
        onLocalScreenFrame: (dataUrl) => {
          if (callAttemptIdRef.current !== attemptId) return;
          setLocalScreenPreview(dataUrl);
        },
        onPeerScreenSharing: (sharing) => {
          if (callAttemptIdRef.current !== attemptId) return;
          setPeerScreenSharing(sharing);
        },
        onLocalScreenStopped: () => {
          if (callAttemptIdRef.current !== attemptId) return;
          setLocalScreenPreview(null);
          setActiveCall((prev) => (prev ? { ...prev, screenSharing: false } : null));
          showToast('Screen sharing stopped');
        },
      });
      if (callAttemptIdRef.current !== attemptId) {
        ctrl.cleanup();
        void updateCallStatus(ctrl.callId, 'missed', 0);
        return;
      }
      callCtrlRef.current = ctrl;
      setLocalStream(ctrl.localStream);
      setActiveCall((prev) => (prev ? { ...prev, callId: ctrl.callId } : null));
      void setNativeCallAudioRoute(true, activeCallRef.current?.speaker ?? true);
    } catch (err) {
      if (callAttemptIdRef.current !== attemptId) return;
      cleanupCallMedia();
      setActiveCall(null);
      showToast(
        err instanceof Error ? err.message : 'Could not start call (check mic/camera permission)'
      );
    }
  };

  const handleAcceptIncoming = useCallback(async (override?: IncomingCallDoc) => {
    const inc = override || incomingCallRef.current;
    if (!inc) return;
    nativeIncomingIdRef.current = '';
    setIncomingCall(null);
    void cancelNativeCallNotification();
    cleanupCallMedia();
    const attemptId = callAttemptIdRef.current;
    try {
      const resolved = inc.offer ? inc : (await getCallById(inc.callId)) || inc;
      if (callAttemptIdRef.current !== attemptId) return;
      if (resolved.status && resolved.status !== 'ringing') {
        cleanupCallMedia();
        setActiveCall(null);
        showToast('Call has already ended');
        return;
      }
      setActiveCall({
        callId: resolved.callId,
        contactId: resolved.callerId,
        contactName: resolved.callerName,
        contactHandle: resolved.callerHandle,
        avatar: resolved.callerAvatar,
        type: resolved.type,
        direction: 'incoming',
        phase: 'connected',
        elapsedSec: 0,
        speaker: true,
        muted: false,
        cameraOn: resolved.type === 'video',
        minimized: false,
        participants: [],
        isLiveWebRtc: true,
      });
      void setNativeCallAudioRoute(true, true);
      const ctrl = await answerLiveWebRtcCall({
        incoming: resolved,
        isCancelled: () => callAttemptIdRef.current !== attemptId,
        onRemoteStream: (stream) => {
          if (callAttemptIdRef.current !== attemptId) return;
          setRemoteStream(stream);
        },
        onConnected: () => {
          if (callAttemptIdRef.current !== attemptId) return;
          setActiveCall((prev) => (prev ? { ...prev, phase: 'connected' } : null));
          void setNativeCallAudioRoute(true, activeCallRef.current?.speaker ?? true);
        },
        onRemoteEnded: () => {
          if (callAttemptIdRef.current !== attemptId) return;
          cleanupCallMedia();
          setActiveCall(null);
          showToast('Call ended');
        },
        onRemoteScreenFrame: (dataUrl) => {
          if (callAttemptIdRef.current !== attemptId) return;
          setRemoteScreenFrame(dataUrl);
        },
        onLocalScreenFrame: (dataUrl) => {
          if (callAttemptIdRef.current !== attemptId) return;
          setLocalScreenPreview(dataUrl);
        },
        onPeerScreenSharing: (sharing) => {
          if (callAttemptIdRef.current !== attemptId) return;
          setPeerScreenSharing(sharing);
        },
        onLocalScreenStopped: () => {
          if (callAttemptIdRef.current !== attemptId) return;
          setLocalScreenPreview(null);
          setActiveCall((prev) => (prev ? { ...prev, screenSharing: false } : null));
          showToast('Screen sharing stopped');
        },
      });
      if (callAttemptIdRef.current !== attemptId) {
        ctrl.cleanup();
        void updateCallStatus(ctrl.callId, 'ended', 0);
        return;
      }
      callCtrlRef.current = ctrl;
      setLocalStream(ctrl.localStream);
      void setNativeCallAudioRoute(true, activeCallRef.current?.speaker ?? true);
    } catch (err) {
      if (callAttemptIdRef.current !== attemptId) return;
      cleanupCallMedia();
      setActiveCall(null);
      await updateCallStatus(inc.callId, 'declined', 0);
      showToast(err instanceof Error ? err.message : 'Call permission denied');
    }
  }, [showToast]);

  // Complete cold-start auto-accept call once Firebase Auth finishes restoring session
  useEffect(() => {
    if (!connectingPendingCall || !profile || !emailVerified) return;
    const target = connectingPendingCall;
    setConnectingPendingCall(null);
    void getCallById(target.callId).then((callDoc) => {
      if (!callDoc || callDoc.status !== 'ringing') {
        cleanupCallMedia();
        setActiveCall(null);
        showToast('Call already ended');
        return;
      }
      if (callDoc.calleeId && callDoc.calleeId !== profile.uid) {
        cleanupCallMedia();
        setActiveCall(null);
        return;
      }
      void handleAcceptIncoming(callDoc);
    });
  }, [connectingPendingCall, profile, emailVerified, handleAcceptIncoming, showToast]);

  // Validate cold-start native IncomingCallModal (without auto-accept) once auth is ready
  useEffect(() => {
    const pendingId = nativeIncomingIdRef.current;
    if (!pendingId || !profile || !emailVerified) return;
    void getCallById(pendingId).then((callDoc) => {
      if (nativeIncomingIdRef.current !== pendingId) return;
      nativeIncomingIdRef.current = '';
      if (!callDoc || callDoc.status !== 'ringing') {
        setIncomingCall((prev) => (prev?.callId === pendingId ? null : prev));
        return;
      }
      setIncomingCall(callDoc);
    });
  }, [profile, emailVerified, incomingCall?.callId]);

  const handleDeclineIncoming = async () => {
    if (!incomingCall) return;
    const id = incomingCall.callId;
    nativeIncomingIdRef.current = '';
    setIncomingCall(null);
    void cancelNativeCallNotification();
    await updateCallStatus(id, 'declined', 0);
  };

  const handleEndActiveCall = async () => {
    if (!activeCall) return;
    const ending = activeCall;
    const realCallId = callCtrlRef.current?.callId || ending.callId;
    cleanupCallMedia();
    setActiveCall(null);
    if (!realCallId.startsWith('starting-')) {
      await updateCallStatus(
        realCallId,
        ending.phase === 'connected' ? 'ended' : 'missed',
        ending.elapsedSec
      );
    }
    showToast(`Call with ${ending.contactName} ended`);
  };

  const handleToggleSpeaker = () => {
    const current = activeCallRef.current;
    if (!current) return;
    const nextSpeaker = !current.speaker;
    setActiveCall((prev) => (prev ? { ...prev, speaker: nextSpeaker } : null));
    void setNativeCallAudioRoute(true, nextSpeaker);
  };

  const handleToggleMute = () => {
    setActiveCall((prev) => {
      if (!prev) return null;
      const nextMuted = !prev.muted;
      localStream?.getAudioTracks().forEach((t) => (t.enabled = !nextMuted));
      return { ...prev, muted: nextMuted };
    });
  };

  const handleToggleCamera = () => {
    setActiveCall((prev) => {
      if (!prev) return null;
      const nextOn = !prev.cameraOn;
      localStream?.getVideoTracks().forEach((t) => (t.enabled = nextOn));
      return { ...prev, cameraOn: nextOn };
    });
  };

  const handleToggleScreenShare = async () => {
    const ctrl = callCtrlRef.current;
    if (!ctrl || !activeCall) return;
    if (activeCall.screenSharing) {
      await ctrl.stopScreenShare();
      setActiveCall((prev) => (prev ? { ...prev, screenSharing: false } : null));
      showToast('Screen sharing stopped');
      return;
    }
    if (peerScreenSharing || remoteScreenFrame) {
      showToast(`${activeCall.contactName} is already sharing their screen.`);
      return;
    }
    try {
      const screenStream = await ctrl.startScreenShare();
      const track = screenStream?.getVideoTracks()[0];
      if (track) {
        track.onended = () => {
          void ctrl.stopScreenShare();
          setLocalScreenPreview(null);
          setActiveCall((prev) => (prev ? { ...prev, screenSharing: false } : null));
          showToast('Screen sharing stopped');
        };
      }
      setActiveCall((prev) => (prev ? { ...prev, screenSharing: true } : null));
      showToast('Sharing your screen');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Screen share unavailable on this device');
    }
  };

  const handleOpenChat = useCallback(
    async (chatId: string) => {
      if (profile) void markChatRead(chatId, profile.uid, settingsRef.current.readReceipts);
      setFriendProfileChatId(null);
      setMsgBanner(null);
      setRoute({ name: 'chat', chatId });
    },
    [profile]
  );

  // Open target chat when user taps a native Android notification
  useEffect(() => {
    window.__textifyOpenChat = (chatId: string) => {
      if (chatId) void handleOpenChat(chatId);
    };
    if (profile && emailVerified) {
      void consumePendingNotificationChatId().then((pending) => {
        if (pending) void handleOpenChat(pending);
      });
    }
    return () => {
      delete window.__textifyOpenChat;
    };
  }, [profile, emailVerified, handleOpenChat]);

  const handleAddFriend = async (friend: ParticipantProfile) => {
    if (!profile) throw new Error('Please sign in first.');
    const chatId = await openOrCreateDirectChat(profile, friend);
    showToast(`Added ${friend.name}!`);
    setRoute({ name: 'chat', chatId });
  };

  const handleToggleBlock = (contactId: string) => {
    setBlockedIds((prev) => {
      const next = prev.includes(contactId)
        ? prev.filter((id) => id !== contactId)
        : [...prev, contactId];
      if (profile) {
        void updateRemoteBlockedIds(profile.uid, next).catch(() => {});
      }
      return next;
    });
    showToast('Block status updated');
  };

  const activeChat = useMemo(() => {
    if (route.name !== 'chat' || !activeChatBase) return undefined;
    return {
      ...activeChatBase,
      name: peerPresence?.deleted ? 'Deleted Account' : peerPresence?.name || activeChatBase.name,
      avatar: peerPresence?.deleted ? '' : peerPresence?.avatar ?? activeChatBase.avatar,
      online: peerPresence?.deleted ? false : peerPresence ? peerPresence.online : activeChatBase.online,
      lastSeen: peerPresence ? peerPresence.lastSeen : activeChatBase.lastSeen,
      peerDeleted: Boolean(peerPresence?.deleted),
      messages: activeMessages,
    };
  }, [route.name, activeChatBase, activeMessages, peerPresence]);

  const activeCallRecord = useMemo(
    () =>
      route.name === 'call-details'
        ? calls.find((c) => c.id === route.callId)
        : undefined,
    [route, calls]
  );

  const contactCallHistory = useMemo(
    () =>
      activeCallRecord ? calls.filter((c) => c.contactId === activeCallRecord.contactId) : [],
    [activeCallRecord, calls]
  );

  const friendProfileChat = useMemo(
    () => (friendProfileChatId ? chats.find((c) => c.id === friendProfileChatId) : undefined),
    [friendProfileChatId, chats]
  );

  const existingFriendUids = useMemo(
    () => chats.map((c) => c.peerUid).filter((id): id is string => Boolean(id)),
    [chats]
  );

  const handleCheckForUpdate = useCallback(async () => {
    const res = await checkForAppUpdate({ force: true });
    if (res.update) {
      setAvailableUpdate(res.update);
    } else if (res.error) {
      showToast(res.error);
    } else {
      showToast(`You're on the latest version (v${res.installedVersion})`);
    }
  }, [showToast]);

  // Non-blocking background update check 3s after signed-in launch (Android APK only)
  useEffect(() => {
    if (!profile || !emailVerified || !isNativeAndroid()) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void checkForAppUpdate({ force: false }).then((res) => {
        if (cancelled || !res.update) return;
        if (incomingCallRef.current || activeCallRef.current) return;
        setAvailableUpdate(res.update);
      });
    }, 3000);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [profile?.uid, emailVerified]);

  const showMiniBar = Boolean(activeCall && activeCall.minimized && route.name !== 'splash');
  const showLockScreen = Boolean(
    profile &&
      emailVerified &&
      settings.appLock &&
      appLocked &&
      !incomingCall &&
      !(activeCall && !activeCall.minimized) &&
      !connectingPendingCall
  );

  return (
    <div className="app-stage">
      <div className="app-shell">
        <MessageBanner
          banner={msgBanner}
          onOpen={(chatId) => void handleOpenChat(chatId)}
          onDismiss={() => setMsgBanner(null)}
        />

        {showMiniBar && activeCall && (
          <MiniCallBar
            call={activeCall}
            onExpand={() => setActiveCall((prev) => (prev ? { ...prev, minimized: false } : null))}
            onEnd={() => void handleEndActiveCall()}
          />
        )}

        {route.name === 'splash' && !incomingCall && !activeCall && !connectingPendingCall && (
          <SplashScreen onComplete={() => setSplashDone(true)} />
        )}

        <Suspense fallback={null}>
        {adminToken && (
          <AdminPanel
            token={adminToken}
            onLogout={() => {
              setAdminToken(null);
              showToast('Exited Admin Panel');
            }}
            onToast={showToast}
          />
        )}
        </Suspense>

        {!adminToken && route.name === 'auth' && (
          <AuthScreen
            verifyEmail={profile && !emailVerified ? profile.email : null}
            onLogin={async (email, password) => {
              if (email.trim().toLowerCase() === 'admin') {
                const session = await adminLogin('admin', password);
                setAdminToken(session.token);
                showToast('Signed in to Admin Panel (users only)');
                return;
              }
              const p = await loginWithEmail(email, password);
              setProfile(p);
              const verified = Boolean(p.emailVerified);
              setEmailVerified(verified);
              if (verified) {
                setRoute({ name: 'home' });
                showToast(`Welcome back, ${p.name}!`);
              } else {
                showToast('Please verify your email to continue.');
              }
            }}
            onSignup={async (input) => {
              const p = await signUpWithEmail(input);
              setProfile(p);
              setEmailVerified(false);
              showToast('Verification email sent!');
            }}
            onResetPassword={async (email) => {
              await resetPassword(email);
            }}
            onCheckVerified={async () => {
              const ok = await reloadAndCheckVerified();
              if (ok && profile) {
                setEmailVerified(true);
                setProfile({ ...profile, emailVerified: true });
                setRoute({ name: 'home' });
                showToast(`Email verified! Welcome, ${profile.name}!`);
              }
              return ok;
            }}
            onResendVerification={async () => {
              await resendVerificationEmail();
            }}
            onSignOutUnverified={async () => {
              await logoutUser(profile?.uid);
              setProfile(null);
              setEmailVerified(false);
            }}
          />
        )}

        {route.name === 'home' && profile && emailVerified && (
          <HomeScreen
            myUid={profile.uid}
            activeTab={homeTab}
            onTabChange={setHomeTab}
            chats={chats}
            calls={calls}
            welcomeDismissed={welcomeDismissed}
            onDismissWelcome={() => setWelcomeDismissed(true)}
            onOpenChat={(id) => void handleOpenChat(id)}
            onOpenFriendProfile={(id) => setFriendProfileChatId(id)}
            onClearChat={async (chatId) => {
              await clearRemoteChat(chatId, profile.uid);
              showToast('Chat cleared for you');
            }}
            onDeleteChat={async (chat) => {
              if (chat.isGroup) {
                await leaveGroupChat(chat.id, profile.uid);
                showToast(`Left ${chat.name}`);
              } else {
                await removeFriendAndChat(profile.uid, chat.id, chat.peerUid);
                showToast(`Deleted chat with ${chat.name}`);
              }
            }}
            onOpenCallDetails={(callId) => setRoute({ name: 'call-details', callId })}
            onStartCall={(c) => void handleStartCall(c)}
            onOpenSettings={() => setRoute({ name: 'settings' })}
            onOpenQr={() => setQrOpen(true)}
            onOpenNewGroup={() => setCreateGroupOpen(true)}
            onOpenNewChat={() => setQrOpen(true)}
            onMarkAllRead={() => {
              chats.forEach((c) => void markChatRead(c.id, profile.uid, settings.readReceipts));
              showToast('All chats marked read');
            }}
            typingNowMs={typingNowMs}
            onRegisterBackHandler={registerBackHandler}
            hasMiniCallBar={showMiniBar}
          />
        )}

        {route.name === 'chat' && profile && !activeChat && (
          <div className="screen-enter flex flex-1 flex-col items-center justify-center bg-[var(--bg-app)] px-6 text-center gap-3">
            <div className="text-[16px] font-bold text-[var(--ink-primary)]">
              {chatsLoaded ? 'Conversation not found' : 'Opening conversation…'}
            </div>
            <p className="text-[13px] text-[var(--ink-secondary)]">
              {chatsLoaded
                ? 'This chat may have been deleted or removed.'
                : 'Syncing messages from Textify…'}
            </p>
            <button
              type="button"
              onClick={() => setRoute({ name: 'home' })}
              className="mt-1 rounded-full bg-[var(--bg-peach)] px-5 py-2 text-[13.5px] font-bold text-[var(--ink-brand)] pressable"
            >
              Back to chats
            </button>
          </div>
        )}

        {route.name === 'chat' && activeChat && profile && (
          <ChatScreen
            myUid={profile.uid}
            chat={activeChat}
            wallpaperEnabled={settings.chatWallpaper}
            fontSize={settings.fontSize}
            readReceipts={settings.readReceipts}
            onBack={() => setRoute({ name: 'home' })}
            onSendMessage={async (chatId, text, replyTo) => {
              try {
                await sendTextMessage(
                  chatId,
                  profile,
                  activeChat.peerUid,
                  text,
                  activeChat.isGroup ? activeChat.participants : undefined,
                  replyTo
                );
              } catch (err) {
                showToast(err instanceof Error ? err.message : 'Failed to send');
              }
            }}
            onSendSticker={async (chatId, stickerId, label, replyTo) => {
              try {
                await sendStickerMessage(
                  chatId,
                  profile,
                  activeChat.peerUid,
                  stickerId,
                  label,
                  activeChat.isGroup ? activeChat.participants : undefined,
                  replyTo
                );
              } catch (err) {
                showToast(err instanceof Error ? err.message : 'Failed to send sticker');
              }
            }}
            onSendFile={async (chatId, file, duration, replyTo) => {
              try {
                showToast(duration ? 'Sending voice note…' : `Sending ${file.name}…`);
                const res = await sendFileMessage(
                  chatId,
                  profile,
                  activeChat.peerUid,
                  file,
                  duration,
                  activeChat.isGroup ? activeChat.participants : undefined,
                  replyTo
                );
                showToast(
                  duration
                    ? 'Voice note sent!'
                    : res.usedStorage
                      ? `Uploaded ${file.name}`
                      : `Sent ${file.name}!`
                );
              } catch (err) {
                showToast(err instanceof Error ? err.message : 'File upload failed');
              }
            }}
            onDeleteMessage={async (chatId, msgId) => {
              try {
                await deleteRemoteMessage(chatId, msgId, profile.uid);
                showToast('Deleted for everyone');
              } catch (err) {
                showToast(err instanceof Error ? err.message : 'Delete failed');
              }
            }}
            onDeleteMessageForMe={async (chatId, msgId) => {
              try {
                await deleteMessageForMe(chatId, msgId, profile.uid);
                showToast('Deleted for you');
              } catch (err) {
                showToast(err instanceof Error ? err.message : 'Delete failed');
              }
            }}
            onDeleteMessages={async (chatId, msgIds) => {
              try {
                const count = await deleteRemoteMessages(chatId, msgIds, profile.uid);
                showToast(`Deleted ${count} message${count === 1 ? '' : 's'} for everyone`);
              } catch (err) {
                showToast(err instanceof Error ? err.message : 'Delete failed');
              }
            }}
            onDeleteMessagesForMe={async (chatId, msgIds) => {
              try {
                await deleteMessagesForMe(chatId, msgIds, profile.uid);
                showToast(`Deleted ${msgIds.length} message${msgIds.length === 1 ? '' : 's'} for you`);
              } catch (err) {
                showToast(err instanceof Error ? err.message : 'Delete failed');
              }
            }}
            onClearChat={async (chatId) => {
              try {
                await clearRemoteChat(chatId, profile.uid);
                showToast('Chat cleared for you');
              } catch (err) {
                showToast(err instanceof Error ? err.message : 'Could not clear chat');
              }
            }}
            onStartCall={(type) => {
              if (blockedIds.includes(activeChat.peerUid || activeChat.id)) {
                showToast('Unblock this user first to start a call.');
                return;
              }
              void handleStartCall({
                contactId: activeChat.peerUid || activeChat.id,
                contactName: activeChat.name,
                contactHandle: activeChat.handle,
                avatar: activeChat.avatar,
                type,
              });
            }}
            onViewCallInfo={() => {
              const found = calls.find(
                (c) => c.contactId === (activeChat.peerUid || activeChat.id)
              );
              if (found) {
                setRoute({ name: 'call-details', callId: found.id });
              } else {
                setHomeTab('calls');
                setRoute({ name: 'home' });
                showToast('No calls logged yet with this friend');
              }
            }}
            onViewProfile={() => setFriendProfileChatId(activeChat.id)}
            onTypingChange={(chatId, isTyping) => {
              void setChatTyping(chatId, profile.uid, isTyping);
            }}
            peerTyping={Boolean(
              activeChat.peerTypingAt && typingNowMs - activeChat.peerTypingAt < 5500
            )}
            onToast={showToast}
            onRegisterBackHandler={registerBackHandler}
            hasMiniCallBar={showMiniBar}
          />
        )}

        <Suspense fallback={null}>
        {route.name === 'call-details' && activeCallRecord && profile && (
          <CallDetailsScreen
            call={activeCallRecord}
            contactHistory={contactCallHistory}
            isBlocked={blockedIds.includes(activeCallRecord.contactId)}
            onBack={() => {
              setHomeTab('calls');
              setRoute({ name: 'home' });
            }}
            onStartCall={(type) =>
              void handleStartCall({
                contactId: activeCallRecord.contactId,
                contactName: activeCallRecord.contactName,
                contactHandle: activeCallRecord.contactHandle,
                avatar: activeCallRecord.avatar,
                type,
              })
            }
            onOpenChat={async (contactId) => {
              const found = chats.find((c) => c.peerUid === contactId || c.id === contactId);
              if (found) {
                await handleOpenChat(found.id);
              } else {
                try {
                  const cid = await openOrCreateDirectChat(profile, {
                    uid: contactId,
                    name: activeCallRecord.contactName,
                    handle: activeCallRecord.contactHandle,
                    avatar: activeCallRecord.avatar,
                  });
                  await handleOpenChat(cid);
                } catch (err) {
                  showToast(err instanceof Error ? err.message : 'Could not open chat');
                }
              }
            }}
            onSelectCall={(callId) => setRoute({ name: 'call-details', callId })}
            onDeleteCall={async (callId) => {
              await deleteCallRecord(callId);
              setHomeTab('calls');
              setRoute({ name: 'home' });
              showToast('Call record deleted');
            }}
            onToggleBlock={handleToggleBlock}
            hasMiniCallBar={showMiniBar}
          />
        )}

        {route.name === 'settings' && profile && (
          <SettingsScreen
            profile={profile}
            settings={settings}
            blockedCount={blockedIds.length}
            fcmRegistered={fcmRegistered}
            pushRelayConfigured={isPushRelayConfigured}
            onBack={() => setRoute({ name: 'home' })}
            onUpdateSettings={(patch) => setSettings((prev) => ({ ...prev, ...patch }))}
            onEditProfile={() => setEditProfileOpen(true)}
            onOpenQr={() => setQrOpen(true)}
            onClearAllChats={() => {
              chats.forEach((c) => void clearRemoteChat(c.id, profile.uid));
              showToast('All chats cleared for you');
            }}
            onSendPasswordReset={() => {
              void resetPassword(profile.email)
                .then(() =>
                  showToast(`Password reset sent to ${profile.email} (check Spam/Junk too)`)
                )
                .catch((err) =>
                  showToast(err instanceof Error ? err.message : 'Could not send reset email')
                );
            }}
            onResetApp={async () => {
              cleanupCallMedia();
              setActiveCall(null);
              clearAllLockData();
              setAppLocked(false);
              setSettings((prev) => ({ ...prev, appLock: false, twoStep: false }));
              if (fcmInfoRef.current?.deviceId) {
                await unregisterUserDeviceToken(profile.uid, fcmInfoRef.current.deviceId);
              }
              fcmInfoRef.current = null;
              setFcmRegistered(false);
              clearPushQueue();
              writeCachedProfile(null);
              await clearNativePushPrefs();
              await logoutUser(profile.uid);
              setRoute({ name: 'auth' });
              showToast('Signed out of Textify');
            }}
            onDeleteAccount={async () => {
              cleanupCallMedia();
              setActiveCall(null);
              clearAllLockData();
              setAppLocked(false);
              setSettings((prev) => ({ ...prev, appLock: false, twoStep: false }));
              if (fcmInfoRef.current?.deviceId) {
                await unregisterUserDeviceToken(profile.uid, fcmInfoRef.current.deviceId);
              }
              fcmInfoRef.current = null;
              setFcmRegistered(false);
              clearPushQueue();
              writeCachedProfile(null);
              await clearNativePushPrefs();
              await deleteOwnerLocalData(profile.uid);
              await deleteCurrentAccount(profile);
              setProfile(null);
              setEmailVerified(false);
              setRoute({ name: 'auth' });
              showToast('Account deleted permanently');
            }}
            onToast={showToast}
            onCheckForUpdate={handleCheckForUpdate}
            onLockNow={() => setAppLocked(true)}
            onRegisterBackHandler={registerBackHandler}
            hasMiniCallBar={showMiniBar}
          />
        )}

        {/* Full-screen Call UI Overlay */}
        {activeCall && !activeCall.minimized && (
          <CallScreen
            call={activeCall}
            contacts={chats}
            localStream={localStream}
            remoteStream={remoteStream}
            remoteScreenFrame={remoteScreenFrame}
            localScreenPreview={localScreenPreview}
            peerScreenSharing={peerScreenSharing}
            onMinimize={() => setActiveCall((prev) => (prev ? { ...prev, minimized: true } : null))}
            onToggleSpeaker={handleToggleSpeaker}
            onToggleMute={handleToggleMute}
            onToggleCamera={handleToggleCamera}
            onToggleScreenShare={() => void handleToggleScreenShare()}
            onAddParticipant={(name) =>
              setActiveCall((prev) =>
                prev ? { ...prev, participants: [...prev.participants, name] } : null
              )
            }
            onEndCall={() => void handleEndActiveCall()}
            onToast={showToast}
          />
        )}

        {/* Incoming Call Alert Overlay */}
        {incomingCall && !activeCall && (
          <IncomingCallModal
            incoming={incomingCall}
            onAccept={() => void handleAcceptIncoming()}
            onDecline={() => void handleDeclineIncoming()}
          />
        )}

        {qrOpen && profile && (
          <QrModal
            profile={profile}
            existingFriendUids={existingFriendUids}
            onFindUser={findUserByQuery}
            onAddFriend={handleAddFriend}
            onOpenExistingChat={(peerUid) => {
              const found = chats.find((c) => c.peerUid === peerUid);
              if (found) void handleOpenChat(found.id);
            }}
            onClose={() => setQrOpen(false)}
            onToast={showToast}
          />
        )}

        {createGroupOpen && profile && (
          <CreateGroupModal
            chats={chats}
            onCreateGroup={async (input) => {
              const groupId = await createGroupChat(profile, input);
              showToast(`Created group "${input.name}"!`);
              setRoute({ name: 'chat', chatId: groupId });
            }}
            onOpenAddFriend={() => setQrOpen(true)}
            onClose={() => setCreateGroupOpen(false)}
          />
        )}

        {friendProfileChat && profile && (
          <FriendProfileModal
            chat={friendProfileChat}
            myUid={profile.uid}
            allChats={chats}
            isBlocked={blockedIds.includes(friendProfileChat.peerUid || friendProfileChat.id)}
            onClose={() => setFriendProfileChatId(null)}
            onMessage={() => {
              void handleOpenChat(friendProfileChat.id);
            }}
            onCall={(type) => {
              if (friendProfileChat.isGroup) {
                showToast('Group calls coming soon — open a member profile to call 1-on-1.');
                return;
              }
              setFriendProfileChatId(null);
              void handleStartCall({
                contactId: friendProfileChat.peerUid || friendProfileChat.id,
                contactName: friendProfileChat.name,
                contactHandle: friendProfileChat.handle,
                avatar: friendProfileChat.avatar,
                type,
              });
            }}
            onToggleBlock={() =>
              handleToggleBlock(friendProfileChat.peerUid || friendProfileChat.id)
            }
            onClearChat={async () => {
              await clearRemoteChat(friendProfileChat.id, profile.uid);
              showToast('Chat cleared for you');
            }}
            onAddMembers={async (members) => {
              await addGroupMembers(friendProfileChat.id, members);
            }}
            onRemoveFriend={async () => {
              const targetChatId = friendProfileChat.id;
              if (friendProfileChat.isGroup) {
                await leaveGroupChat(targetChatId, profile.uid);
                showToast(`Left ${friendProfileChat.name}`);
              } else {
                await removeFriendAndChat(profile.uid, targetChatId, friendProfileChat.peerUid);
                showToast(`Removed ${friendProfileChat.name}`);
              }
              setFriendProfileChatId(null);
              if (route.name === 'chat' && route.chatId === targetChatId) {
                setRoute({ name: 'home' });
              }
            }}
            onToast={showToast}
          />
        )}

        {editProfileOpen && profile && (
          <ProfileEditModal
            profile={profile}
            onSave={async (patch) => {
              const updated = await updateRemoteUserProfile(profile.uid, patch);
              setProfile(updated);
              writeCachedProfile(updated);
              showToast('Profile updated!');
            }}
            onClose={() => setEditProfileOpen(false)}
          />
        )}
        </Suspense>

        {/* App Lock overlay — ALWAYS yields immediately to incoming or active calls */}
        {showLockScreen && profile && (
          <LockScreen
            uid={profile.uid}
            soundEnabled={settings.messageSounds}
            vibrateEnabled={settings.vibration}
            onUnlock={() => setAppLocked(false)}
            onSignOut={() => {
              void (async () => {
                cleanupCallMedia();
                setActiveCall(null);
                clearAllLockData();
                setAppLocked(false);
                setSettings((prev) => ({ ...prev, appLock: false, twoStep: false }));
                if (fcmInfoRef.current?.deviceId) {
                  await unregisterUserDeviceToken(profile.uid, fcmInfoRef.current.deviceId);
                }
                fcmInfoRef.current = null;
                setFcmRegistered(false);
                clearPushQueue();
                await clearNativePushPrefs();
                await logoutUser(profile.uid);
                setRoute({ name: 'auth' });
              })();
            }}
          />
        )}

        {availableUpdate && !incomingCall && !(activeCall && !activeCall.minimized) && !showLockScreen && (
          <Suspense fallback={null}>
            <UpdateModal
              update={availableUpdate}
              onDismiss={() => setAvailableUpdate(null)}
              onLater={() => {
                dismissUpdateTag(availableUpdate.tag);
                setAvailableUpdate(null);
              }}
              onToast={showToast}
            />
          </Suspense>
        )}

        <Toast message={toast} onDismiss={() => setToast(null)} />
      </div>
    </div>
  );
};

export default App;
