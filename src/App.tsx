import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { auth, isFirebaseConfigured } from './services/firebase';
import {
  answerLiveWebRtcCall,
  clearRemoteChat,
  deleteCallRecord,
  deleteCurrentAccount,
  deleteRemoteMessage,
  ensureUserProfile,
  findUserByQuery,
  isSignupInProgress,
  loginWithEmail,
  logoutUser,
  markChatDelivered,
  markChatRead,
  openOrCreateDirectChat,
  reloadAndCheckVerified,
  resendVerificationEmail,
  resetPassword,
  sendFileMessage,
  sendStickerMessage,
  sendTextMessage,
  setUserPresence,
  signUpWithEmail,
  startLiveWebRtcCall,
  subscribeCallHistory,
  subscribeChats,
  subscribeIncomingCalls,
  subscribeMessages,
  subscribeUserPresence,
  updateCallStatus,
  updateRemoteBlockedIds,
  updateRemoteUserProfile,
  type LiveCallController,
} from './services/firebaseService';
import { loadLocalState, saveLocalState } from './services/storage';
import { playMessageChime, triggerHaptic } from './services/imageUtils';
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
import { CallScreen } from './screens/CallScreen';
import { CallDetailsScreen } from './screens/CallDetailsScreen';
import { SettingsScreen } from './screens/SettingsScreen';
import { MiniCallBar } from './components/MiniCallBar';
import { IncomingCallModal } from './components/IncomingCallModal';
import { QrModal } from './components/QrScannerModal';
import { ProfileEditModal } from './components/AppModals';
import { Toast } from './components/Toast';

