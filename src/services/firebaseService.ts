import {
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updateProfile as updateAuthProfile,
  type User,
} from 'firebase/auth';
import {
  addDoc,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Timestamp,
  type Unsubscribe,
} from 'firebase/firestore';
import { getDownloadURL, ref as storageRef, uploadBytes } from 'firebase/storage';
import { auth, db, storage } from './firebase';
import type {
  CallDirection,
  CallRecord,
  CallType,
  ChatMessage,
  ChatThread,
  IncomingCallDoc,
  MessageAttachment,
  ParticipantProfile,
  UserProfile,
} from '../types';
import { formatCurrentTime } from './storage';

const ICE_SERVERS: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
  ],
};

export const MAX_INLINE_FILE_BYTES = 700 * 1024;

function normalizeHandle(raw: string): string {
  const cleaned = raw.trim().toLowerCase().replace(/^@+/, '').replace(/[^a-z0-9._]/g, '');
  return cleaned || `user${Math.floor(Math.random() * 9000 + 1000)}`;
}

function toMillis(val: unknown): number {
  if (!val) return Date.now();
  if (typeof val === 'number') return val;
  if (typeof (val as Timestamp).toMillis === 'function') return (val as Timestamp).toMillis();
  return Date.now();
}

function formatClockFromMs(ms: number): string {
  return new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

function formatDateLabel(ms: number): string {
  const d = new Date(ms);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return 'Today';
  const y = new Date(now);
  y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return 'Yesterday';
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

export function directChatId(uidA: string, uidB: string): string {
  return [uidA, uidB].sort().join('__');
}

export async function signUpWithEmail(input: {
  name: string;
  username: string;
  email: string;
  password: string;
}): Promise<UserProfile> {
  const cred = await createUserWithEmailAndPassword(auth, input.email, input.password);
  const uid = cred.user.uid;
  const slug = normalizeHandle(input.username);
  let finalSlug = slug;
  const existingUsername = await getDoc(doc(db, 'usernames', slug));
  if (existingUsername.exists()) finalSlug = `${slug}_${uid.slice(0, 4).toLowerCase()}`;
  const finalHandle = `@${finalSlug}`;
  await updateAuthProfile(cred.user, { displayName: input.name });
  const profile: UserProfile = {
    uid, name: input.name, email: input.email, username: finalHandle,
    bio: 'Simple. Private. Fast.', avatar: '', online: true,
  };
  const batch = writeBatch(db);
  batch.set(doc(db, 'users', uid), { ...profile, usernameKey: finalSlug, createdAt: serverTimestamp(), lastSeen: serverTimestamp() });
  batch.set(doc(db, 'usernames', finalSlug), { uid, handle: finalHandle });
  await batch.commit();
  return profile;
}

export async function loginWithEmail(email: string, password: string): Promise<UserProfile> {
  const cred = await signInWithEmailAndPassword(auth, email, password);
  await setUserPresence(cred.user.uid, true).catch(() => {});
  return ensureUserProfile(cred.user);
}

export async function resetPassword(email: string): Promise<void> {
  await sendPasswordResetEmail(auth, email);
}

export async function logoutUser(uid?: string): Promise<void> {
  if (uid) await setUserPresence(uid, false).catch(() => {});
  await signOut(auth);
}

export async function ensureUserProfile(user: User): Promise<UserProfile> {
  const snap = await getDoc(doc(db, 'users', user.uid));
  if (snap.exists()) {
    const d = snap.data();
    return {
      uid: user.uid,
      name: (d.name as string) || user.displayName || 'Textify User',
      email: (d.email as string) || user.email || '',
      username: (d.username as string) || `@${user.uid.slice(0, 6).toLowerCase()}`,
      bio: (d.bio as string) || 'Simple. Private. Fast.',
      avatar: (d.avatar as string) || '',
      online: true,
    };
  }
  const slug = normalizeHandle(user.email?.split('@')[0] || user.uid.slice(0, 6));
  const fallback: UserProfile = {
    uid: user.uid, name: user.displayName || 'Textify User', email: user.email || '',
    username: `@${slug}`, bio: 'Simple. Private. Fast.', avatar: '', online: true,
  };
  await setDoc(doc(db, 'users', user.uid), { ...fallback, usernameKey: slug, createdAt: serverTimestamp(), lastSeen: serverTimestamp() });
  await setDoc(doc(db, 'usernames', slug), { uid: user.uid, handle: fallback.username }, { merge: true });
  return fallback;
}

export async function updateRemoteUserProfile(
  uid: string,
  patch: Partial<Pick<UserProfile, 'name' | 'username' | 'email' | 'avatar' | 'bio'>>
): Promise<UserProfile> {
  const userRef = doc(db, 'users', uid);
  const updates: Record<string, unknown> = { ...patch, updatedAt: serverTimestamp() };
  if (patch.username) {
    const slug = normalizeHandle(patch.username);
    updates.username = `@${slug}`;
    updates.usernameKey = slug;
    await setDoc(doc(db, 'usernames', slug), { uid, handle: `@${slug}` }, { merge: true });
  }
  await updateDoc(userRef, updates);
  const snap = await getDoc(userRef);
  const d = snap.data() ?? {};
  return {
    uid,
    name: (d.name as string) || 'Textify User',
    email: (d.email as string) || '',
    username: (d.username as string) || '@user',
    bio: (d.bio as string) || 'Simple. Private. Fast.',
    avatar: (d.avatar as string) || '',
    online: true,
  };
}

export async function setUserPresence(uid: string, online: boolean): Promise<void> {
  await setDoc(doc(db, 'users', uid), { online, lastSeen: serverTimestamp() }, { merge: true });
}

export async function findUserByQuery(raw: string): Promise<ParticipantProfile | null> {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const qrMatch = trimmed.match(/^textify:\/\/add\/([A-Za-z0-9_-]+)/i);
  if (qrMatch) {
    const snap = await getDoc(doc(db, 'users', qrMatch[1]));
    if (snap.exists()) {
      const d = snap.data();
      return { uid: snap.id, name: (d.name as string) || 'Textify User', handle: (d.username as string) || `@${snap.id.slice(0, 6)}`, email: (d.email as string) || '', avatar: (d.avatar as string) || '', online: Boolean(d.online) };
    }
    return null;
  }
  if (trimmed.includes('@') && trimmed.includes('.')) {
    const q = query(collection(db, 'users'), where('email', '==', trimmed.toLowerCase()), limit(1));
    const res = await getDocs(q);
    if (!res.empty) {
      const snap = res.docs[0];
      const d = snap.data();
      return { uid: snap.id, name: (d.name as string) || 'Textify User', handle: (d.username as string) || '@user', email: (d.email as string) || '', avatar: (d.avatar as string) || '', online: Boolean(d.online) };
    }
  }
  const slug = normalizeHandle(trimmed);
  const unameSnap = await getDoc(doc(db, 'usernames', slug));
  if (unameSnap.exists()) {
    const snap = await getDoc(doc(db, 'users', unameSnap.data().uid as string));
    if (snap.exists()) {
      const d = snap.data();
      return { uid: snap.id, name: (d.name as string) || 'Textify User', handle: (d.username as string) || `@${slug}`, email: (d.email as string) || '', avatar: (d.avatar as string) || '', online: Boolean(d.online) };
    }
  }
  const byId = await getDoc(doc(db, 'users', trimmed));
  if (byId.exists()) {
    const d = byId.data();
    return { uid: byId.id, name: (d.name as string) || 'Textify User', handle: (d.username as string) || '@user', email: (d.email as string) || '', avatar: (d.avatar as string) || '', online: Boolean(d.online) };
  }
  return null;
}

export async function openOrCreateDirectChat(me: UserProfile, friend: ParticipantProfile): Promise<string> {
  const chatId = directChatId(me.uid, friend.uid);
  const chatRef = doc(db, 'chats', chatId);
  const existing = await getDoc(chatRef);
  if (!existing.exists()) {
    await setDoc(chatRef, {
      participants: [me.uid, friend.uid],
      isGroup: false,
      participantProfiles: {
        [me.uid]: { uid: me.uid, name: me.name, handle: me.username, avatar: me.avatar || '' },
        [friend.uid]: { uid: friend.uid, name: friend.name, handle: friend.handle, avatar: friend.avatar || '' },
      },
      unread: { [me.uid]: 0, [friend.uid]: 0 },
      lastMessageText: '',
      lastMessageSenderId: '',
      lastMessageAt: serverTimestamp(),
      createdAt: serverTimestamp(),
    });
  }
  await setDoc(doc(db, 'users', me.uid, 'friends', friend.uid), { uid: friend.uid, name: friend.name, handle: friend.handle, avatar: friend.avatar || '', addedAt: serverTimestamp() }, { merge: true });
  return chatId;
}

export function subscribeChats(myUid: string, onUpdate: (chats: ChatThread[]) => void, onError?: (err: Error) => void): Unsubscribe {
  const q = query(collection(db, 'chats'), where('participants', 'array-contains', myUid));
  return onSnapshot(q, (snap) => {
    const threads: ChatThread[] = snap.docs.map((d) => {
      const data = d.data();
      const participants = (data.participants as string[]) ?? [];
      const profiles = (data.participantProfiles as Record<string, ParticipantProfile>) ?? {};
      const peerUid = participants.find((p) => p !== myUid) ?? myUid;
      const peer = profiles[peerUid];
      const unreadMap = (data.unread as Record<string, number>) ?? {};
      const lastMs = toMillis(data.lastMessageAt ?? data.createdAt);
      return {
        id: d.id, peerUid, participants,
        name: (data.isGroup ? (data.groupName as string) : peer?.name) || 'Friend',
        handle: (data.isGroup ? `${participants.length} members` : peer?.handle) || '@friend',
        avatar: data.isGroup ? (data.groupAvatar as string) : peer?.avatar || '',
        isGroup: Boolean(data.isGroup), memberCount: participants.length,
        online: Boolean(peer?.online),
        lastSeen: data.isGroup ? `${participants.length} members` : peer?.online ? 'Online' : 'Offline',
        unreadCount: Number(unreadMap[myUid] ?? 0),
        lastMessageText: (data.lastMessageText as string) || '',
        lastMessageTime: data.lastMessageText ? formatClockFromMs(lastMs) : '',
        lastMessageSenderId: (data.lastMessageSenderId as string) || '',
        lastMessageAt: lastMs, messages: [],
      };
    });
    threads.sort((a, b) => (b.lastMessageAt ?? 0) - (a.lastMessageAt ?? 0));
    onUpdate(threads);
  }, (err) => onError?.(err));
}

export function subscribeMessages(chatId: string, onUpdate: (messages: ChatMessage[]) => void): Unsubscribe {
  const q = query(collection(db, 'chats', chatId, 'messages'), orderBy('createdAt', 'asc'), limit(150));
  return onSnapshot(q, (snap) => {
    onUpdate(snap.docs.map((d) => {
      const data = d.data();
      const ms = toMillis(data.createdAt);
      return {
        id: d.id, senderId: (data.senderId as string) || '', senderName: data.senderName as string | undefined,
        text: data.text as string | undefined, stickerId: data.stickerId as string | undefined,
        attachment: data.attachment as MessageAttachment | undefined, createdAt: ms,
        time: formatClockFromMs(ms), status: (data.status as 'sent' | 'delivered' | 'read') || 'delivered',
      };
    }));
  });
}

async function bumpChatMeta(chatId: string, senderUid: string, peerUid: string | undefined, preview: string) {
  const updates: Record<string, unknown> = { lastMessageText: preview, lastMessageSenderId: senderUid, lastMessageAt: serverTimestamp() };
  if (peerUid && peerUid !== senderUid) {
    const snap = await getDoc(doc(db, 'chats', chatId));
    updates[`unread.${peerUid}`] = Number(snap.data()?.unread?.[peerUid] ?? 0) + 1;
  }
  await updateDoc(doc(db, 'chats', chatId), updates);
}

export async function sendTextMessage(chatId: string, sender: UserProfile, peerUid: string | undefined, text: string): Promise<void> {
  await addDoc(collection(db, 'chats', chatId, 'messages'), { senderId: sender.uid, senderName: sender.name, text, status: 'delivered', createdAt: serverTimestamp() });
  await bumpChatMeta(chatId, sender.uid, peerUid, text);
}

export async function sendStickerMessage(chatId: string, sender: UserProfile, peerUid: string | undefined, stickerId: string, stickerLabel: string): Promise<void> {
  await addDoc(collection(db, 'chats', chatId, 'messages'), { senderId: sender.uid, senderName: sender.name, stickerId, status: 'delivered', createdAt: serverTimestamp() });
  await bumpChatMeta(chatId, sender.uid, peerUid, `Sticker: ${stickerLabel}`);
}

export function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read file'));
    reader.readAsDataURL(file);
  });
}

