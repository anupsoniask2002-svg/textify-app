import {
  createUserWithEmailAndPassword,
  deleteUser,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updateProfile as updateAuthProfile,
  type User,
} from 'firebase/auth';
import {
  addDoc,
  arrayRemove,
  arrayUnion,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  increment,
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
import {
  isNativeAndroid,
  listenNativeScreenShare,
  startNativeScreenShare,
  stopNativeScreenShare,
} from './notifications';
import { enqueueCallPush, enqueueMessagePush, flushPushQueue } from './pushRelay';
import type {
  CallDirection,
  CallRecord,
  CallType,
  ChatMessage,
  ChatThread,
  IncomingCallDoc,
  MessageAttachment,
  MessageStatus,
  ParticipantProfile,
  UserProfile,
} from '../types';
import { formatCurrentTime, formatDateDivider } from './storage';

const ICE_SERVERS: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:stun3.l.google.com:19302' },
    { urls: 'stun:stun4.l.google.com:19302' },
  ],
};

// Peer existence cache so sending messages never stalls on a slow/half-open extra getDoc() round-trip
const activePeerCache = new Set<string>();
const deletedPeerCache = new Set<string>();

async function ensurePeerNotDeleted(peerUid: string, label: string): Promise<void> {
  if (deletedPeerCache.has(peerUid)) {
    throw new Error(`Cannot send ${label} — this account has been deleted.`);
  }
  if (activePeerCache.has(peerUid)) return;
  try {
    const peerSnap = await Promise.race([
      getDoc(doc(db, 'users', peerUid)),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 2500)),
    ]);
    if (peerSnap) {
      if (!peerSnap.exists() || peerSnap.data()?.deleted === true) {
        deletedPeerCache.add(peerUid);
        throw new Error(`Cannot send ${label} — this account has been deleted.`);
      }
      activePeerCache.add(peerUid);
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('deleted')) throw err;
    // Network timeout on pre-check: let Firestore queue and deliver the message immediately
  }
}

/** Max file size stored inline inside a Firestore message doc (free Spark tier, zero card!) */
export const MAX_INLINE_FILE_BYTES = 700 * 1024;

let signupInProgress = false;
export function isSignupInProgress(): boolean {
  return signupInProgress;
}

export function normalizeHandle(raw: string): string {
  return raw.trim().toLowerCase().replace(/^@+/, '').replace(/[^a-z0-9._]/g, '');
}

function toMillis(val: unknown): number {
  if (!val) return Date.now();
  if (typeof val === 'number') return val;
  if (typeof (val as Timestamp).toMillis === 'function') {
    return (val as Timestamp).toMillis();
  }
  return Date.now();
}

