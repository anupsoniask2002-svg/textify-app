import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import { auth, isFirebaseConfigured } from './services/firebase';
import {
  answerLiveWebRtcCall, clearRemoteChat, deleteCallRecord, deleteRemoteMessage,
  ensureUserProfile, findUserByQuery, loginWithEmail, logoutUser, markChatRead,
  openOrCreateDirectChat, resetPassword, sendFileMessage, sendStickerMessage,
  sendTextMessage, setUserPresence, signUpWithEmail, startLiveWebRtcCall,
  subscribeCallHistory, subscribeChats, subscribeIncomingCalls, subscribeMessages,
  updateCallStatus, updateRemoteUserProfile, type LiveCallController,
} from './services/firebaseService';
import { loadLocalState, saveLocalState } from './services/storage';
import type {
  ActiveCallSession, AppSettings, CallRecord, CallType, ChatMessage, ChatThread,
  HomeTab, IncomingCallDoc, ParticipantProfile, ScreenRoute, UserProfile,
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
  const [route, setRoute] = useState<ScreenRoute>({ name: 'splash' });
  const [homeTab, setHomeTab] = useState<HomeTab>('chats');
  const [chats, setChats] = useState<ChatThread[]>([]);
  const [activeMessages, setActiveMessages] = useState<ChatMessage[]>([]);
  const [calls, setCalls] = useState<CallRecord[]>([]);
  const [incomingCall, setIncomingCall] = useState<IncomingCallDoc | null>(null);
  const [activeCall, setActiveCall] = useState<ActiveCallSession | null>(null);
  const [localStream, setLocalStream] = useState<MediaStream | null>(null);
  const [remoteStream, setRemoteStream] = useState<MediaStream | null>(null);
  const callCtrlRef = useRef<LiveCallController | null>(null);
  const [qrOpen, setQrOpen] = useState(false);
  const [editProfileOpen, setEditProfileOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => setToast(msg), []);

  useEffect(() => {
    saveLocalState({ ...initialLocal, settings, welcomeDismissed, blockedContactIds: blockedIds });
  }, [settings, welcomeDismissed, blockedIds, initialLocal]);

  useEffect(() => {
    const root = document.documentElement;
    const apply = () => {
      const dark = settings.theme === 'dark' || (settings.theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
      root.dataset.theme = dark ? 'dark' : 'light';
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#16110E' : '#FFFBF6');
    };
    apply();
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [settings.theme]);

  useEffect(() => {
    if (!isFirebaseConfigured) { setAuthReady(true); return; }
    return onAuthStateChanged(auth, async (user) => {
      if (user) {
        try {
          const p = await ensureUserProfile(user);
          setProfile(p);
          void setUserPresence(user.uid, true).catch(() => {});
        } catch {
          setProfile({ uid: user.uid, name: user.displayName || 'Textify User', email: user.email || '', username: `@${user.uid.slice(0, 6).toLowerCase()}`, bio: 'Simple. Private. Fast.', avatar: '', online: true });
        }
      } else {
        setProfile(null); setChats([]); setCalls([]); setActiveMessages([]); setIncomingCall(null);
      }
      setAuthReady(true);
    });
  }, []);

  useEffect(() => {
    if (!profile) return;
    const onVis = () => void setUserPresence(profile.uid, !document.hidden).catch(() => {});
    const onUnload = () => void setUserPresence(profile.uid, false).catch(() => {});
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('beforeunload', onUnload);
    return () => { document.removeEventListener('visibilitychange', onVis); window.removeEventListener('beforeunload', onUnload); };
  }, [profile?.uid]);

  useEffect(() => {
    if (!splashDone || !authReady) return;
    if (route.name === 'splash') setRoute(profile ? { name: 'home' } : { name: 'auth' });
    if (route.name === 'auth' && profile) setRoute({ name: 'home' });
    if (route.name !== 'splash' && route.name !== 'auth' && !profile) setRoute({ name: 'auth' });
  }, [splashDone, authReady, profile, route.name]);

  useEffect(() => {
    if (!profile) return;
    const unsubChats = subscribeChats(profile.uid, setChats, (err) => showToast(`Chat sync error: ${err.message}`));
    const unsubCalls = subscribeCallHistory(profile.uid, setCalls);
    const unsubIncoming = subscribeIncomingCalls(profile.uid, (inc) => {
      if (activeCall && inc?.callId === activeCall.callId) return;
      setIncomingCall(inc);
    });
    return () => { unsubChats(); unsubCalls(); unsubIncoming(); };
  }, [profile?.uid]);

  useEffect(() => {
    if (route.name !== 'chat') { setActiveMessages([]); return; }
    return subscribeMessages(route.chatId, setActiveMessages);
  }, [route.name === 'chat' ? route.chatId : '']);

  useEffect(() => {
    if (!activeCall || activeCall.phase !== 'connected') return;
    const id = window.setInterval(() => setActiveCall((prev) => (prev && prev.phase === 'connected' ? { ...prev, elapsedSec: prev.elapsedSec + 1 } : prev)), 1000);
    return () => window.clearInterval(id);
  }, [activeCall?.phase, activeCall?.callId]);

  const cleanupCallMedia = () => { callCtrlRef.current?.cleanup(); callCtrlRef.current = null; setLocalStream(null); setRemoteStream(null); };

  const handleStartCall = async (contact: { contactId: string; contactName: string; contactHandle: string; avatar?: string; type: CallType }) => {
    if (!profile) return;
    if (!navigator.mediaDevices?.getUserMedia) { showToast('Mic/Camera unavailable on this device'); return; }
    try {
      setActiveCall({ callId: `starting-${Date.now()}`, ...contact, direction: 'outgoing', phase: 'ringing', elapsedSec: 0, speaker: true, muted: false, cameraOn: contact.type === 'video', minimized: false, participants: [], isLiveWebRtc: true });
      const ctrl = await startLiveWebRtcCall({
        me: profile,
        callee: { uid: contact.contactId, name: contact.contactName, handle: contact.contactHandle, avatar: contact.avatar },
        type: contact.type,
        onRemoteStream: setRemoteStream,
        onConnected: () => setActiveCall((prev) => (prev ? { ...prev, phase: 'connected' } : null)),
        onRemoteEnded: () => { cleanupCallMedia(); setActiveCall(null); showToast('Call ended'); },
      });
      callCtrlRef.current = ctrl; setLocalStream(ctrl.localStream);
      setActiveCall((prev) => (prev ? { ...prev, callId: ctrl.callId } : null));
    } catch (err) {
      cleanupCallMedia(); setActiveCall(null);
      showToast(err instanceof Error ? err.message : 'Could not start call');
    }
  };

  const handleAcceptIncoming = async () => {
    if (!incomingCall) return;
    const inc = incomingCall; setIncomingCall(null);
    try {
      setActiveCall({ callId: inc.callId, contactId: inc.callerId, contactName: inc.callerName, contactHandle: inc.callerHandle, avatar: inc.callerAvatar, type: inc.type, direction: 'incoming', phase: 'connected', elapsedSec: 0, speaker: true, muted: false, cameraOn: inc.type === 'video', minimized: false, participants: [], isLiveWebRtc: true });
      const ctrl = await answerLiveWebRtcCall({
        incoming: inc, onRemoteStream: setRemoteStream,
        onConnected: () => setActiveCall((prev) => (prev ? { ...prev, phase: 'connected' } : null)),
        onRemoteEnded: () => { cleanupCallMedia(); setActiveCall(null); showToast('Call ended'); },
      });
      callCtrlRef.current = ctrl; setLocalStream(ctrl.localStream);
    } catch (err) {
      cleanupCallMedia(); setActiveCall(null);
      await updateCallStatus(inc.callId, 'declined', 0);
      showToast(err instanceof Error ? err.message : 'Call permission denied');
    }
  };

  const handleDeclineIncoming = async () => {
    if (!incomingCall) return;
    const id = incomingCall.callId; setIncomingCall(null);
    await updateCallStatus(id, 'declined', 0);
  };

  const handleEndActiveCall = async () => {
    if (!activeCall) return;
    const ending = activeCall; cleanupCallMedia(); setActiveCall(null);
    if (!ending.callId.startsWith('starting-')) await updateCallStatus(ending.callId, ending.phase === 'connected' ? 'ended' : 'missed', ending.elapsedSec);
    showToast(`Call with ${ending.contactName} ended`);
  };

  const handleToggleMute = () => setActiveCall((prev) => { if (!prev) return null; const n = !prev.muted; localStream?.getAudioTracks().forEach((t) => (t.enabled = !n)); return { ...prev, muted: n }; });
  const handleToggleCamera = () => setActiveCall((prev) => { if (!prev) return null; const n = !prev.cameraOn; localStream?.getVideoTracks().forEach((t) => (t.enabled = n)); return { ...prev, cameraOn: n }; });
  const handleOpenChat = async (chatId: string) => { if (profile) void markChatRead(chatId, profile.uid); setRoute({ name: 'chat', chatId }); };
  const handleAddFriend = async (friend: ParticipantProfile) => { if (!profile) return; const cid = await openOrCreateDirectChat(profile, friend); showToast(`Added ${friend.name}!`); setRoute({ name: 'chat', chatId: cid }); };

  const activeChat = useMemo(() => { if (route.name !== 'chat') return undefined; const b = chats.find((c) => c.id === route.chatId); return b ? { ...b, messages: activeMessages } : undefined; }, [route, chats, activeMessages]);
  const activeCallRecord = useMemo(() => (route.name === 'call-details' ? calls.find((c) => c.id === route.callId) : undefined), [route, calls]);
  const contactCallHistory = useMemo(() => (activeCallRecord ? calls.filter((c) => c.contactId === activeCallRecord.contactId) : []), [activeCallRecord, calls]);
  const showMiniBar = Boolean(activeCall && activeCall.minimized && route.name !== 'splash');

  return (
    <div className="app-stage">
      <div className="app-shell">
        {showMiniBar && activeCall && <MiniCallBar call={activeCall} onExpand={() => setActiveCall((prev) => (prev ? { ...prev, minimized: false } : null))} onEnd={() => void handleEndActiveCall()} />}
        {route.name === 'splash' && <SplashScreen onComplete={() => setSplashDone(true)} />}
        {route.name === 'auth' && (
          <AuthScreen
            onLogin={async (email, password) => { const p = await loginWithEmail(email, password); setProfile(p); setRoute({ name: 'home' }); showToast(`Welcome back, ${p.name}!`); }}
            onSignup={async (input) => { const p = await signUpWithEmail(input); setProfile(p); setRoute({ name: 'home' }); showToast(`Welcome to Textify, ${p.name}!`); }}
            onResetPassword={resetPassword}
          />
        )}
        {route.name === 'home' && profile && (
          <HomeScreen
            myUid={profile.uid} activeTab={homeTab} onTabChange={setHomeTab} chats={chats} calls={calls}
            welcomeDismissed={welcomeDismissed} onDismissWelcome={() => setWelcomeDismissed(true)}
            onOpenChat={(id) => void handleOpenChat(id)} onOpenCallDetails={(callId) => setRoute({ name: 'call-details', callId })}
            onStartCall={(c) => void handleStartCall(c)} onOpenSettings={() => setRoute({ name: 'settings' })}
            onOpenQr={() => setQrOpen(true)} onOpenNewChat={() => setQrOpen(true)}
            onMarkAllRead={() => { chats.forEach((c) => void markChatRead(c.id, profile.uid)); showToast('All chats marked read'); }}
            onReplaySplash={() => { setSplashDone(false); setRoute({ name: 'splash' }); }} hasMiniCallBar={showMiniBar}
          />
        )}
        {route.name === 'chat' && activeChat && profile && (
          <ChatScreen
            myUid={profile.uid} chat={activeChat} wallpaperEnabled={settings.chatWallpaper} fontSize={settings.fontSize} readReceipts={settings.readReceipts}
            onBack={() => setRoute({ name: 'home' })}
            onSendMessage={async (cid, text) => { try { await sendTextMessage(cid, profile, activeChat.peerUid, text); } catch (e) { showToast(e instanceof Error ? e.message : 'Failed'); } }}
            onSendSticker={async (cid, sid, lbl) => { try { await sendStickerMessage(cid, profile, activeChat.peerUid, sid, lbl); } catch (e) { showToast(e instanceof Error ? e.message : 'Failed'); } }}
            onSendFile={async (cid, file) => { try { showToast(`Sending ${file.name}…`); const r = await sendFileMessage(cid, profile, activeChat.peerUid, file); showToast(r.usedStorage ? `Uploaded ${file.name}` : `Sent ${file.name}!`); } catch (e) { showToast(e instanceof Error ? e.message : 'File upload failed'); } }}
            onDeleteMessage={async (cid, mid) => { await deleteRemoteMessage(cid, mid); showToast('Message deleted'); }}
            onClearChat={async (cid) => { await clearRemoteChat(cid); showToast('Chat cleared'); }}
            onStartCall={(type) => void handleStartCall({ contactId: activeChat.peerUid || activeChat.id, contactName: activeChat.name, contactHandle: activeChat.handle, avatar: activeChat.avatar, type })}
            onViewCallInfo={() => { const found = calls.find((c) => c.contactId === (activeChat.peerUid || activeChat.id)); if (found) setRoute({ name: 'call-details', callId: found.id }); else { setHomeTab('calls'); setRoute({ name: 'home' }); showToast('No calls logged yet'); } }}
            onToast={showToast} hasMiniCallBar={showMiniBar}
          />
        )}
        {route.name === 'call-details' && activeCallRecord && profile && (
          <CallDetailsScreen
            call={activeCallRecord} contactHistory={contactCallHistory} isBlocked={blockedIds.includes(activeCallRecord.contactId)}
            onBack={() => { setHomeTab('calls'); setRoute({ name: 'home' }); }}
            onStartCall={(type) => void handleStartCall({ contactId: activeCallRecord.contactId, contactName: activeCallRecord.contactName, contactHandle: activeCallRecord.contactHandle, avatar: activeCallRecord.avatar, type })}
            onOpenChat={async (cid) => { const f = chats.find((c) => c.peerUid === cid || c.id === cid); if (f) await handleOpenChat(f.id); else { const n = await openOrCreateDirectChat(profile, { uid: cid, name: activeCallRecord.contactName, handle: activeCallRecord.contactHandle, avatar: activeCallRecord.avatar }); await handleOpenChat(n); } }}
            onSelectCall={(id) => setRoute({ name: 'call-details', callId: id })}
            onDeleteCall={async (id) => { await deleteCallRecord(id); setHomeTab('calls'); setRoute({ name: 'home' }); showToast('Call record deleted'); }}
            onToggleBlock={(cid) => { setBlockedIds((prev) => (prev.includes(cid) ? prev.filter((i) => i !== cid) : [...prev, cid])); showToast('Block status updated'); }}
            hasMiniCallBar={showMiniCallBar}
          />
        )}
        {route.name === 'settings' && profile && (
          <SettingsScreen
            profile={profile} settings={settings} blockedCount={blockedIds.length} onBack={() => setRoute({ name: 'home' })}
            onUpdateSettings={(patch) => setSettings((prev) => ({ ...prev, ...patch }))}
            onEditProfile={() => setEditProfileOpen(true)} onOpenQr={() => setQrOpen(true)}
            onClearAllChats={() => { chats.forEach((c) => void clearRemoteChat(c.id)); showToast('All chats cleared'); }}
            onResetApp={async () => { cleanupCallMedia(); setActiveCall(null); await logoutUser(profile.uid); setRoute({ name: 'auth' }); showToast('Signed out of Textify'); }}
            onReplaySplash={() => { setSplashDone(false); setRoute({ name: 'splash' }); }} onToast={showToast} hasMiniCallBar={showMiniBar}
          />
        )}
        {activeCall && !activeCall.minimized && (
          <CallScreen
            call={activeCall} contacts={chats} localStream={localStream} remoteStream={remoteStream}
            onMinimize={() => setActiveCall((prev) => (prev ? { ...prev, minimized: true } : null))}
            onToggleSpeaker={() => setActiveCall((prev) => (prev ? { ...prev, speaker: !prev.speaker } : null))}
            onToggleMute={handleToggleMute} onToggleCamera={handleToggleCamera}
            onAddParticipant={(n) => setActiveCall((prev) => (prev ? { ...prev, participants: [...prev.participants, n] } : null))}
            onEndCall={() => void handleEndActiveCall()} onToast={showToast}
          />
        )}
        {incomingCall && !activeCall && <IncomingCallModal incoming={incomingCall} onAccept={() => void handleAcceptIncoming()} onDecline={() => void handleDeclineIncoming()} />}
        {qrOpen && profile && <QrModal profile={profile} onFindUser={findUserByQuery} onAddFriend={handleAddFriend} onClose={() => setQrOpen(false)} onToast={showToast} />}
        {editProfileOpen && profile && (
          <ProfileEditModal profile={profile} onSave={async (next) => { try { const u = await updateRemoteUserProfile(profile.uid, { name: next.name, username: next.username, bio: next.bio }); setProfile(u); showToast('Profile updated!'); } catch (e) { showToast(e instanceof Error ? e.message : 'Update failed'); } }} onClose={() => setEditProfileOpen(false)} />
        )}
        <Toast message={toast} onDismiss={() => setToast(null)} />
      </div>
    </div>
  );
};

export default App;