export async function sendFileMessage(chatId: string, sender: UserProfile, peerUid: string | undefined, file: File): Promise<{ usedStorage: boolean }> {
  const sizeStr = file.size >= 1024 * 1024 ? `${(file.size / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(file.size / 1024))} KB`;
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  const kind: MessageAttachment['kind'] = ext === 'ppt' || ext === 'pptx' ? 'ppt' : ext === 'pdf' ? 'pdf' : file.type.startsWith('image/') ? 'image' : file.type.startsWith('audio/') ? 'audio' : 'doc';
  let url = '';
  let usedStorage = false;
  if (file.size <= MAX_INLINE_FILE_BYTES) {
    url = await fileToDataUrl(file);
  } else {
    try {
      const sRef = storageRef(storage, `chats/${chatId}/${Date.now()}_${file.name}`);
      await uploadBytes(sRef, file);
      url = await getDownloadURL(sRef);
      usedStorage = true;
    } catch {
      throw new Error(`File is ${sizeStr}. Free Spark Firestore supports inline files up to 700 KB (Firebase Storage needs Blaze plan).`);
    }
  }
  const attachment: MessageAttachment = { kind, fileName: file.name, fileSize: sizeStr, mimeType: file.type || 'application/octet-stream', url };
  await addDoc(collection(db, 'chats', chatId, 'messages'), { senderId: sender.uid, senderName: sender.name, attachment, status: 'delivered', createdAt: serverTimestamp() });
  await bumpChatMeta(chatId, sender.uid, peerUid, `File: ${file.name}`);
  return { usedStorage };
}