function formatClockFromMs(ms: number): string {
  return new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

export function directChatId(uidA: string, uidB: string): string {
  return [uidA, uidB].sort().join('__');
}

function mapUserDoc(uid: string, d: Record<string, unknown>, authUser?: User | null): UserProfile {
  return {
    uid,
    name: (d.name as string) || authUser?.displayName || 'Textify User',
    email: ((d.email as string) || authUser?.email || '').toLowerCase(),
    username: (d.username as string) || `@${uid.slice(0, 6).toLowerCase()}`,
    bio: (d.bio as string) || 'Simple. Private. Fast.',
    avatar: (d.avatar as string) || '',
    online: Boolean(d.online ?? true),
    emailVerified: authUser ? authUser.emailVerified : Boolean(d.emailVerified),
    blockedIds: Array.isArray(d.blockedIds) ? (d.blockedIds as string[]) : [],
  };
}

// ---------------------------------------------------------------------------
// AUTH, EMAIL VERIFICATION & USER PROFILES
// ---------------------------------------------------------------------------

export async function signUpWithEmail(input: {
  name: string;
  username: string;
  email: string;
  password: string;
  avatar?: string;
}): Promise<UserProfile> {
  const cleanEmail = input.email.trim().toLowerCase();
  const cleanName = input.name.trim();
  const slug = normalizeHandle(input.username);

  if (!cleanName) throw new Error('Please enter your full name.');
  if (slug.length < 3) throw new Error('Username must be at least 3 characters (a–z, 0–9, . or _).');
  if (slug.length > 24) throw new Error('Username must be 24 characters or fewer.');

  signupInProgress = true;
  let createdUser: User | null = null;
  try {
    const cred = await createUserWithEmailAndPassword(auth, cleanEmail, input.password);
    createdUser = cred.user;
    const uid = cred.user.uid;

    // Strictly enforce unique @username — reject & roll back Auth user if already taken
    const existingUsername = await getDoc(doc(db, 'usernames', slug));
    if (existingUsername.exists() && existingUsername.data().uid !== uid) {
      await deleteUser(cred.user).catch(() => {});
      createdUser = null;
      throw new Error(`@${slug} is already taken. Please choose a different username.`);
    }

    const finalHandle = `@${slug}`;
    await updateAuthProfile(cred.user, { displayName: cleanName }).catch(() => {});

    const profile: UserProfile = {
      uid,
      name: cleanName,
      email: cleanEmail,
      username: finalHandle,
      bio: 'Simple. Private. Fast.',
      avatar: input.avatar || '',
      online: true,
      emailVerified: false,
      blockedIds: [],
    };

    const batch = writeBatch(db);
    batch.set(doc(db, 'users', uid), {
      uid: profile.uid,
      name: profile.name,
      email: profile.email,
      username: profile.username,
      usernameKey: slug,
      bio: profile.bio,
      avatar: profile.avatar,
      online: true,
      blockedIds: [],
      createdAt: serverTimestamp(),
      lastSeen: serverTimestamp(),
    });
    batch.set(doc(db, 'usernames', slug), { uid, handle: finalHandle });
    await batch.commit();

    // Send free Firebase email verification link
    await sendEmailVerification(cred.user).catch(() => {});
    return profile;
  } catch (err) {
    if (createdUser) {
      await deleteUser(createdUser).catch(() => {});
    }
    throw err;
  } finally {
    signupInProgress = false;
  }
}

export async function loginWithEmail(email: string, password: string): Promise<UserProfile> {
  const cleanEmail = email.trim().toLowerCase();
  const cred = await signInWithEmailAndPassword(auth, cleanEmail, password);
  await cred.user.reload().catch(() => {});
  await setUserPresence(cred.user.uid, true).catch(() => {});
  return ensureUserProfile(cred.user);
}

export async function resetPassword(email: string): Promise<void> {
  await sendPasswordResetEmail(auth, email.trim().toLowerCase());
}

export async function resendVerificationEmail(): Promise<void> {
  if (!auth.currentUser) throw new Error('Please sign in first.');
  await sendEmailVerification(auth.currentUser);
}

export async function reloadAndCheckVerified(): Promise<boolean> {
  if (!auth.currentUser) return false;
  await auth.currentUser.reload();
  return auth.currentUser.emailVerified;
}

export async function logoutUser(uid?: string): Promise<void> {
  if (uid) {
    await setUserPresence(uid, false).catch(() => {});
  }
  await signOut(auth);
}

/**
 * Deletes the current user's Firestore profile, username reservation, and Firebase Auth login.
 * Checks that sign-in is recent before removing Firestore records so existing peers see "Account deleted".
 */
export async function deleteCurrentAccount(profile: UserProfile): Promise<void> {
  const user = auth.currentUser;
  if (!user || user.uid !== profile.uid) {
    throw new Error('Please sign in again before deleting your account.');
  }

  // Require a recent login (< 4 min) so Firebase Auth deleteUser won't reject after Firestore cleanup
  const token = await user.getIdTokenResult(true);
  const authTimeSec = Number(token.claims.auth_time ?? 0);
  if (authTimeSec > 0 && Date.now() - authTimeSec * 1000 > 4 * 60_000) {
    throw new Error('For security, please log out and log back in once, then tap Delete account.');
  }

  const slug = normalizeHandle(profile.username);
  const batch = writeBatch(db);
  batch.set(
    doc(db, 'users', profile.uid),
    {
      deleted: true,
      online: false,
      name: 'Deleted Account',
      username: '',
      usernameKey: '',
      email: '',
      avatar: '',
      lastSeen: serverTimestamp(),
    },
    { merge: true }
  );
  if (slug) {
    batch.delete(doc(db, 'usernames', slug));
  }
  await batch.commit();

  try {
    await deleteUser(user);
  } catch (err) {
    const raw = err instanceof Error ? err.message : String(err);
    if (raw.includes('auth/requires-recent-login')) {
      throw new Error('For security, please log out and log back in once, then tap Delete account.');
    }
    throw err;
  }
}

export async function ensureUserProfile(user: User): Promise<UserProfile> {
  const snap = await getDoc(doc(db, 'users', user.uid));
  if (snap.exists()) {
    return mapUserDoc(user.uid, snap.data(), user);
  }
  const baseSlug = normalizeHandle(user.email?.split('@')[0] || user.uid.slice(0, 6)) || 'user';
  let slug = baseSlug;
  const existing = await getDoc(doc(db, 'usernames', slug));
  if (existing.exists() && existing.data().uid !== user.uid) {
    slug = `${baseSlug}_${user.uid.slice(0, 4).toLowerCase()}`;
  }
  const fallback: UserProfile = {
    uid: user.uid,
    name: user.displayName || 'Textify User',
    email: (user.email || '').toLowerCase(),
    username: `@${slug}`,
    bio: 'Simple. Private. Fast.',
    avatar: '',
    online: true,
    emailVerified: user.emailVerified,
    blockedIds: [],
  };
  const batch = writeBatch(db);
  batch.set(doc(db, 'users', user.uid), {
    uid: fallback.uid,
    name: fallback.name,
    email: fallback.email,
    username: fallback.username,
    usernameKey: slug,
    bio: fallback.bio,
    avatar: '',
    online: true,
    blockedIds: [],
    createdAt: serverTimestamp(),
    lastSeen: serverTimestamp(),
  });
  batch.set(doc(db, 'usernames', slug), { uid: user.uid, handle: fallback.username });
  await batch.commit();
  return fallback;
}

export async function updateRemoteUserProfile(
  uid: string,
  patch: Partial<Pick<UserProfile, 'name' | 'username' | 'avatar' | 'bio'>>
): Promise<UserProfile> {
  const userRef = doc(db, 'users', uid);
  const currentSnap = await getDoc(userRef);
  const current = currentSnap.data() ?? {};
  const oldSlug = (current.usernameKey as string) || normalizeHandle((current.username as string) || '');

  const updates: Record<string, unknown> = { updatedAt: serverTimestamp() };
  if (patch.name !== undefined) {
    const n = patch.name.trim();
    if (!n) throw new Error('Name cannot be empty.');
    updates.name = n;
    if (auth.currentUser?.uid === uid) {
      await updateAuthProfile(auth.currentUser, { displayName: n }).catch(() => {});
    }
  }
  if (patch.bio !== undefined) {
    updates.bio = patch.bio.trim().slice(0, 140) || 'Simple. Private. Fast.';
  }
  if (patch.avatar !== undefined) {
    updates.avatar = patch.avatar;
  }

  let newSlugToDelete: string | null = null;
  if (patch.username !== undefined) {
    const newSlug = normalizeHandle(patch.username);
    if (newSlug.length < 3) {
      throw new Error('Username must be at least 3 characters (a–z, 0–9, . or _).');
    }
    if (newSlug.length > 24) {
      throw new Error('Username must be 24 characters or fewer.');
    }
    if (newSlug !== oldSlug) {
      const takenSnap = await getDoc(doc(db, 'usernames', newSlug));
      if (takenSnap.exists() && takenSnap.data().uid !== uid) {
        throw new Error(`@${newSlug} is already taken. Try another handle.`);
      }
      await setDoc(doc(db, 'usernames', newSlug), { uid, handle: `@${newSlug}` });
      newSlugToDelete = oldSlug || null;
    }
    updates.username = `@${newSlug}`;
    updates.usernameKey = newSlug;
  }

  await updateDoc(userRef, updates);

  // Release old username index entry if changed
  if (newSlugToDelete && newSlugToDelete !== updates.usernameKey) {
    const oldRef = doc(db, 'usernames', newSlugToDelete);
    const oldDoc = await getDoc(oldRef).catch(() => null);
    if (oldDoc?.exists() && oldDoc.data().uid === uid) {
      await deleteDoc(oldRef).catch(() => {});
    }
  }

  const snap = await getDoc(userRef);
  const nextProfile = mapUserDoc(uid, snap.data() ?? {}, auth.currentUser);

  // Propagate updated name / handle / profile picture to existing chats so friends see it live
  try {
    const chatsSnap = await getDocs(
      query(collection(db, 'chats'), where('participants', 'array-contains', uid))
    );
    if (!chatsSnap.empty) {
      const batch = writeBatch(db);
      chatsSnap.docs.forEach((chatDoc) => {
        batch.update(chatDoc.ref, {
          [`participantProfiles.${uid}.name`]: nextProfile.name,
          [`participantProfiles.${uid}.handle`]: nextProfile.username,
          [`participantProfiles.${uid}.avatar`]: nextProfile.avatar,
        });
      });
      await batch.commit();
    }
  } catch {
    // Non-fatal if offline or no chats
  }

  return nextProfile;
}

export async function updateRemoteBlockedIds(uid: string, blockedIds: string[]): Promise<void> {
  await setDoc(doc(db, 'users', uid), { blockedIds }, { merge: true });
}

export async function registerUserDeviceToken(
  uid: string,
  deviceId: string,
  token: string,
  callAlerts = true
): Promise<void> {
  if (!uid || !deviceId || !token) return;
  await setDoc(
    doc(db, 'users', uid, 'devices', deviceId),
    {
      token,
      platform: 'android',
      callAlerts,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  );
}

export async function updateUserDeviceCallAlerts(
  uid: string,
  deviceId: string,
  callAlerts: boolean
): Promise<void> {
  if (!uid || !deviceId) return;
  await setDoc(
    doc(db, 'users', uid, 'devices', deviceId),
    { callAlerts, updatedAt: serverTimestamp() },
    { merge: true }
  ).catch(() => {});
}

export async function unregisterUserDeviceToken(uid: string, deviceId: string): Promise<void> {
  if (!uid || !deviceId) return;
  await deleteDoc(doc(db, 'users', uid, 'devices', deviceId)).catch(() => {});
}

export async function setUserPresence(uid: string, online: boolean): Promise<void> {
  await setDoc(
    doc(db, 'users', uid),
    { online, lastSeen: serverTimestamp() },
    { merge: true }
  );
}

export function subscribeUserPresence(
  uid: string,
  onUpdate: (info: {
    online: boolean;
    lastSeen: string;
    name?: string;
    handle?: string;
    bio?: string;
    avatar?: string;
    deleted?: boolean;
  }) => void
): Unsubscribe {
  return onSnapshot(doc(db, 'users', uid), (snap) => {
    if (!snap.exists() || snap.data()?.deleted === true) {
      deletedPeerCache.add(uid);
      activePeerCache.delete(uid);
      onUpdate({ online: false, lastSeen: 'Account deleted', deleted: true });
      return;
    }
    activePeerCache.add(uid);
    deletedPeerCache.delete(uid);
    const d = snap.data();
    const online = Boolean(d.online);
    const lastMs = d.lastSeen ? toMillis(d.lastSeen) : Date.now();
    const lastSeen = online
      ? 'Online'
      : `Last seen ${formatDateDivider(lastMs)} ${formatClockFromMs(lastMs)}`;
    onUpdate({
      online,
      lastSeen,
      name: d.name as string | undefined,
      handle: d.username as string | undefined,
      bio: d.bio as string | undefined,
      avatar: d.avatar as string | undefined,
      deleted: false,
    });
  });
}

function toParticipantProfile(
  uid: string,
  d: Record<string, unknown>,
  fallbackHandle = '@user'
): ParticipantProfile {
  const online = Boolean(d.online);
  const lastMs = d.lastSeen ? toMillis(d.lastSeen) : 0;
  const lastSeen = online
    ? 'Online'
    : lastMs
      ? `Last seen ${formatDateDivider(lastMs)} ${formatClockFromMs(lastMs)}`
      : 'Offline';
  return {
    uid,
    name: (d.name as string) || 'Textify User',
    handle: (d.username as string) || fallbackHandle,
    email: (d.email as string) || '',
    bio: (d.bio as string) || 'Simple. Private. Fast.',
    avatar: (d.avatar as string) || '',
    online,
    lastSeen,
  };
}

// ---------------------------------------------------------------------------
// FRIEND DISCOVERY & QR CODE ADDING
// ---------------------------------------------------------------------------

export async function findUserByQuery(raw: string): Promise<ParticipantProfile | null> {
  const trimmed = raw.trim();
  if (!trimmed) return null;

  // 1) QR code payload: textify://add/<uid>
  const qrMatch = trimmed.match(/^textify:\/\/add\/([A-Za-z0-9_-]+)/i);
  if (qrMatch) {
    const snap = await getDoc(doc(db, 'users', qrMatch[1]));
    if (snap.exists() && snap.data()?.deleted !== true) {
      return toParticipantProfile(snap.id, snap.data(), `@${snap.id.slice(0, 6)}`);
    }
    return null;
  }

  // 2) Email lookup (case-insensitive via lowercase stored field)
  if (trimmed.includes('@') && trimmed.includes('.')) {
    const q = query(collection(db, 'users'), where('email', '==', trimmed.toLowerCase()), limit(3));
    const res = await getDocs(q);
    const snap = res.docs.find((docSnap) => docSnap.data()?.deleted !== true);
    if (snap) {
      return toParticipantProfile(snap.id, snap.data());
    }
  }

  // 3) Username lookup (@handle or plain handle)
  const slug = normalizeHandle(trimmed);
  if (slug) {
    const unameSnap = await getDoc(doc(db, 'usernames', slug));
    if (unameSnap.exists()) {
      const targetUid = unameSnap.data().uid as string;
      const snap = await getDoc(doc(db, 'users', targetUid));
      if (snap.exists() && snap.data()?.deleted !== true) {
        return toParticipantProfile(snap.id, snap.data(), `@${slug}`);
      }
    }
  }

  // 4) Direct UID fallback
  const byId = await getDoc(doc(db, 'users', trimmed));
  if (byId.exists() && byId.data()?.deleted !== true) {
    return toParticipantProfile(byId.id, byId.data());
  }

  return null;
}

export async function openOrCreateDirectChat(
  me: UserProfile,
  friend: ParticipantProfile
): Promise<string> {
  // Verify the target user still exists and has not been deleted
  const targetSnap = await getDoc(doc(db, 'users', friend.uid));
  if (!targetSnap.exists() || targetSnap.data()?.deleted === true) {
    throw new Error('This account no longer exists or has been deleted.');
  }

  const chatId = directChatId(me.uid, friend.uid);
  const chatRef = doc(db, 'chats', chatId);
  const existing = await getDoc(chatRef);

  if (!existing.exists()) {
    await setDoc(chatRef, {
      participants: [me.uid, friend.uid],
      isGroup: false,
      participantProfiles: {
        [me.uid]: {
          uid: me.uid,
          name: me.name,
          handle: me.username,
          avatar: me.avatar || '',
        },
        [friend.uid]: {
          uid: friend.uid,
          name: friend.name,
          handle: friend.handle,
          avatar: friend.avatar || '',
        },
      },
      unread: { [me.uid]: 0, [friend.uid]: 0 },
      lastMessageText: '',
      lastMessageSenderId: '',
      lastMessageAt: serverTimestamp(),
      createdAt: serverTimestamp(),
    });
  } else {
    // Keep participant profiles fresh when re-opening
    await updateDoc(chatRef, {
      [`participantProfiles.${me.uid}`]: {
        uid: me.uid,
        name: me.name,
        handle: me.username,
        avatar: me.avatar || '',
      },
      [`participantProfiles.${friend.uid}`]: {
        uid: friend.uid,
        name: friend.name,
        handle: friend.handle,
        avatar: friend.avatar || '',
      },
    }).catch(() => {});
  }

  await setDoc(
    doc(db, 'users', me.uid, 'friends', friend.uid),
    {
      uid: friend.uid,
      name: friend.name,
      handle: friend.handle,
      avatar: friend.avatar || '',
      addedAt: serverTimestamp(),
    },
    { merge: true }
  );

  return chatId;
}

export async function createGroupChat(
  me: UserProfile,
  input: {
    name: string;
    description?: string;
    avatar?: string;
    members: ParticipantProfile[];
  }
): Promise<string> {
  const cleanName = input.name.trim();
  if (!cleanName) throw new Error('Please enter a group name.');
  const uniqueMembers = input.members.filter(
    (m, i, arr) => m.uid !== me.uid && arr.findIndex((x) => x.uid === m.uid) === i
  );
  if (uniqueMembers.length === 0) {
    throw new Error('Select at least 1 friend to create a group.');
  }

  const participants = [me.uid, ...uniqueMembers.map((m) => m.uid)];
  const participantProfiles: Record<string, ParticipantProfile> = {
    [me.uid]: {
      uid: me.uid,
      name: me.name,
      handle: me.username,
      avatar: me.avatar || '',
    },
  };
  const unread: Record<string, number> = { [me.uid]: 0 };

  uniqueMembers.forEach((m) => {
    participantProfiles[m.uid] = {
      uid: m.uid,
      name: m.name,
      handle: m.handle,
      avatar: m.avatar || '',
    };
    unread[m.uid] = 0;
  });

  const groupRef = doc(collection(db, 'chats'));
  const welcomeText = `${me.name} created group "${cleanName}"`;
  await setDoc(groupRef, {
    participants,
    isGroup: true,
    groupName: cleanName,
    groupDescription: (input.description || '').trim().slice(0, 120),
    groupAvatar: input.avatar || '',
    createdBy: me.uid,
    admins: [me.uid],
    participantProfiles,
    unread,
    lastMessageText: welcomeText,
    lastMessageSenderId: me.uid,
    lastMessageStatus: 'sent',
    lastMessageAt: serverTimestamp(),
    createdAt: serverTimestamp(),
  });

  await addDoc(collection(db, 'chats', groupRef.id, 'messages'), {
    senderId: me.uid,
    senderName: me.name,
    text: welcomeText,
    status: 'sent',
    createdAt: serverTimestamp(),
  }).catch(() => {});

  return groupRef.id;
}

export async function addGroupMembers(
  chatId: string,
  members: ParticipantProfile[]
): Promise<void> {
  if (members.length === 0) return;
  const updates: Record<string, unknown> = {
    participants: arrayUnion(...members.map((m) => m.uid)),
  };
  members.forEach((m) => {
    updates[`participantProfiles.${m.uid}`] = {
      uid: m.uid,
      name: m.name,
      handle: m.handle,
      avatar: m.avatar || '',
    };
    updates[`unread.${m.uid}`] = 0;
  });
  await updateDoc(doc(db, 'chats', chatId), updates);
}

export async function leaveGroupChat(chatId: string, myUid: string): Promise<void> {
  const ref = doc(db, 'chats', chatId);
  const snap = await getDoc(ref);
  if (!snap.exists()) return;
  const participants = ((snap.data().participants as string[]) ?? []).filter((p) => p !== myUid);
  if (participants.length === 0) {
    await removeFriendAndChat(myUid, chatId);
    return;
  }
  await updateDoc(ref, {
    participants: arrayRemove(myUid),
    admins: arrayRemove(myUid),
  });
}

// ---------------------------------------------------------------------------
// REAL-TIME CHATS & MESSAGES
// ---------------------------------------------------------------------------

export function subscribeChats(
  myUid: string,
  onUpdate: (chats: ChatThread[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  let cancelled = false;
  let retryTimer: number | null = null;
  let innerUnsub: Unsubscribe | null = null;

  const attach = () => {
    if (cancelled) return;
    const q = query(collection(db, 'chats'), where('participants', 'array-contains', myUid));
    innerUnsub = onSnapshot(
      q,
      { includeMetadataChanges: true },
      (snap) => {
        const threads: ChatThread[] = snap.docs.map((d) => {
          const data = d.data();
          const isGroup = Boolean(data.isGroup);
          const participants = (data.participants as string[]) ?? [];
          const profiles = (data.participantProfiles as Record<string, ParticipantProfile>) ?? {};
          const memberProfiles = participants.map(
            (uid) =>
              profiles[uid] ?? {
                uid,
                name: uid === myUid ? 'You' : 'Member',
                handle: `@${uid.slice(0, 6)}`,
                avatar: '',
              }
          );
          const peerUid = participants.find((p) => p !== myUid) ?? myUid;
          const peer = profiles[peerUid];
          const unreadMap = (data.unread as Record<string, number>) ?? {};
          const typingMap = (data.typing as Record<string, number>) ?? {};
          const peerTypingAt = isGroup
            ? Object.entries(typingMap).reduce(
                (maxTs, [uid, ts]) => (uid !== myUid ? Math.max(maxTs, Number(ts ?? 0)) : maxTs),
                0
              )
            : Number(typingMap[peerUid] ?? 0);
          const lastMs = toMillis(data.lastMessageAt ?? data.createdAt);
          const clearedMap = (data.clearedAt as Record<string, unknown>) ?? {};
          const clearedAtMs = toMillis(clearedMap[myUid]);
          const clearedAll = clearedAtMs > 0 && (lastMs === 0 || lastMs <= clearedAtMs);
          const serverStatus = (data.lastMessageStatus as MessageStatus) || 'delivered';
          const lastMessageStatus: MessageStatus = d.metadata.hasPendingWrites
            ? 'sending'
            : serverStatus;

          return {
            id: d.id,
            peerUid: isGroup ? undefined : peerUid,
            participants,
            name: (isGroup ? (data.groupName as string) : peer?.name) || (isGroup ? 'Group' : 'Friend'),
            handle: (isGroup ? `${participants.length} members` : peer?.handle) || '@friend',
            avatar: isGroup ? (data.groupAvatar as string) : peer?.avatar || '',
            isGroup,
            memberCount: participants.length,
            groupDescription: isGroup ? (data.groupDescription as string) || '' : undefined,
            admins: isGroup ? ((data.admins as string[]) ?? []) : undefined,
            memberProfiles: isGroup ? memberProfiles : undefined,
            createdBy: isGroup ? (data.createdBy as string | undefined) : undefined,
            online: Boolean(!isGroup && peer?.online),
            lastSeen: isGroup ? `${participants.length} members` : peer?.online ? 'Online' : 'Offline',
            unreadCount: clearedAll ? 0 : Number(unreadMap[myUid] ?? 0),
            lastMessageText: clearedAll ? '' : (data.lastMessageText as string) || '',
            lastMessageTime: !clearedAll && data.lastMessageText ? formatClockFromMs(lastMs) : '',
            lastMessageSenderId: clearedAll ? '' : (data.lastMessageSenderId as string) || '',
            lastMessageStatus,
            lastMessageAt: lastMs,
            lastMessageId: clearedAll ? '' : (data.lastMessageId as string) || '',
            lastMessagePending: d.metadata.hasPendingWrites,
            clearedAtMs,
            peerTypingAt,
            messages: [],
          };
        });

        threads.sort((a, b) => (b.lastMessageAt ?? 0) - (a.lastMessageAt ?? 0));
        onUpdate(threads);
      },
      (err) => {
        onError?.(err);
        if (!cancelled && retryTimer === null) {
          retryTimer = window.setTimeout(() => {
            retryTimer = null;
            innerUnsub?.();
            attach();
          }, 2500);
        }
      }
    );
  };

  attach();
  return () => {
    cancelled = true;
    if (retryTimer !== null) window.clearTimeout(retryTimer);
    innerUnsub?.();
  };
}

export function subscribeMessages(
  chatId: string,
  onUpdate: (messages: ChatMessage[]) => void,
  myUid?: string,
  clearedAtMs = 0
): Unsubscribe {
  const q = query(
    collection(db, 'chats', chatId, 'messages'),
    orderBy('createdAt', 'asc'),
    limit(150)
  );
  return onSnapshot(q, { includeMetadataChanges: true }, (snap) => {
    const msgs: ChatMessage[] = snap.docs
      .filter((d) => {
        const data = d.data();
        const deletedFor = data.deletedFor;
        if (myUid && Array.isArray(deletedFor) && deletedFor.includes(myUid)) {
          return false;
        }
        if (clearedAtMs > 0) {
          const ms = toMillis(data.createdAt);
          if (ms > 0 && ms <= clearedAtMs) {
            return false;
          }
        }
        return true;
      })
      .map((d) => {
        const data = d.data();
        const ms = toMillis(data.createdAt);
        const serverStatus = (data.status as MessageStatus) || 'sent';
        const status: MessageStatus = d.metadata.hasPendingWrites ? 'sending' : serverStatus;
        return {
          id: d.id,
          senderId: (data.senderId as string) || '',
          senderName: data.senderName as string | undefined,
          text: data.text as string | undefined,
          stickerId: data.stickerId as string | undefined,
          attachment: data.attachment as MessageAttachment | undefined,
          createdAt: ms,
          time: formatClockFromMs(ms),
          status,
          deletedFor: Array.isArray(data.deletedFor) ? (data.deletedFor as string[]) : undefined,
        };
      });
    onUpdate(msgs);
  });
}

function applyBumpChatMetaToBatch(
  batch: ReturnType<typeof writeBatch>,
  chatId: string,
  senderUid: string,
  peerUid: string | undefined,
  preview: string,
  groupParticipants: string[] | undefined,
  messageId: string
): void {
  const updates: Record<string, unknown> = {
    lastMessageText: preview,
    lastMessageSenderId: senderUid,
    lastMessageStatus: 'sent',
    lastMessageAt: serverTimestamp(),
    lastMessageId: messageId,
    [`typing.${senderUid}`]: 0,
  };
  if (groupParticipants && groupParticipants.length > 0) {
    groupParticipants.forEach((uid) => {
      if (uid && uid !== senderUid) {
        updates[`unread.${uid}`] = increment(1);
      }
    });
  } else if (peerUid && peerUid !== senderUid) {
    updates[`unread.${peerUid}`] = increment(1);
  }
  batch.update(doc(db, 'chats', chatId), updates);
}

export async function setChatTyping(
  chatId: string,
  uid: string,
  isTyping: boolean
): Promise<void> {
  await updateDoc(doc(db, 'chats', chatId), {
    [`typing.${uid}`]: isTyping ? Date.now() : 0,
  }).catch(() => {});
}

export async function sendTextMessage(
  chatId: string,
  sender: UserProfile,
  peerUid: string | undefined,
  text: string,
  groupParticipants?: string[]
): Promise<void> {
  if (!groupParticipants && peerUid) {
    await ensurePeerNotDeleted(peerUid, 'message');
  }
  const msgRef = doc(collection(db, 'chats', chatId, 'messages'));
  const batch = writeBatch(db);
  batch.set(msgRef, {
    senderId: sender.uid,
    senderName: sender.name,
    text,
    status: 'sent',
    createdAt: serverTimestamp(),
  });
  applyBumpChatMetaToBatch(batch, chatId, sender.uid, peerUid, text, groupParticipants, msgRef.id);
  // Persist push job BEFORE awaiting commit so offline app-close never loses the push trigger
  enqueueMessagePush(chatId, msgRef.id, true);
  await batch.commit();
  void flushPushQueue();
}

export async function sendStickerMessage(
  chatId: string,
  sender: UserProfile,
  peerUid: string | undefined,
  stickerId: string,
  stickerLabel: string,
  groupParticipants?: string[]
): Promise<void> {
  if (!groupParticipants && peerUid) {
    await ensurePeerNotDeleted(peerUid, 'sticker');
  }
  const msgRef = doc(collection(db, 'chats', chatId, 'messages'));
  const preview = `Sticker: ${stickerLabel}`;
  const batch = writeBatch(db);
  batch.set(msgRef, {
    senderId: sender.uid,
    senderName: sender.name,
    stickerId,
    status: 'sent',
    createdAt: serverTimestamp(),
  });
  applyBumpChatMetaToBatch(batch, chatId, sender.uid, peerUid, preview, groupParticipants, msgRef.id);
  enqueueMessagePush(chatId, msgRef.id, true);
  await batch.commit();
  void flushPushQueue();
}

export function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read file'));
    reader.readAsDataURL(file);
  });
}

export async function sendFileMessage(
  chatId: string,
  sender: UserProfile,
  peerUid: string | undefined,
  file: File,
  duration?: string,
  groupParticipants?: string[]
): Promise<{ usedStorage: boolean }> {
  if (!groupParticipants && peerUid) {
    await ensurePeerNotDeleted(peerUid, 'file');
  }
  const sizeStr =
    file.size >= 1024 * 1024
      ? `${(file.size / (1024 * 1024)).toFixed(1)} MB`
      : `${Math.max(1, Math.round(file.size / 1024))} KB`;

  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  const kind: MessageAttachment['kind'] =
    ext === 'ppt' || ext === 'pptx'
      ? 'ppt'
      : ext === 'pdf'
        ? 'pdf'
        : file.type.startsWith('image/')
          ? 'image'
          : file.type.startsWith('audio/')
            ? 'audio'
            : 'doc';

  let url = '';
  let usedStorage = false;

  if (file.size <= MAX_INLINE_FILE_BYTES) {
    url = await fileToDataUrl(file);
  } else {
    try {
      const path = `chats/${chatId}/${Date.now()}_${file.name}`;
      const sRef = storageRef(storage, path);
      await uploadBytes(sRef, file);
      url = await getDownloadURL(sRef);
      usedStorage = true;
    } catch {
      throw new Error(
        `File is ${sizeStr}. Free Spark Firestore supports inline files up to 700 KB (Firebase Storage needs Blaze plan).`
      );
    }
  }

  const attachment: MessageAttachment = {
    kind,
    fileName: file.name,
    fileSize: sizeStr,
    mimeType: file.type || 'application/octet-stream',
    url,
    ...(duration ? { duration } : {}),
  };

  const msgRef = doc(collection(db, 'chats', chatId, 'messages'));
  const preview = kind === 'audio' ? `Voice note (${duration || sizeStr})` : `File: ${file.name}`;
  const batch = writeBatch(db);
  batch.set(msgRef, {
    senderId: sender.uid,
    senderName: sender.name,
    attachment,
    status: 'sent',
    createdAt: serverTimestamp(),
  });
  applyBumpChatMetaToBatch(batch, chatId, sender.uid, peerUid, preview, groupParticipants, msgRef.id);
  enqueueMessagePush(chatId, msgRef.id, true);
  await batch.commit();
  void flushPushQueue();
  return { usedStorage };
}

export async function markChatDelivered(chatId: string, myUid: string): Promise<void> {
  try {
    const snap = await getDocs(
      query(
        collection(db, 'chats', chatId, 'messages'),
        where('status', '==', 'sent'),
        limit(40)
      )
    );
    const toDeliver = snap.docs.filter((d) => d.data().senderId !== myUid);
    if (toDeliver.length > 0) {
      const batch = writeBatch(db);
      toDeliver.forEach((d) => batch.update(d.ref, { status: 'delivered' }));
      await batch.commit();
    }
    const chatRef = doc(db, 'chats', chatId);
    const chatSnap = await getDoc(chatRef);
    const cd = chatSnap.data();
    if (cd && cd.lastMessageSenderId !== myUid && cd.lastMessageStatus === 'sent') {
      await updateDoc(chatRef, { lastMessageStatus: 'delivered' });
    }
  } catch {
    // Non-fatal
  }
}

export async function markChatRead(
  chatId: string,
  myUid: string,
  sendReadReceipts = true
): Promise<void> {
  await updateDoc(doc(db, 'chats', chatId), {
    [`unread.${myUid}`]: 0,
  }).catch(() => {});
  const nextStatus: MessageStatus = sendReadReceipts ? 'read' : 'delivered';
  try {
    const snap = await getDocs(
      query(
        collection(db, 'chats', chatId, 'messages'),
        where('status', 'in', ['sent', 'delivered']),
        limit(50)
      )
    );
    const toUpdate = snap.docs.filter(
      (d) => d.data().senderId !== myUid && d.data().status !== nextStatus
    );
    if (toUpdate.length > 0) {
      const batch = writeBatch(db);
      toUpdate.forEach((d) => batch.update(d.ref, { status: nextStatus }));
      await batch.commit();
    }
    const chatRef = doc(db, 'chats', chatId);
    const chatSnap = await getDoc(chatRef);
    const cd = chatSnap.data();
    if (
      cd &&
      cd.lastMessageSenderId !== myUid &&
      cd.lastMessageStatus !== 'read' &&
      (nextStatus === 'read' || cd.lastMessageStatus === 'sent')
    ) {
      await updateDoc(chatRef, { lastMessageStatus: nextStatus });
    }
  } catch {
    // Non-fatal
  }
}

export async function deleteMessageForMe(
  chatId: string,
  msgId: string,
  myUid: string
): Promise<void> {
  await updateDoc(doc(db, 'chats', chatId, 'messages', msgId), {
    deletedFor: arrayUnion(myUid),
  });
}

export async function deleteMessagesForMe(
  chatId: string,
  msgIds: string[],
  myUid: string
): Promise<void> {
  if (!msgIds.length) return;
  for (let i = 0; i < msgIds.length; i += 400) {
    const batch = writeBatch(db);
    msgIds.slice(i, i + 400).forEach((id) => {
      batch.update(doc(db, 'chats', chatId, 'messages', id), {
        deletedFor: arrayUnion(myUid),
      });
    });
    await batch.commit();
  }
}

async function syncChatPreviewAfterDelete(chatId: string): Promise<void> {
  try {
    const latestSnap = await getDocs(
      query(collection(db, 'chats', chatId, 'messages'), orderBy('createdAt', 'desc'), limit(1))
    );
    if (latestSnap.empty) {
      await updateDoc(doc(db, 'chats', chatId), {
        lastMessageText: '',
        lastMessageSenderId: '',
        lastMessageId: '',
        lastMessageStatus: 'sent',
      });
    } else {
      const m = latestSnap.docs[0].data();
      const preview = m.text
        ? String(m.text)
        : m.stickerId
          ? 'Sticker'
          : m.attachment?.kind === 'audio'
            ? `Voice note (${m.attachment.duration || m.attachment.fileSize || ''})`
            : m.attachment?.fileName
              ? `File: ${m.attachment.fileName}`
              : '';
      await updateDoc(doc(db, 'chats', chatId), {
        lastMessageText: preview,
        lastMessageSenderId: String(m.senderId || ''),
        lastMessageId: latestSnap.docs[0].id,
        lastMessageStatus: (m.status as MessageStatus) || 'sent',
        lastMessageAt: m.createdAt || serverTimestamp(),
      });
    }
  } catch {
    // Non-fatal
  }
}

export async function deleteRemoteMessage(
  chatId: string,
  msgId: string,
  myUid?: string
): Promise<void> {
  const ref = doc(db, 'chats', chatId, 'messages', msgId);
  if (myUid) {
    const snap = await getDoc(ref);
    if (snap.exists() && snap.data()?.senderId !== myUid) {
      throw new Error('You can only delete your own messages for everyone.');
    }
  }
  await deleteDoc(ref);
  await syncChatPreviewAfterDelete(chatId);
}

export async function deleteRemoteMessages(
  chatId: string,
  msgIds: string[],
  myUid: string
): Promise<number> {
  if (!msgIds.length) return 0;
  const refsToDelete: ReturnType<typeof doc>[] = [];
  for (const id of msgIds) {
    const ref = doc(db, 'chats', chatId, 'messages', id);
    const snap = await getDoc(ref);
    if (snap.exists() && snap.data()?.senderId === myUid) {
      refsToDelete.push(ref);
    }
  }
  if (!refsToDelete.length) {
    throw new Error('You can only delete your own messages for everyone.');
  }
  for (let i = 0; i < refsToDelete.length; i += 400) {
    const batch = writeBatch(db);
    refsToDelete.slice(i, i + 400).forEach((r) => batch.delete(r));
    await batch.commit();
  }
  await syncChatPreviewAfterDelete(chatId);
  return refsToDelete.length;
}

/**
 * Per-user clear chat: records server-authoritative `clearedAt.{myUid}` so clearing
 * NEVER removes messages or Home previews for the other person in the chat.
 */
export async function clearRemoteChat(chatId: string, myUid: string): Promise<void> {
  if (!myUid) {
    throw new Error('Sign in required to clear chat.');
  }
  await updateDoc(doc(db, 'chats', chatId), {
    [`clearedAt.${myUid}`]: serverTimestamp(),
    [`unread.${myUid}`]: 0,
  });
}

export async function removeFriendAndChat(
  myUid: string,
  chatId: string,
  peerUid?: string
): Promise<void> {
  // Remove friend entry (non-fatal if absent)
  if (peerUid) {
    await deleteDoc(doc(db, 'users', myUid, 'friends', peerUid)).catch(() => {});
  }

  // Delete all messages inside the chat in chunks of 400
  const msgsSnap = await getDocs(collection(db, 'chats', chatId, 'messages'));
  for (let i = 0; i < msgsSnap.docs.length; i += 400) {
    const batch = writeBatch(db);
    msgsSnap.docs.slice(i, i + 400).forEach((d) => batch.delete(d.ref));
    await batch.commit();
  }

  // Delete the chat document itself so it disappears cleanly from the Home list
  await deleteDoc(doc(db, 'chats', chatId));
}

// ---------------------------------------------------------------------------
// REAL VOICE & VIDEO CALLS (WebRTC + Firestore Signaling + ICE Queue)
// ---------------------------------------------------------------------------

export interface LiveCallController {
  callId: string;
  pc: RTCPeerConnection;
  localStream: MediaStream;
  remoteStream: MediaStream;
  startScreenShare: () => Promise<MediaStream | null>;
  stopScreenShare: () => Promise<void>;
  cleanup: () => void;
}

const SCREEN_CHUNK_CHARS = 12_000;

function attachScreenShareHelpers(params: {
  myUid: string;
  isCaller: boolean;
  pc: RTCPeerConnection;
  callDocRef: ReturnType<typeof doc>;
  localStream: MediaStream;
  getOfferSeq: () => number;
  setOfferSeq: (n: number) => void;
  onRemoteScreenFrame?: (dataUrl: string | null) => void;
  onLocalScreenFrame?: (dataUrl: string | null) => void;
  onLocalScreenStopped?: () => void;
  onPeerScreenSharing?: (sharing: boolean) => void;
}) {
  let screenStream: MediaStream | null = null;
  let originalCamTrack: MediaStreamTrack | null =
    params.localStream.getVideoTracks()[0] ?? null;
  let addedVideoSender: RTCRtpSender | null = null;
  let screenDc: RTCDataChannel | null = null;
  let removeNativeListeners: (() => void) | null = null;
  let nativeSharingActive = false;
  let localSharingFlag = false;
  let peerSharing = false;
  let frameSeq = 0;

  // Incoming chunk reassembly buffer
  const recvBuffers = new Map<number, { total: number; parts: string[]; count: number }>();

  const setPeerSharing = (val: boolean) => {
    if (peerSharing !== val) {
      peerSharing = val;
      params.onPeerScreenSharing?.(val);
    }
    if (!val) {
      recvBuffers.clear();
      params.onRemoteScreenFrame?.(null);
    }
  };

  const sendDataChannelMsg = (payload: Record<string, unknown>) => {
    if (screenDc && screenDc.readyState === 'open') {
      try {
        screenDc.send(JSON.stringify(payload));
      } catch {
        // Ignore
      }
    }
  };

  const writeSharerDoc = (uid: string | null) => {
    void updateDoc(params.callDocRef, { screenSharerUid: uid }).catch(() => {});
  };

  const bindDataChannel = (dc: RTCDataChannel) => {
    screenDc = dc;
    dc.onmessage = (ev) => {
      if (typeof ev.data !== 'string') return;
      try {
        const msg = JSON.parse(ev.data) as {
          t?: string;
          u?: string;
          s?: number;
          i?: number;
          n?: number;
          d?: string;
        };
        if (msg.t === 'start') {
          if (localSharingFlag && !params.isCaller) {
            // Tie-break: caller wins simultaneous screen-share tap
            void stopScreenShare().then(() => params.onLocalScreenStopped?.());
          }
          setPeerSharing(true);
          return;
        }
        if (msg.t === 'stop') {
          setPeerSharing(false);
          return;
        }
        if (
          msg.t === 'f' &&
          typeof msg.s === 'number' &&
          typeof msg.i === 'number' &&
          typeof msg.n === 'number' &&
          typeof msg.d === 'string'
        ) {
          if (!peerSharing) setPeerSharing(true);
          let entry = recvBuffers.get(msg.s);
          if (!entry) {
            // Drop stale incomplete frames if we moved ahead
            if (recvBuffers.size > 2) {
              const oldest = Math.min(...recvBuffers.keys());
              recvBuffers.delete(oldest);
            }
            entry = { total: msg.n, parts: new Array<string>(msg.n), count: 0 };
            recvBuffers.set(msg.s, entry);
          }
          if (entry.parts[msg.i] === undefined) {
            entry.parts[msg.i] = msg.d;
            entry.count += 1;
          }
          if (entry.count === entry.total) {
            const full = entry.parts.join('');
            recvBuffers.delete(msg.s);
            params.onRemoteScreenFrame?.(full);
          }
        }
      } catch {
        // Ignore malformed frame packets
      }
    };
    dc.onclose = () => {
      setPeerSharing(false);
    };
  };

  const sendDataChannelFrame = (dataUrl: string) => {
    if (!screenDc || screenDc.readyState !== 'open') return;
    // Skip frame cleanly if send buffer is congested so audio & latency stay snappy
    if (screenDc.bufferedAmount > 96_000) return;
    frameSeq += 1;
    const total = Math.ceil(dataUrl.length / SCREEN_CHUNK_CHARS);
    for (let i = 0; i < total; i += 1) {
      const chunk = dataUrl.slice(i * SCREEN_CHUNK_CHARS, (i + 1) * SCREEN_CHUNK_CHARS);
      try {
        screenDc.send(JSON.stringify({ t: 'f', s: frameSeq, i, n: total, d: chunk }));
      } catch {
        break;
      }
    }
  };

  const sendDataChannelStart = () => sendDataChannelMsg({ t: 'start', u: params.myUid });
  const sendDataChannelStop = () => sendDataChannelMsg({ t: 'stop' });

  const syncRemoteSharer = (sharerUid: unknown) => {
    const clean = typeof sharerUid === 'string' && sharerUid.length > 0 ? sharerUid : null;
    if (clean && clean !== params.myUid) {
      if (localSharingFlag && !params.isCaller) {
        void stopScreenShare().then(() => params.onLocalScreenStopped?.());
      }
      setPeerSharing(true);
    } else if (!clean) {
      setPeerSharing(false);
    }
  };

  const renegotiate = async () => {
    const nextSeq = params.getOfferSeq() + 1;
    params.setOfferSeq(nextSeq);
    const offer = await params.pc.createOffer();
    await params.pc.setLocalDescription(offer);
    await updateDoc(params.callDocRef, {
      offer: { type: offer.type, sdp: offer.sdp },
      offerSeq: nextSeq,
    });
  };

  const startScreenShare = async (): Promise<MediaStream | null> => {
    if (peerSharing) {
      throw new Error('The other person is already sharing their screen.');
    }
    // Path 1: Native Android APK via MediaProjection + Foreground Service -> WebRTC DataChannel
    if (isNativeAndroid()) {
      removeNativeListeners?.();
      removeNativeListeners = await listenNativeScreenShare({
        onFrame: (dataUrl) => {
          params.onLocalScreenFrame?.(dataUrl);
          sendDataChannelFrame(dataUrl);
        },
        onStopped: () => {
          if (nativeSharingActive) {
            nativeSharingActive = false;
            localSharingFlag = false;
            sendDataChannelStop();
            writeSharerDoc(null);
            params.onLocalScreenFrame?.(null);
            params.onLocalScreenStopped?.();
          }
          removeNativeListeners?.();
          removeNativeListeners = null;
        },
      });
      try {
        const started = await startNativeScreenShare();
        if (!started) {
          removeNativeListeners?.();
          removeNativeListeners = null;
          throw new Error('Could not start screen sharing.');
        }
        if (peerSharing) {
          // Peer beat us to it while Android's permission sheet was open
          await stopNativeScreenShare();
          removeNativeListeners?.();
          removeNativeListeners = null;
          throw new Error('The other person is already sharing their screen.');
        }
        nativeSharingActive = true;
        localSharingFlag = true;
        sendDataChannelStart();
        writeSharerDoc(params.myUid);
        return null;
      } catch (err) {
        removeNativeListeners?.();
        removeNativeListeners = null;
        throw err;
      }
    }

    // Path 2: Desktop / Chrome web browsers via standard getDisplayMedia video track
    if (!navigator.mediaDevices?.getDisplayMedia) {
      throw new Error('Screen share is unavailable in this browser.');
    }
    const stream = await navigator.mediaDevices.getDisplayMedia({
      video: true,
      audio: false,
    });
    if (peerSharing) {
      stream.getTracks().forEach((t) => t.stop());
      throw new Error('The other person is already sharing their screen.');
    }
    screenStream = stream;
    const screenTrack = stream.getVideoTracks()[0];
    if (!screenTrack) {
      stream.getTracks().forEach((t) => t.stop());
      throw new Error('Could not capture screen video.');
    }

    const videoSender = params.pc.getSenders().find((s) => s.track?.kind === 'video');
    if (videoSender) {
      if (!originalCamTrack) originalCamTrack = videoSender.track;
      await videoSender.replaceTrack(screenTrack);
    } else {
      addedVideoSender = params.pc.addTrack(screenTrack, stream);
      await renegotiate();
    }
    localSharingFlag = true;
    sendDataChannelStart();
    writeSharerDoc(params.myUid);
    return stream;
  };

  const stopScreenShare = async (): Promise<void> => {
    const wasLocal = localSharingFlag;
    localSharingFlag = false;
    if (nativeSharingActive || isNativeAndroid()) {
      nativeSharingActive = false;
      if (wasLocal) {
        sendDataChannelStop();
        writeSharerDoc(null);
      }
      params.onLocalScreenFrame?.(null);
      await stopNativeScreenShare();
      removeNativeListeners?.();
      removeNativeListeners = null;
    }
    if (screenStream) {
      screenStream.getTracks().forEach((t) => t.stop());
      screenStream = null;
      if (wasLocal) {
        sendDataChannelStop();
        writeSharerDoc(null);
      }
    }
    if (addedVideoSender) {
      try {
        params.pc.removeTrack(addedVideoSender);
      } catch {
        // Ignore
      }
      addedVideoSender = null;
      await renegotiate().catch(() => {});
    } else if (originalCamTrack) {
      const videoSender = params.pc.getSenders().find((s) => s.track?.kind === 'video');
      if (videoSender) {
        await videoSender.replaceTrack(originalCamTrack).catch(() => {});
      }
    }
  };

  return {
    bindDataChannel,
    syncRemoteSharer,
    startScreenShare,
    stopScreenShare,
    cleanupScreen: () => {
      if (localSharingFlag || nativeSharingActive) {
        localSharingFlag = false;
        nativeSharingActive = false;
        sendDataChannelStop();
        writeSharerDoc(null);
        void stopNativeScreenShare();
      }
      removeNativeListeners?.();
      removeNativeListeners = null;
      params.onLocalScreenFrame?.(null);
      setPeerSharing(false);
      if (screenStream) {
        screenStream.getTracks().forEach((t) => t.stop());
        screenStream = null;
      }
      try {
        screenDc?.close();
      } catch {
        // Ignore
      }
      screenDc = null;
    },
  };
}

export async function startLiveWebRtcCall(params: {
  me: UserProfile;
  callee: { uid: string; name: string; handle: string; avatar?: string };
  type: CallType;
  onRemoteStream: (stream: MediaStream) => void;
  onConnected: () => void;
  onRemoteEnded: () => void;
  onRemoteScreenFrame?: (dataUrl: string | null) => void;
  onLocalScreenFrame?: (dataUrl: string | null) => void;
  onLocalScreenStopped?: () => void;
  onPeerScreenSharing?: (sharing: boolean) => void;
}): Promise<LiveCallController> {
  const localStream = await navigator.mediaDevices.getUserMedia({
    audio: true,
    video: params.type === 'video',
  });
  const remoteStream = new MediaStream();
  const pc = new RTCPeerConnection(ICE_SERVERS);
  const pendingIce: RTCIceCandidateInit[] = [];
  let offerSeq = 1;
  let answerSeqHandled = 0;

  // Create bidirectional P2P DataChannel BEFORE createOffer so both caller and callee
  // can share their native Android screen over WebRTC with zero database load!
  const screenDc = pc.createDataChannel('screen', { ordered: true });

  localStream.getTracks().forEach((track) => pc.addTrack(track, localStream));
  pc.ontrack = (event) => {
    const incomingTrack = event.track;
    if (!remoteStream.getTracks().some((t) => t.id === incomingTrack.id)) {
      remoteStream.addTrack(incomingTrack);
    }
    params.onRemoteStream(new MediaStream(remoteStream.getTracks()));
  };

  const callDocRef = doc(collection(db, 'calls'));
  const callId = callDocRef.id;
  const offerCandidatesCol = collection(callDocRef, 'offerCandidates');
  const answerCandidatesCol = collection(callDocRef, 'answerCandidates');

  const screen = attachScreenShareHelpers({
    myUid: params.me.uid,
    isCaller: true,
    pc,
    callDocRef,
    localStream,
    getOfferSeq: () => offerSeq,
    setOfferSeq: (n) => {
      offerSeq = n;
    },
    onRemoteScreenFrame: params.onRemoteScreenFrame,
    onLocalScreenFrame: params.onLocalScreenFrame,
    onLocalScreenStopped: params.onLocalScreenStopped,
    onPeerScreenSharing: params.onPeerScreenSharing,
  });
  screen.bindDataChannel(screenDc);
  pc.ondatachannel = (ev) => {
    if (ev.channel.label === 'screen') screen.bindDataChannel(ev.channel);
  };

  pc.onicecandidate = (event) => {
    if (event.candidate) {
      void addDoc(offerCandidatesCol, event.candidate.toJSON());
    }
  };

  const offer = await pc.createOffer();
  await pc.setLocalDescription(offer);

  // Clean up any stale unanswered ringing call docs from this caller to the same callee
  void getDocs(query(collection(db, 'calls'), where('participants', 'array-contains', params.me.uid)))
    .then((oldSnap) => {
      oldSnap.docs.forEach((d) => {
        const od = d.data();
        if (od.callerId === params.me.uid && od.calleeId === params.callee.uid && od.status === 'ringing') {
          void updateDoc(d.ref, { status: 'missed', endedAt: serverTimestamp() }).catch(() => {});
        }
      });
    })
    .catch(() => {});

  await setDoc(callDocRef, {
    callerId: params.me.uid,
    callerName: params.me.name,
    callerHandle: params.me.username,
    callerAvatar: params.me.avatar || '',
    calleeId: params.callee.uid,
    calleeName: params.callee.name,
    calleeHandle: params.callee.handle,
    calleeAvatar: params.callee.avatar || '',
    participants: [params.me.uid, params.callee.uid],
    type: params.type,
    status: 'ringing',
    durationSec: 0,
    offer: { type: offer.type, sdp: offer.sdp },
    offerSeq,
    callerCreatedAt: Date.now(),
    createdAt: serverTimestamp(),
    timeLabel: formatCurrentTime(),
    dateLabel: 'Today',
  });

  enqueueCallPush(callId);

  const flushIce = async () => {
    while (pendingIce.length > 0 && pc.remoteDescription) {
      const next = pendingIce.shift();
      if (next) await pc.addIceCandidate(new RTCIceCandidate(next)).catch(() => {});
    }
  };

  const unsubCall = onSnapshot(callDocRef, async (snap) => {
    const data = snap.data();
    if (!data) return;
    screen.syncRemoteSharer(data.screenSharerUid);
    const remoteAnswerSeq = Number(data.answerSeq ?? 1);
    if (
      data.answer &&
      (!pc.currentRemoteDescription || remoteAnswerSeq > answerSeqHandled)
    ) {
      answerSeqHandled = remoteAnswerSeq;
      await pc.setRemoteDescription(new RTCSessionDescription(data.answer)).catch(() => {});
      await flushIce();
      params.onConnected();
    } else if (data.offer && Number(data.offerSeq ?? 0) > offerSeq) {
      offerSeq = Number(data.offerSeq);
      await pc.setRemoteDescription(new RTCSessionDescription(data.offer)).catch(() => {});
      const ans = await pc.createAnswer();
      await pc.setLocalDescription(ans);
      answerSeqHandled = offerSeq;
      await updateDoc(callDocRef, {
        answer: { type: ans.type, sdp: ans.sdp },
        answerSeq: offerSeq,
      }).catch(() => {});
    }
    if (data.status === 'ended' || data.status === 'declined' || data.status === 'missed') {
      params.onRemoteEnded();
    }
  });

  const unsubAnswerIce = onSnapshot(answerCandidatesCol, (snap) => {
    snap.docChanges().forEach((change) => {
      if (change.type === 'added') {
        const raw = change.doc.data() as RTCIceCandidateInit;
        if (pc.remoteDescription) {
          void pc.addIceCandidate(new RTCIceCandidate(raw)).catch(() => {});
        } else {
          pendingIce.push(raw);
        }
      }
    });
  });

  const cleanup = () => {
    screen.cleanupScreen();
    unsubCall();
    unsubAnswerIce();
    localStream.getTracks().forEach((t) => t.stop());
    pc.close();
  };

  return {
    callId,
    pc,
    localStream,
    remoteStream,
    startScreenShare: screen.startScreenShare,
    stopScreenShare: screen.stopScreenShare,
    cleanup,
  };
}

export async function answerLiveWebRtcCall(params: {
  incoming: IncomingCallDoc;
  onRemoteStream: (stream: MediaStream) => void;
  onConnected: () => void;
  onRemoteEnded: () => void;
  onRemoteScreenFrame?: (dataUrl: string | null) => void;
  onLocalScreenFrame?: (dataUrl: string | null) => void;
  onLocalScreenStopped?: () => void;
  onPeerScreenSharing?: (sharing: boolean) => void;
}): Promise<LiveCallController> {
  const localStream = await navigator.mediaDevices.getUserMedia({
    audio: true,
    video: params.incoming.type === 'video',
  });
  const remoteStream = new MediaStream();
  const pc = new RTCPeerConnection(ICE_SERVERS);
  const pendingIce: RTCIceCandidateInit[] = [];
  let offerSeqHandled = 1;
  let answerSeq = 1;

  localStream.getTracks().forEach((track) => pc.addTrack(track, localStream));
  pc.ontrack = (event) => {
    const incomingTrack = event.track;
    if (!remoteStream.getTracks().some((t) => t.id === incomingTrack.id)) {
      remoteStream.addTrack(incomingTrack);
    }
    params.onRemoteStream(new MediaStream(remoteStream.getTracks()));
  };

  const callDocRef = doc(db, 'calls', params.incoming.callId);
  const offerCandidatesCol = collection(callDocRef, 'offerCandidates');
  const answerCandidatesCol = collection(callDocRef, 'answerCandidates');

  const screen = attachScreenShareHelpers({
    myUid: params.incoming.calleeId,
    isCaller: false,
    pc,
    callDocRef,
    localStream,
    getOfferSeq: () => offerSeqHandled,
    setOfferSeq: (n) => {
      offerSeqHandled = n;
    },
    onRemoteScreenFrame: params.onRemoteScreenFrame,
    onLocalScreenFrame: params.onLocalScreenFrame,
    onLocalScreenStopped: params.onLocalScreenStopped,
    onPeerScreenSharing: params.onPeerScreenSharing,
  });

  pc.ondatachannel = (ev) => {
    if (ev.channel.label === 'screen') {
      screen.bindDataChannel(ev.channel);
    }
  };

  pc.onicecandidate = (event) => {
    if (event.candidate) {
      void addDoc(answerCandidatesCol, event.candidate.toJSON());
    }
  };

  const flushIce = async () => {
    while (pendingIce.length > 0 && pc.remoteDescription) {
      const next = pendingIce.shift();
      if (next) await pc.addIceCandidate(new RTCIceCandidate(next)).catch(() => {});
    }
  };

  let callDataOffer = params.incoming.offer;
  if (!callDataOffer) {
    const snap = await getDoc(callDocRef);
    if (!snap.exists()) {
      localStream.getTracks().forEach((t) => t.stop());
      pc.close();
      throw new Error('This call has already ended.');
    }
    const rawData = snap.data();
    if (rawData.status !== 'ringing') {
      localStream.getTracks().forEach((t) => t.stop());
      pc.close();
      throw new Error('This call is no longer ringing.');
    }
    callDataOffer = rawData.offer as RTCSessionDescriptionInit | undefined;
    if (!callDataOffer) {
      localStream.getTracks().forEach((t) => t.stop());
      pc.close();
      throw new Error('Call connection data unavailable.');
    }
  }
  await pc.setRemoteDescription(new RTCSessionDescription(callDataOffer));
  await flushIce();
  const answer = await pc.createAnswer();
  await pc.setLocalDescription(answer);

  await updateDoc(callDocRef, {
    answer: { type: answer.type, sdp: answer.sdp },
    answerSeq: 1,
    status: 'connected',
  });
  params.onConnected();

  const unsubCall = onSnapshot(callDocRef, async (snap) => {
    const data = snap.data();
    if (!data) return;
    screen.syncRemoteSharer(data.screenSharerUid);
    const remoteOfferSeq = Number(data.offerSeq ?? 1);
    if (data.offer && remoteOfferSeq > offerSeqHandled) {
      offerSeqHandled = remoteOfferSeq;
      await pc.setRemoteDescription(new RTCSessionDescription(data.offer)).catch(() => {});
      const ans = await pc.createAnswer();
      await pc.setLocalDescription(ans);
      answerSeq = remoteOfferSeq;
      await updateDoc(callDocRef, {
        answer: { type: ans.type, sdp: ans.sdp },
        answerSeq: remoteOfferSeq,
      }).catch(() => {});
    } else if (data.answer && Number(data.answerSeq ?? 0) > answerSeq) {
      answerSeq = Number(data.answerSeq);
      await pc.setRemoteDescription(new RTCSessionDescription(data.answer)).catch(() => {});
    }
    if (data.status === 'ended' || data.status === 'declined' || data.status === 'missed') {
      params.onRemoteEnded();
    }
  });

  const unsubOfferIce = onSnapshot(offerCandidatesCol, (snap) => {
    snap.docChanges().forEach((change) => {
      if (change.type === 'added') {
        const raw = change.doc.data() as RTCIceCandidateInit;
        if (pc.remoteDescription) {
          void pc.addIceCandidate(new RTCIceCandidate(raw)).catch(() => {});
        } else {
          pendingIce.push(raw);
        }
      }
    });
  });

  const cleanup = () => {
    screen.cleanupScreen();
    unsubCall();
    unsubOfferIce();
    localStream.getTracks().forEach((t) => t.stop());
    pc.close();
  };

  return {
    callId: params.incoming.callId,
    pc,
    localStream,
    remoteStream,
    startScreenShare: screen.startScreenShare,
    stopScreenShare: screen.stopScreenShare,
    cleanup,
  };
}

export async function updateCallStatus(
  callId: string,
  status: 'ended' | 'declined' | 'missed',
  durationSec = 0
): Promise<void> {
  await updateDoc(doc(db, 'calls', callId), {
    status,
    durationSec,
    endedAt: serverTimestamp(),
  }).catch(() => {});
}

export async function getCallById(callId: string): Promise<IncomingCallDoc | null> {
  if (!callId) return null;
  try {
    const snap = await getDoc(doc(db, 'calls', callId));
    if (!snap.exists()) return null;
    const data = snap.data();
    return {
      callId: snap.id,
      callerId: (data.callerId as string) || '',
      callerName: (data.callerName as string) || 'Friend',
      callerHandle: (data.callerHandle as string) || '@friend',
      callerAvatar: (data.callerAvatar as string) || '',
      calleeId: (data.calleeId as string) || '',
      type: (data.type as CallType) || 'voice',
      status: (data.status as string) || 'ended',
      offer: data.offer as RTCSessionDescriptionInit | undefined,
    };
  } catch {
    return null;
  }
}

export function subscribeIncomingCalls(
  myUid: string,
  onIncoming: (call: IncomingCallDoc | null) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  // MUST filter by `participants` array-contains so Firestore security rules allow the list query!
  // 5-minute freshness window avoids silently dropping calls when two phones' clocks differ slightly.
  let cancelled = false;
  let retryTimer: number | null = null;
  let innerUnsub: Unsubscribe | null = null;

  const attach = () => {
    if (cancelled) return;
    const q = query(collection(db, 'calls'), where('participants', 'array-contains', myUid));
    innerUnsub = onSnapshot(
      q,
      (snap) => {
        const now = Date.now();
        const ringing = snap.docs
          .map((d) => ({
            id: d.id,
            data: d.data(),
            ms: toMillis(d.data().createdAt || d.data().callerCreatedAt),
          }))
          .filter(
            (x) =>
              x.data.calleeId === myUid &&
              x.data.status === 'ringing' &&
              now - x.ms < 300_000
          )
          .sort((a, b) => b.ms - a.ms);

        if (ringing.length === 0) {
          onIncoming(null);
          return;
        }
        const { id, data } = ringing[0];
        onIncoming({
          callId: id,
          callerId: data.callerId as string,
          callerName: (data.callerName as string) || 'Friend',
          callerHandle: (data.callerHandle as string) || '@friend',
          callerAvatar: (data.callerAvatar as string) || '',
          calleeId: data.calleeId as string,
          type: (data.type as CallType) || 'voice',
          status: (data.status as string) || 'ringing',
          offer: data.offer as RTCSessionDescriptionInit | undefined,
        });
      },
      (err) => {
        onError?.(err);
        if (!cancelled && retryTimer === null) {
          retryTimer = window.setTimeout(() => {
            retryTimer = null;
            innerUnsub?.();
            attach();
          }, 2500);
        }
      }
    );
  };

  attach();
  return () => {
    cancelled = true;
    if (retryTimer !== null) window.clearTimeout(retryTimer);
    innerUnsub?.();
  };
}

export function subscribeCallHistory(
  myUid: string,
  onUpdate: (calls: CallRecord[]) => void
): Unsubscribe {
  const q = query(collection(db, 'calls'), where('participants', 'array-contains', myUid));
  return onSnapshot(q, (snap) => {
    const records: CallRecord[] = snap.docs.map((d) => {
      const data = d.data();
      const ms = toMillis(data.createdAt);
      const isCaller = data.callerId === myUid;
      const status = (data.status as string) || 'ended';
      const direction: CallDirection =
        status === 'missed' || (status === 'declined' && !isCaller)
          ? 'missed'
          : isCaller
            ? 'outgoing'
            : 'incoming';

      return {
        id: d.id,
        contactId: isCaller ? (data.calleeId as string) : (data.callerId as string),
        contactName: isCaller
          ? ((data.calleeName as string) || 'Friend')
          : ((data.callerName as string) || 'Friend'),
        contactHandle: isCaller
          ? ((data.calleeHandle as string) || '@friend')
          : ((data.callerHandle as string) || '@friend'),
        avatar: isCaller
          ? ((data.calleeAvatar as string) || '')
          : ((data.callerAvatar as string) || ''),
        direction,
        type: (data.type as CallType) || 'voice',
        dateLabel: formatDateDivider(ms),
        timeLabel: formatClockFromMs(ms),
        timestamp: ms,
        durationSec: Number(data.durationSec ?? 0),
        networkLabel: 'Wi-Fi · Direct WebRTC',
        qualityLabel: Number(data.durationSec ?? 0) > 0 ? 'HD Audio/Video' : status,
        callerId: data.callerId as string,
        calleeId: data.calleeId as string,
        status: status as CallRecord['status'],
      };
    });
    records.sort((a, b) => b.timestamp - a.timestamp);
    onUpdate(records);
  });
}

export async function deleteCallRecord(callId: string): Promise<void> {
  await deleteDoc(doc(db, 'calls', callId));
}

export async function saveFriendCallMetadata(
  chatId: string,
  me: UserProfile,
  friend: ParticipantProfile
) {
  await updateDoc(doc(db, 'users', me.uid), {
    friendIds: arrayUnion(friend.uid),
  }).catch(() => {});
  return chatId;
}