export const App: React.FC = () => {
  const initialLocal = useMemo(() => loadLocalState(), []);
  const [settings, setSettings] = useState<AppSettings>(initialLocal.settings);
  const [welcomeDismissed, setWelcomeDismissed] = useState(initialLocal.welcomeDismissed);
  const [blockedIds, setBlockedIds] = useState<string[]>(initialLocal.blockedContactIds);

  const [splashDone, setSplashDone] = useState(false);
  const [authReady, setAuthReady] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [emailVerified, setEmailVerified] = useState<boolean>(false);

  const [route, setRoute] = useState<ScreenRoute>({ name: 'splash' });
  const [homeTab, setHomeTab] = useState<HomeTab>('chats');

  const [chats, setChats] = useState<ChatThread[]>([]);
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
  const callCtrlRef = useRef<LiveCallController | null>(null);
  const prevMsgCountRef = useRef<number>(0);

  const [qrOpen, setQrOpen] = useState(false);
  const [editProfileOpen, setEditProfileOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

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
    };
    apply();
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [settings.theme]);

  // Hardware Android Back button integration via MainActivity.java
  useEffect(() => {
    const handler = (): boolean => {
      if (editProfileOpen) {
        setEditProfileOpen(false);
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
  }, [editProfileOpen, qrOpen, activeCall, route.name]);

  // Listen to Firebase Auth state (skip racing during signUpWithEmail!)
  useEffect(() => {
    if (!isFirebaseConfigured) {
      setAuthReady(true);
      return;
    }
    const unsub = onAuthStateChanged(auth, async (user) => {
      if (isSignupInProgress()) return;
      if (user) {
        try {
          await user.reload().catch(() => {});
          const p = await ensureUserProfile(user);
          setProfile(p);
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
        setProfile(null);
        setEmailVerified(false);
        setChats([]);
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

  // Subscribe to real-time chats, call history, and incoming WebRTC calls (verified users only)
  useEffect(() => {
    if (!profile || !emailVerified) return;
    const unsubChats = subscribeChats(
      profile.uid,
      (list) => {
        setChats(list);
        // Mark newly arrived peer messages as "delivered" even while user is on Home screen
        list.forEach((c) => {
          if (c.lastMessageSenderId && c.lastMessageSenderId !== profile.uid && c.lastMessageStatus === 'sent') {
            void markChatDelivered(c.id, profile.uid);
          }
        });
      },
      (err) => showToast(`Chat sync error: ${err.message}`)
    );
    const unsubCalls = subscribeCallHistory(profile.uid, setCalls);
    const unsubIncoming = subscribeIncomingCalls(profile.uid, (inc) => {
      if (!inc) {
        setIncomingCall(null);
        return;
      }
      if (blockedIds.includes(inc.callerId)) {
        void updateCallStatus(inc.callId, 'declined', 0);
        return;
      }
      if (activeCall && inc.callId === activeCall.callId) return;
      if (settings.callAlerts) {
        playMessageChime(settings.messageSounds);
        triggerHaptic(settings.vibration, [180, 100, 180]);
        setIncomingCall(inc);
      }
    });
    return () => {
      unsubChats();
      unsubCalls();
      unsubIncoming();
    };
  }, [profile?.uid, emailVerified, blockedIds, settings.callAlerts, settings.messageSounds, settings.vibration]);

  // Subscribe to active chat messages & mark read + play chime on new incoming message
  const activeChatId = route.name === 'chat' ? route.chatId : '';
  useEffect(() => {
    if (!activeChatId || !profile || !emailVerified) {
      setActiveMessages([]);
      prevMsgCountRef.current = 0;
      return;
    }
    const unsub = subscribeMessages(activeChatId, (msgs) => {
      const hasUnreadFromPeer = msgs.some(
        (m) => m.senderId !== profile.uid && m.status !== 'read' && m.status !== 'sending'
      );
      if (hasUnreadFromPeer) {
        void markChatRead(activeChatId, profile.uid, settings.readReceipts);
      }
      if (prevMsgCountRef.current > 0 && msgs.length > prevMsgCountRef.current) {
        const newest = msgs[msgs.length - 1];
        if (newest && newest.senderId !== profile.uid) {
          playMessageChime(settings.messageSounds);
          triggerHaptic(settings.vibration, 20);
        }
      }
      prevMsgCountRef.current = msgs.length;
      setActiveMessages(msgs);
    });
    return () => unsub();
  }, [activeChatId, profile?.uid, emailVerified, settings.messageSounds, settings.vibration, settings.readReceipts]);

  // Live presence subscription for active chat peer
  const activeChatBase = route.name === 'chat' ? chats.find((c) => c.id === route.chatId) : undefined;
  const activePeerUid = activeChatBase && !activeChatBase.isGroup ? activeChatBase.peerUid : '';
  useEffect(() => {
    if (!activePeerUid || !emailVerified) {
      setPeerPresence(null);
      return;
    }
    const unsub = subscribeUserPresence(activePeerUid, setPeerPresence);
    return () => unsub();
  }, [activePeerUid, emailVerified]);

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

  const cleanupCallMedia = () => {
    callCtrlRef.current?.cleanup();
    callCtrlRef.current = null;
    setLocalStream(null);
    setRemoteStream(null);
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

      const ctrl = await startLiveWebRtcCall({
        me: profile,
        callee: {
          uid: contact.contactId,
          name: contact.contactName,
          handle: contact.contactHandle,
          avatar: contact.avatar,
        },
        type: contact.type,
        onRemoteStream: (stream) => setRemoteStream(stream),
        onConnected: () =>
          setActiveCall((prev) => (prev ? { ...prev, phase: 'connected' } : null)),
        onRemoteEnded: () => {
          cleanupCallMedia();
          setActiveCall(null);
          showToast('Call ended');
        },
      });
      callCtrlRef.current = ctrl;
      setLocalStream(ctrl.localStream);
      setActiveCall((prev) => (prev ? { ...prev, callId: ctrl.callId } : null));
    } catch (err) {
      cleanupCallMedia();
      setActiveCall(null);
      showToast(
        err instanceof Error ? err.message : 'Could not start call (check mic/camera permission)'
      );
    }
  };

  const handleAcceptIncoming = async () => {
    if (!incomingCall) return;
    const inc = incomingCall;
    setIncomingCall(null);
    try {
      setActiveCall({
        callId: inc.callId,
        contactId: inc.callerId,
        contactName: inc.callerName,
        contactHandle: inc.callerHandle,
        avatar: inc.callerAvatar,
        type: inc.type,
        direction: 'incoming',
        phase: 'connected',
        elapsedSec: 0,
        speaker: true,
        muted: false,
        cameraOn: inc.type === 'video',
        minimized: false,
        participants: [],
        isLiveWebRtc: true,
      });
      const ctrl = await answerLiveWebRtcCall({
        incoming: inc,
        onRemoteStream: (stream) => setRemoteStream(stream),
        onConnected: () =>
          setActiveCall((prev) => (prev ? { ...prev, phase: 'connected' } : null)),
        onRemoteEnded: () => {
          cleanupCallMedia();
          setActiveCall(null);
          showToast('Call ended');
        },
      });
      callCtrlRef.current = ctrl;
      setLocalStream(ctrl.localStream);
    } catch (err) {
      cleanupCallMedia();
      setActiveCall(null);
      await updateCallStatus(inc.callId, 'declined', 0);
      showToast(err instanceof Error ? err.message : 'Call permission denied');
    }
  };

  const handleDeclineIncoming = async () => {
    if (!incomingCall) return;
    const id = incomingCall.callId;
    setIncomingCall(null);
    await updateCallStatus(id, 'declined', 0);
  };

  const handleEndActiveCall = async () => {
    if (!activeCall) return;
    const ending = activeCall;
    cleanupCallMedia();
    setActiveCall(null);
    if (!ending.callId.startsWith('starting-')) {
      await updateCallStatus(
        ending.callId,
        ending.phase === 'connected' ? 'ended' : 'missed',
        ending.elapsedSec
      );
    }
    showToast(`Call with ${ending.contactName} ended`);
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

  const handleOpenChat = async (chatId: string) => {
    if (profile) void markChatRead(chatId, profile.uid, settings.readReceipts);
    setRoute({ name: 'chat', chatId });
  };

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

  const showMiniBar = Boolean(activeCall && activeCall.minimized && route.name !== 'splash');

  return (
    <div className="app-stage">
      <div className="app-shell">
        {showMiniBar && activeCall && (
          <MiniCallBar
            call={activeCall}
            onExpand={() => setActiveCall((prev) => (prev ? { ...prev, minimized: false } : null))}
            onEnd={() => void handleEndActiveCall()}
          />
        )}

        {route.name === 'splash' && (
          <SplashScreen onComplete={() => setSplashDone(true)} />
        )}

        {route.name === 'auth' && (
          <AuthScreen
            verifyEmail={profile && !emailVerified ? profile.email : null}
            onLogin={async (email, password) => {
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
            onOpenCallDetails={(callId) => setRoute({ name: 'call-details', callId })}
            onStartCall={(c) => void handleStartCall(c)}
            onOpenSettings={() => setRoute({ name: 'settings' })}
            onOpenQr={() => setQrOpen(true)}
            onOpenNewChat={() => setQrOpen(true)}
            onMarkAllRead={() => {
              chats.forEach((c) => void markChatRead(c.id, profile.uid, settings.readReceipts));
              showToast('All chats marked read');
            }}
            hasMiniCallBar={showMiniBar}
          />
        )}

        {route.name === 'chat' && activeChat && profile && (
          <ChatScreen
            myUid={profile.uid}
            chat={activeChat}
            wallpaperEnabled={settings.chatWallpaper}
            fontSize={settings.fontSize}
            readReceipts={settings.readReceipts}
            onBack={() => setRoute({ name: 'home' })}
            onSendMessage={async (chatId, text) => {
              try {
                await sendTextMessage(chatId, profile, activeChat.peerUid, text);
              } catch (err) {
                showToast(err instanceof Error ? err.message : 'Failed to send');
              }
            }}
            onSendSticker={async (chatId, stickerId, label) => {
              try {
                await sendStickerMessage(chatId, profile, activeChat.peerUid, stickerId, label);
              } catch (err) {
                showToast(err instanceof Error ? err.message : 'Failed to send sticker');
              }
            }}
            onSendFile={async (chatId, file, duration) => {
              try {
                showToast(duration ? 'Sending voice note…' : `Sending ${file.name}…`);
                const res = await sendFileMessage(
                  chatId,
                  profile,
                  activeChat.peerUid,
                  file,
                  duration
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
                await deleteRemoteMessage(chatId, msgId);
                showToast('Message deleted');
              } catch (err) {
                showToast(err instanceof Error ? err.message : 'Delete failed');
              }
            }}
            onClearChat={async (chatId) => {
              try {
                await clearRemoteChat(chatId);
                showToast('Chat cleared');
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
            onToast={showToast}
            hasMiniCallBar={showMiniBar}
          />
        )}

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
            onBack={() => setRoute({ name: 'home' })}
            onUpdateSettings={(patch) => setSettings((prev) => ({ ...prev, ...patch }))}
            onEditProfile={() => setEditProfileOpen(true)}
            onOpenQr={() => setQrOpen(true)}
            onClearAllChats={() => {
              chats.forEach((c) => void clearRemoteChat(c.id));
              showToast('All chats cleared');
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
              await logoutUser(profile.uid);
              setRoute({ name: 'auth' });
              showToast('Signed out of Textify');
            }}
            onDeleteAccount={async () => {
              cleanupCallMedia();
              setActiveCall(null);
              await deleteCurrentAccount(profile);
              setProfile(null);
              setEmailVerified(false);
              setRoute({ name: 'auth' });
              showToast('Account deleted permanently');
            }}
            onToast={showToast}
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
            onMinimize={() => setActiveCall((prev) => (prev ? { ...prev, minimized: true } : null))}
            onToggleSpeaker={() =>
              setActiveCall((prev) => (prev ? { ...prev, speaker: !prev.speaker } : null))
            }
            onToggleMute={handleToggleMute}
            onToggleCamera={handleToggleCamera}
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
            onFindUser={findUserByQuery}
            onAddFriend={handleAddFriend}
            onClose={() => setQrOpen(false)}
            onToast={showToast}
          />
        )}

        {editProfileOpen && profile && (
          <ProfileEditModal
            profile={profile}
            onSave={async (patch) => {
              const updated = await updateRemoteUserProfile(profile.uid, patch);
              setProfile(updated);
              showToast('Profile updated!');
            }}
            onClose={() => setEditProfileOpen(false)}
          />
        )}

        <Toast message={toast} onDismiss={() => setToast(null)} />
      </div>
    </div>
  );
};

export default App;