export async function markChatRead(chatId: string, myUid: string): Promise<void> {
  await updateDoc(doc(db, 'chats', chatId), { [`unread.${myUid}`]: 0 }).catch(() => {});
}

export async function deleteRemoteMessage(chatId: string, msgId: string): Promise<void> {
  await deleteDoc(doc(db, 'chats', chatId, 'messages', msgId));
}

export async function clearRemoteChat(chatId: string): Promise<void> {
  const snap = await getDocs(collection(db, 'chats', chatId, 'messages'));
  const batch = writeBatch(db);
  snap.docs.forEach((d) => batch.delete(d.ref));
  batch.update(doc(db, 'chats', chatId), { lastMessageText: '', lastMessageSenderId: '' });
  await batch.commit();
}

export interface LiveCallController {
  callId: string;
  pc: RTCPeerConnection;
  localStream: MediaStream;
  remoteStream: MediaStream;
  cleanup: () => void;
}

export async function startLiveWebRtcCall(params: {
  me: UserProfile;
  callee: { uid: string; name: string; handle: string; avatar?: string };
  type: CallType;
  onRemoteStream: (stream: MediaStream) => void;
  onConnected: () => void;
  onRemoteEnded: () => void;
}): Promise<LiveCallController> {
  const localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: params.type === 'video' });
  const remoteStream = new MediaStream();
  const pc = new RTCPeerConnection(ICE_SERVERS);
  localStream.getTracks().forEach((track) => pc.addTrack(track, localStream));
  pc.ontrack = (event) => {
    event.streams[0]?.getTracks().forEach((track) => remoteStream.addTrack(track));
    params.onRemoteStream(remoteStream);
  };
  const callDocRef = doc(collection(db, 'calls'));
  const callId = callDocRef.id;
  pc.onicecandidate = (event) => {
    if (event.candidate) void addDoc(collection(callDocRef, 'offerCandidates'), event.candidate.toJSON());
  };
  const offer = await pc.createOffer();
  await pc.setLocalDescription(offer);
  await setDoc(callDocRef, {
    callerId: params.me.uid, callerName: params.me.name, callerHandle: params.me.username, callerAvatar: params.me.avatar || '',
    calleeId: params.callee.uid, calleeName: params.callee.name, calleeHandle: params.callee.handle, calleeAvatar: params.callee.avatar || '',
    participants: [params.me.uid, params.callee.uid], type: params.type, status: 'ringing', durationSec: 0,
    offer: { type: offer.type, sdp: offer.sdp }, createdAt: serverTimestamp(), timeLabel: formatCurrentTime(), dateLabel: 'Today',
  });
  const unsubCall = onSnapshot(callDocRef, async (snap) => {
    const data = snap.data();
    if (!data) return;
    if (!pc.currentRemoteDescription && data.answer) {
      await pc.setRemoteDescription(new RTCSessionDescription(data.answer));
      params.onConnected();
    }
    if (data.status === 'ended' || data.status === 'declined' || data.status === 'missed') params.onRemoteEnded();
  });
  const unsubAnswerIce = onSnapshot(collection(callDocRef, 'answerCandidates'), (snap) => {
    snap.docChanges().forEach((change) => {
      if (change.type === 'added') void pc.addIceCandidate(new RTCIceCandidate(change.doc.data())).catch(() => {});
    });
  });
  return { callId, pc, localStream, remoteStream, cleanup: () => { unsubCall(); unsubAnswerIce(); localStream.getTracks().forEach((t) => t.stop()); pc.close(); } };
}

export async function answerLiveWebRtcCall(params: {
  incoming: IncomingCallDoc;
  onRemoteStream: (stream: MediaStream) => void;
  onConnected: () => void;
  onRemoteEnded: () => void;
}): Promise<LiveCallController> {
  const localStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: params.incoming.type === 'video' });
  const remoteStream = new MediaStream();
  const pc = new RTCPeerConnection(ICE_SERVERS);
  localStream.getTracks().forEach((track) => pc.addTrack(track, localStream));
  pc.ontrack = (event) => {
    event.streams[0]?.getTracks().forEach((track) => remoteStream.addTrack(track));
    params.onRemoteStream(remoteStream);
  };
  const callDocRef = doc(db, 'calls', params.incoming.callId);
  pc.onicecandidate = (event) => {
    if (event.candidate) void addDoc(collection(callDocRef, 'answerCandidates'), event.candidate.toJSON());
  };
  if (params.incoming.offer) await pc.setRemoteDescription(new RTCSessionDescription(params.incoming.offer));
  const answer = await pc.createAnswer();
  await pc.setLocalDescription(answer);
  await updateDoc(callDocRef, { answer: { type: answer.type, sdp: answer.sdp }, status: 'connected' });
  params.onConnected();
  const unsubCall = onSnapshot(callDocRef, (snap) => {
    const data = snap.data();
    if (!data) return;
    if (data.status === 'ended' || data.status === 'declined' || data.status === 'missed') params.onRemoteEnded();
  });
  const unsubOfferIce = onSnapshot(collection(callDocRef, 'offerCandidates'), (snap) => {
    snap.docChanges().forEach((change) => {
      if (change.type === 'added') void pc.addIceCandidate(new RTCIceCandidate(change.doc.data())).catch(() => {});
    });
  });
  return { callId: params.incoming.callId, pc, localStream, remoteStream, cleanup: () => { unsubCall(); unsubOfferIce(); localStream.getTracks().forEach((t) => t.stop()); pc.close(); } };
}

export async function updateCallStatus(callId: string, status: 'ended' | 'declined' | 'missed', durationSec = 0): Promise<void> {
  await updateDoc(doc(db, 'calls', callId), { status, durationSec, endedAt: serverTimestamp() }).catch(() => {});
}

export function subscribeIncomingCalls(myUid: string, onIncoming: (call: IncomingCallDoc | null) => void): Unsubscribe {
  const q = query(collection(db, 'calls'), where('calleeId', '==', myUid), where('status', '==', 'ringing'));
  return onSnapshot(q, (snap) => {
    if (snap.empty) { onIncoming(null); return; }
    const d = snap.docs[0];
    const data = d.data();
    onIncoming({
      callId: d.id, callerId: data.callerId as string,
      callerName: (data.callerName as string) || 'Friend',
      callerHandle: (data.callerHandle as string) || '@friend',
      callerAvatar: (data.callerAvatar as string) || '',
      calleeId: data.calleeId as string, type: (data.type as CallType) || 'voice',
      status: (data.status as string) || 'ringing',
      offer: data.offer as RTCSessionDescriptionInit | undefined,
    });
  });
}

export function subscribeCallHistory(myUid: string, onUpdate: (calls: CallRecord[]) => void): Unsubscribe {
  const q = query(collection(db, 'calls'), where('participants', 'array-contains', myUid));
  return onSnapshot(q, (snap) => {
    const records: CallRecord[] = snap.docs.map((d) => {
      const data = d.data();
      const ms = toMillis(data.createdAt);
      const isCaller = data.callerId === myUid;
      const status = (data.status as string) || 'ended';
      const direction: CallDirection = status === 'missed' || (status === 'declined' && !isCaller) ? 'missed' : isCaller ? 'outgoing' : 'incoming';
      return {
        id: d.id,
        contactId: isCaller ? (data.calleeId as string) : (data.callerId as string),
        contactName: isCaller ? ((data.calleeName as string) || 'Friend') : ((data.callerName as string) || 'Friend'),
        contactHandle: isCaller ? ((data.calleeHandle as string) || '@friend') : ((data.callerHandle as string) || '@friend'),
        avatar: isCaller ? ((data.calleeAvatar as string) || '') : ((data.callerAvatar as string) || ''),
        direction, type: (data.type as CallType) || 'voice',
        dateLabel: formatDateLabel(ms), timeLabel: formatClockFromMs(ms), timestamp: ms,
        durationSec: Number(data.durationSec ?? 0), networkLabel: 'Wi-Fi · Direct WebRTC',
        qualityLabel: Number(data.durationSec ?? 0) > 0 ? 'HD Audio/Video' : status,
        callerId: data.callerId as string, calleeId: data.calleeId as string, status: status as CallRecord['status'],
      };
    });
    records.sort((a, b) => b.timestamp - a.timestamp);
    onUpdate(records);
  });
}

export async function deleteCallRecord(callId: string): Promise<void> {
  await deleteDoc(doc(db, 'calls', callId));
}

export async function saveFriendCallMetadata(chatId: string, me: UserProfile, friend: ParticipantProfile) {
  await updateDoc(doc(db, 'users', me.uid), { friendIds: arrayUnion(friend.uid) }).catch(() => {});
  return chatId;
}
