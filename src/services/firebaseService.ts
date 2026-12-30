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
  getDocFromServer,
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
import { cancelMessagePush, enqueueCallPush, enqueueMessagePush } from './pushRelay';
import {
  applyReceiptAndQueueCleanup,
  applyRevokeLocally,
  clearLocalChat,
  createUniqueMessageId,
  deleteLocalChat,
  derivePreviewText,
  getLocalChatRecord,
  getLocalMessageRecord,
  getLocalMessages,
  getPendingOutboxJobs,
  isDurableStorageAvailable,
  markAckSentLocally,
  markChatRelaySynced,
  markLocalDeletedForMe,
  markLocalMessagesReadAndQueueReceipts,
  markLocalRevokedByMeAndQueue,
  markOutgoingUploaded,
  openLocalDb,
  removeOutboxJob,
  rescheduleOutboxJob,
  saveIncomingMessageAndQueueAck,
  saveOutgoingMessageAndQueueUpload,
  subscribeLocalChats,
  subscribeLocalMessages,
  upsertRemoteChatMetadata,
  type OutboxJob,
} from './localDb';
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
  ReplyMeta,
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
  iceCandidatePoolSize: 4,
};

const CALL_AUDIO_CONSTRAINTS: MediaTrackConstraints = {
  echoCancellation: true,
  noiseSuppression: true,
  autoGainControl: true,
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
    lastMessageText: '',
    lastMessageSenderId: me.uid,
    lastMessageStatus: 'sent',
    lastMessageAt: serverTimestamp(),
    relaySeq: 0,
    createdAt: serverTimestamp(),
  });

  await sendTextMessage(groupRef.id, me, undefined, welcomeText, participants).catch(() => {});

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
// LOCAL-FIRST CHATS, TEMPORARY RELAY & DURABLE OUTBOX ENGINE (v1.1.5)
// ---------------------------------------------------------------------------

interface RelayRuntimeHooks {
  getActiveChatId: () => string;
  getReadReceipts: () => boolean;
  onIncomingMessage?: (info: {
    chatId: string;
    msgId: string;
    senderId: string;
    senderName: string;
    preview: string;
  }) => void;
}

let relayHooks: RelayRuntimeHooks = {
  getActiveChatId: () => '',
  getReadReceipts: () => true,
};

export function configureRelayHooks(hooks: RelayRuntimeHooks): void {
  relayHooks = hooks;
}

const OUTBOX_BACKOFF_MS = [1500, 3000, 6000, 12000, 25000, 60000];
let outboxTimer: number | null = null;
const outboxRunningFor = new Set<string>();
const outboxDirtyFor = new Set<string>();
const relayPullInFlight = new Set<string>();
const relayPullPending = new Set<string>();

function scheduleOutboxRetry(ownerUid: string, delayMs: number): void {
  if (outboxTimer !== null) window.clearTimeout(outboxTimer);
  outboxTimer = window.setTimeout(() => {
    outboxTimer = null;
    void flushLocalOutbox(ownerUid);
  }, Math.max(800, delayMs));
}

function isPermanentFirestoreError(err: unknown): boolean {
  const code = (err as { code?: string } | null)?.code || '';
  return code === 'permission-denied' || code === 'invalid-argument';
}

export async function flushLocalOutbox(ownerUid: string): Promise<void> {
  if (!ownerUid) return;
  if (outboxRunningFor.has(ownerUid)) {
    outboxDirtyFor.add(ownerUid);
    return;
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  if (!auth.currentUser || auth.currentUser.uid !== ownerUid) return;

  outboxRunningFor.add(ownerUid);
  let soonestDelay = Number.POSITIVE_INFINITY;

  try {
    await openLocalDb();
    const jobs = await getPendingOutboxJobs(ownerUid);
    for (const job of jobs) {
      if (job.nextTryAt > Date.now()) {
        soonestDelay = Math.min(soonestDelay, job.nextTryAt - Date.now());
        continue;
      }
      try {
        await processOutboxJob(ownerUid, job);
      } catch (err) {
        const nextAttempts = job.attempts + 1;
        // Drop permanent errors on non-upload cleanup/receipt jobs after retries so queue never wedges
        if (
          isPermanentFirestoreError(err) &&
          job.kind !== 'upload_msg' &&
          nextAttempts >= 3
        ) {
          await removeOutboxJob(ownerUid, job.jobId);
          continue;
        }
        if (
          (job.kind === 'delete_event_server' || job.kind === 'delete_msg_server') &&
          nextAttempts >= 10
        ) {
          await removeOutboxJob(ownerUid, job.jobId);
          continue;
        }
        const delay = OUTBOX_BACKOFF_MS[Math.min(job.attempts, OUTBOX_BACKOFF_MS.length - 1)];
        await rescheduleOutboxJob(ownerUid, job.jobId, nextAttempts, Date.now() + delay);
        soonestDelay = Math.min(soonestDelay, delay);
      }
    }
  } finally {
    outboxRunningFor.delete(ownerUid);
  }

  if (outboxDirtyFor.has(ownerUid)) {
    outboxDirtyFor.delete(ownerUid);
    void flushLocalOutbox(ownerUid);
    return;
  }
  if (Number.isFinite(soonestDelay)) {
    scheduleOutboxRetry(ownerUid, soonestDelay);
  }
}

async function processOutboxJob(ownerUid: string, job: OutboxJob): Promise<void> {
  if (job.kind === 'upload_msg' && job.msgId) {
    const localMsg = await getLocalMessageRecord(ownerUid, job.chatId, job.msgId);
    if (!localMsg || localMsg.revoked) {
      await removeOutboxJob(ownerUid, job.jobId);
      return;
    }
    if (
      localMsg.status === 'delivered' ||
      localMsg.status === 'read' ||
      localMsg.syncState === 'server_cleaned'
    ) {
      await markOutgoingUploaded(ownerUid, job.chatId, job.msgId);
      return;
    }

    const msgRef = doc(db, 'chats', job.chatId, 'messages', job.msgId);
    const chatRef = doc(db, 'chats', job.chatId);

    // Check server first so app-restart retries never double-increment unread count!
    try {
      const existing = await getDocFromServer(msgRef);
      if (existing.exists()) {
        await markOutgoingUploaded(ownerUid, job.chatId, job.msgId);
        enqueueMessagePush(job.chatId, job.msgId);
        return;
      }
    } catch {
      // Proceed to idempotent writeBatch if server check wasn't conclusive
    }

    const payload: Record<string, unknown> = {
      kind: 'msg',
      relayVersion: 2,
      msgId: localMsg.id,
      senderId: localMsg.senderId,
      senderName: localMsg.senderName || 'Textify User',
      status: 'sent',
      clientCreatedAt: localMsg.createdAt,
      createdAt: serverTimestamp(),
      pendingFor: localMsg.pendingFor,
      ackedBy: {},
      readBy: {},
    };
    if (localMsg.text !== undefined) payload.text = localMsg.text;
    if (localMsg.stickerId !== undefined) payload.stickerId = localMsg.stickerId;
    if (localMsg.attachment !== undefined) payload.attachment = localMsg.attachment;
    if (localMsg.replyTo !== undefined) payload.replyTo = localMsg.replyTo;

    const preview = derivePreviewText(localMsg);
    const batch = writeBatch(db);
    batch.set(msgRef, payload);
    const chatUpdates: Record<string, unknown> = {
      lastMessageText: preview,
      lastMessageSenderId: localMsg.senderId,
      lastMessageStatus: 'sent',
      lastMessageAt: serverTimestamp(),
      lastMessageId: localMsg.id,
      relaySeq: increment(1),
      [`typing.${localMsg.senderId}`]: 0,
    };
    localMsg.pendingFor.forEach((uid) => {
      if (uid && uid !== localMsg.senderId) {
        chatUpdates[`unread.${uid}`] = increment(1);
      }
    });
    batch.update(chatRef, chatUpdates);
    await batch.commit();

    await markOutgoingUploaded(ownerUid, job.chatId, job.msgId);
    enqueueMessagePush(job.chatId, job.msgId);
    return;
  }

  if (job.kind === 'send_receipt' && job.msgId && job.receiptState && job.originalSenderId) {
    // Hard guard: never emit a 'delivered' ack if IndexedDB isn't durably persisted!
    if (job.receiptState === 'delivered' && !isDurableStorageAvailable()) {
      return;
    }
    const eventDocId = `rcpt_${job.msgId}_${ownerUid}_${job.receiptState}`;
    const eventRef = doc(db, 'chats', job.chatId, 'messages', eventDocId);
    const chatRef = doc(db, 'chats', job.chatId);
    const batch = writeBatch(db);
    batch.set(eventRef, {
      kind: 'receipt',
      targetMsgId: job.msgId,
      fromUid: ownerUid,
      originalSenderId: job.originalSenderId,
      state: job.receiptState,
      acked: true,
      ...(job.receiptState === 'delivered' ? { storedAt: job.ts } : { readAt: job.ts }),
      ts: job.ts,
      createdAt: serverTimestamp(),
    });
    batch.update(chatRef, { relaySeq: increment(1) });
    await batch.commit();

    // Opportunistic update on message doc for legacy v1.1.4 senders (NEVER creates deleted doc!)
    const msgRef = doc(db, 'chats', job.chatId, 'messages', job.msgId);
    void updateDoc(
      msgRef,
      job.receiptState === 'delivered'
        ? { [`ackedBy.${ownerUid}`]: job.ts, status: 'delivered' }
        : { [`readBy.${ownerUid}`]: job.ts, [`ackedBy.${ownerUid}`]: job.ts, status: 'read' }
    ).catch(() => {});

    await markAckSentLocally(ownerUid, job.chatId, job.msgId, job.receiptState, job.ts);
    await removeOutboxJob(ownerUid, job.jobId);
    return;
  }

  if (job.kind === 'delete_msg_server' && job.msgId) {
    // Safety verification: delete from Firebase ONLY after ALL recipients confirmed local storage!
    const localMsg = await getLocalMessageRecord(ownerUid, job.chatId, job.msgId);
    if (!localMsg || localMsg.senderId !== ownerUid || localMsg.relayVersion < 2) {
      await removeOutboxJob(ownerUid, job.jobId);
      return;
    }
    const allAcked =
      localMsg.pendingFor.length > 0 &&
      localMsg.pendingFor.every((u) => Boolean(localMsg.deliveredBy[u]));
    if (!allAcked) {
      await removeOutboxJob(ownerUid, job.jobId);
      return;
    }
    await deleteDoc(doc(db, 'chats', job.chatId, 'messages', job.msgId)).catch(() => {});
    cancelMessagePush(job.msgId);
    await removeOutboxJob(ownerUid, job.jobId);
    return;
  }

  if (job.kind === 'send_revoke' && job.msgId) {
    const revDocId = `rev_${job.msgId}`;
    const revRef = doc(db, 'chats', job.chatId, 'messages', revDocId);
    const chatRef = doc(db, 'chats', job.chatId);
    const pendingFor = job.pendingFor ?? [];
    const batch = writeBatch(db);
    if (pendingFor.length > 0) {
      batch.set(revRef, {
        kind: 'revoke',
        targetMsgId: job.msgId,
        senderId: ownerUid,
        pendingFor,
        ackedBy: {},
        ts: job.ts,
        createdAt: serverTimestamp(),
      });
      batch.update(chatRef, { relaySeq: increment(1) });
    }
    batch.delete(doc(db, 'chats', job.chatId, 'messages', job.msgId));
    await batch.commit();
    cancelMessagePush(job.msgId);
    await removeOutboxJob(ownerUid, job.jobId);
    return;
  }

  if (job.kind === 'delete_event_server' && job.eventDocId) {
    await deleteDoc(doc(db, 'chats', job.chatId, 'messages', job.eventDocId)).catch(() => {});
    await removeOutboxJob(ownerUid, job.jobId);
  }
}

async function ingestRelayDocs(
  chatId: string,
  myUid: string,
  docs: Array<{ id: string; data: () => Record<string, unknown> }>,
  participants: string[]
): Promise<void> {
  let queuedOutboxWork = false;
  const activeChatId = relayHooks.getActiveChatId();
  const sendReadReceipts = relayHooks.getReadReceipts();

  for (const d of docs) {
    const data = d.data();
    const kind = String(data.kind || 'msg');

    if (kind === 'receipt') {
      const targetMsgId = String(data.targetMsgId || '');
      const fromUid = String(data.fromUid || '');
      const originalSenderId = String(data.originalSenderId || '');
      const state = data.state === 'read' ? 'read' : data.state === 'delivered' ? 'delivered' : null;
      if (!targetMsgId || !fromUid || !state) continue;
      if (originalSenderId !== myUid || fromUid === myUid) continue;
      if (participants.length > 0 && !participants.includes(fromUid)) continue;

      const storedAt = Number(data.storedAt || 0);
      const readAt = Number(data.readAt || 0);
      // Reject unconfirmed/invalid delivery acknowledgements!
      if (state === 'delivered' && (data.acked !== true || storedAt <= 0)) continue;
      if (state === 'read' && (readAt || Number(data.ts || 0)) <= 0) continue;

      const ts = state === 'read' ? (readAt || Number(data.ts || Date.now())) : storedAt;
      await applyReceiptAndQueueCleanup({
        ownerUid: myUid,
        chatId,
        eventDocId: d.id,
        targetMsgId,
        fromUid,
        state,
        ts,
      });
      cancelMessagePush(targetMsgId);
      queuedOutboxWork = true;
      continue;
    }

    if (kind === 'revoke') {
      const targetMsgId = String(data.targetMsgId || '');
      const revokerUid = String(data.senderId || '');
      if (!targetMsgId || !revokerUid || revokerUid === myUid) continue;
      if (participants.length > 0 && !participants.includes(revokerUid)) continue;

      await applyRevokeLocally({
        ownerUid: myUid,
        chatId,
        targetMsgId,
        revokerUid,
      });

      const pending = Array.isArray(data.pendingFor) ? (data.pendingFor as string[]) : [];
      const ackedMap = (data.ackedBy as Record<string, number>) ?? {};
      const nextAcked = { ...ackedMap, [myUid]: Date.now() };
      const allApplied = pending.length === 0 || pending.every((u) => Boolean(nextAcked[u]));
      const revRef = doc(db, 'chats', chatId, 'messages', d.id);
      if (allApplied) {
        void deleteDoc(revRef).catch(() => {});
      } else {
        void updateDoc(revRef, { [`ackedBy.${myUid}`]: nextAcked[myUid] }).catch(() => {});
      }
      continue;
    }

    // Standard message payload (`kind === 'msg'` or legacy doc without `kind`)
    const senderId = String(data.senderId || '');
    if (!senderId) continue;
    const msgId = String(data.msgId || d.id);
    const createdAt = Number(data.clientCreatedAt) || toMillis(data.createdAt);
    const relayVersion = Number(data.relayVersion || 1);
    const pendingFor = Array.isArray(data.pendingFor)
      ? (data.pendingFor as string[]).filter((u) => u && u !== senderId)
      : participants.filter((u) => u && u !== senderId);
    const deliveredBy = (data.ackedBy as Record<string, number>) ?? {};
    const readBy = (data.readBy as Record<string, number>) ?? {};
    const remoteDeletedForMe = Array.isArray(data.deletedFor) && data.deletedFor.includes(myUid);

    const res = await saveIncomingMessageAndQueueAck({
      ownerUid: myUid,
      chatId,
      msgId,
      senderId,
      senderName: data.senderName as string | undefined,
      text: data.text as string | undefined,
      stickerId: data.stickerId as string | undefined,
      attachment: data.attachment as MessageAttachment | undefined,
      replyTo: data.replyTo as ReplyMeta | undefined,
      createdAt,
      serverStatus: (data.status as MessageStatus) || 'sent',
      pendingFor,
      deliveredBy,
      readBy,
      relayVersion,
      isChatOpenNow: activeChatId === chatId,
      sendReadReceipts,
      remoteDeletedForMe,
    });

    if (res.durable) {
      queuedOutboxWork = true;
    }
    if (res.shouldNotify) {
      relayHooks.onIncomingMessage?.({
        chatId,
        msgId,
        senderId,
        senderName: String(data.senderName || ''),
        preview: derivePreviewText({
          text: data.text as string | undefined,
          stickerId: data.stickerId as string | undefined,
          attachment: data.attachment as MessageAttachment | undefined,
        }),
      });
    }
  }

  if (queuedOutboxWork) {
    void flushLocalOutbox(myUid);
  }
}

export async function syncChatFromRelay(
  chatId: string,
  myUid: string,
  relaySeq = 0,
  participants: string[] = []
): Promise<void> {
  if (!chatId || !myUid) return;
  const key = `${myUid}::${chatId}`;
  if (relayPullInFlight.has(key)) {
    relayPullPending.add(key);
    return;
  }
  relayPullInFlight.add(key);
  try {
    const snap = await getDocs(
      query(collection(db, 'chats', chatId, 'messages'), orderBy('createdAt', 'asc'), limit(500))
    );
    const localChat = await getLocalChatRecord(myUid, chatId);
    const effParticipants = participants.length > 0 ? participants : (localChat?.participants ?? []);
    if (!snap.empty) {
      await ingestRelayDocs(chatId, myUid, snap.docs, effParticipants);
    }
    await markChatRelaySynced(myUid, chatId, relaySeq);
  } catch {
    // Non-fatal offline; local IndexedDB stays intact & retry runs on reconnect
  } finally {
    relayPullInFlight.delete(key);
    if (relayPullPending.has(key)) {
      relayPullPending.delete(key);
      void syncChatFromRelay(chatId, myUid, relaySeq, participants);
    }
  }
}

export function subscribeChats(
  myUid: string,
  onUpdate: (chats: ChatThread[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  let cancelled = false;
  let retryTimer: number | null = null;
  let innerUnsub: Unsubscribe | null = null;

  // 1) Immediately stream chats from permanent Local IndexedDB (zero blank screen offline!)
  const unsubLocal = subscribeLocalChats(myUid, onUpdate);

  // 2) Merge remote chat metadata & pull relay updates (NEVER delete local chats if missing!)
  const attach = () => {
    if (cancelled) return;
    const q = query(collection(db, 'chats'), where('participants', 'array-contains', myUid));
    innerUnsub = onSnapshot(
      q,
      { includeMetadataChanges: true },
      (snap) => {
        snap.docs.forEach((d) => {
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
          const clearedAtMs = data.clearedAt && clearedMap[myUid] ? toMillis(clearedMap[myUid]) : 0;
          const remoteRelaySeq = Number(data.relaySeq ?? 0);

          void upsertRemoteChatMetadata(myUid, {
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
            remoteUnreadCount: Number(unreadMap[myUid] ?? 0),
            remoteLastMessageText: (data.lastMessageText as string) || '',
            remoteLastMessageTime: data.lastMessageText ? formatClockFromMs(lastMs) : '',
            remoteLastMessageSenderId: (data.lastMessageSenderId as string) || '',
            remoteLastMessageStatus: (data.lastMessageStatus as MessageStatus) || 'sent',
            remoteLastMessageAt: lastMs,
            remoteLastMessageId: (data.lastMessageId as string) || '',
            remoteClearedAtMs: clearedAtMs,
            peerTypingAt,
            remoteRelaySeq,
          }).then(({ needRelaySync }) => {
            if (needRelaySync && !cancelled) {
              void syncChatFromRelay(d.id, myUid, remoteRelaySeq, participants);
            }
          });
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
    unsubLocal();
  };
}

export function subscribeMessages(
  chatId: string,
  onUpdate: (messages: ChatMessage[]) => void,
  myUid?: string,
  _clearedAtMs = 0
): Unsubscribe {
  if (!myUid) return () => {};
  // 1) Primary source of truth: permanent Local IndexedDB!
  const unsubLocal = subscribeLocalMessages(myUid, chatId, onUpdate);

  // 2) Background live relay listener ingests incoming msgs, receipts & revokes into IndexedDB.
  //    NEVER treats Firebase doc removals as local chat history deletion!
  const q = query(
    collection(db, 'chats', chatId, 'messages'),
    orderBy('createdAt', 'asc'),
    limit(500)
  );
  const unsubRemote = onSnapshot(q, async (snap) => {
    const activeDocs = snap.docChanges()
      .filter((c) => c.type !== 'removed')
      .map((c) => c.doc);
    if (activeDocs.length === 0) return;
    const localChat = await getLocalChatRecord(myUid, chatId);
    await ingestRelayDocs(chatId, myUid, activeDocs, localChat?.participants ?? []);
  });

  // Also kick a one-shot relay catch-up so nothing already sitting on server is missed
  void syncChatFromRelay(chatId, myUid);

  return () => {
    unsubRemote();
    unsubLocal();
  };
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

async function resolveRecipients(
  chatId: string,
  senderUid: string,
  peerUid: string | undefined,
  groupParticipants?: string[]
): Promise<string[]> {
  if (groupParticipants && groupParticipants.length > 0) {
    return Array.from(new Set(groupParticipants.filter((u) => u && u !== senderUid)));
  }
  if (peerUid && peerUid !== senderUid) {
    return [peerUid];
  }
  const localChat = await getLocalChatRecord(senderUid, chatId);
  return (localChat?.participants ?? []).filter((u) => u && u !== senderUid);
}

export async function sendTextMessage(
  chatId: string,
  sender: UserProfile,
  peerUid: string | undefined,
  text: string,
  groupParticipants?: string[],
  replyTo?: ReplyMeta
): Promise<void> {
  if (!groupParticipants && peerUid) {
    await ensurePeerNotDeleted(peerUid, 'message');
  }
  const msgId = createUniqueMessageId();
  const createdAt = Date.now();
  const pendingFor = await resolveRecipients(chatId, sender.uid, peerUid, groupParticipants);

  // Step 1: Permanently save outgoing message + upload retry job in Local IndexedDB FIRST!
  await saveOutgoingMessageAndQueueUpload({
    ownerUid: sender.uid,
    chatId,
    msgId,
    senderName: sender.name,
    text,
    replyTo,
    createdAt,
    pendingFor,
    peerUid,
    participants: groupParticipants,
    isGroup: Boolean(groupParticipants && groupParticipants.length > 0),
  });

  // Step 2: Upload asynchronously via durable outbox (works offline & retries automatically!)
  void flushLocalOutbox(sender.uid);
}

export async function sendStickerMessage(
  chatId: string,
  sender: UserProfile,
  peerUid: string | undefined,
  stickerId: string,
  _stickerLabel: string,
  groupParticipants?: string[],
  replyTo?: ReplyMeta
): Promise<void> {
  if (!groupParticipants && peerUid) {
    await ensurePeerNotDeleted(peerUid, 'sticker');
  }
  const msgId = createUniqueMessageId();
  const createdAt = Date.now();
  const pendingFor = await resolveRecipients(chatId, sender.uid, peerUid, groupParticipants);

  await saveOutgoingMessageAndQueueUpload({
    ownerUid: sender.uid,
    chatId,
    msgId,
    senderName: sender.name,
    stickerId,
    replyTo,
    createdAt,
    pendingFor,
    peerUid,
    participants: groupParticipants,
    isGroup: Boolean(groupParticipants && groupParticipants.length > 0),
  });

  void flushLocalOutbox(sender.uid);
}

export function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read file'));
    reader.readAsDataURL(file);
  });
}

const TEXT_EXTENSIONS = new Set([
  'txt', 'md', 'csv', 'json', 'log', 'xml', 'yaml', 'yml', 'ini', 'cfg', 'env',
  'html', 'css', 'js', 'ts', 'tsx', 'jsx', 'py', 'java', 'c', 'cpp', 'sh',
]);

export async function sendFileMessage(
  chatId: string,
  sender: UserProfile,
  peerUid: string | undefined,
  file: File,
  duration?: string,
  groupParticipants?: string[],
  replyTo?: ReplyMeta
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
        : file.type.startsWith('image/') || ['jpg', 'jpeg', 'png', 'gif', 'webp'].includes(ext)
          ? 'image'
          : file.type.startsWith('video/') || ['mp4', 'webm', 'mov', 'mkv', '3gp', 'm4v'].includes(ext)
            ? 'video'
            : file.type.startsWith('audio/') || ['mp3', 'm4a', 'wav', 'ogg'].includes(ext)
              ? 'audio'
              : file.type.startsWith('text/') || TEXT_EXTENSIONS.has(ext)
                ? 'txt'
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
    mimeType: file.type || (kind === 'txt' ? 'text/plain' : 'application/octet-stream'),
    url,
    ...(duration ? { duration } : {}),
  };

  const msgId = createUniqueMessageId();
  const createdAt = Date.now();
  const pendingFor = await resolveRecipients(chatId, sender.uid, peerUid, groupParticipants);

  await saveOutgoingMessageAndQueueUpload({
    ownerUid: sender.uid,
    chatId,
    msgId,
    senderName: sender.name,
    attachment,
    replyTo,
    createdAt,
    pendingFor,
    peerUid,
    participants: groupParticipants,
    isGroup: Boolean(groupParticipants && groupParticipants.length > 0),
  });

  void flushLocalOutbox(sender.uid);
  return { usedStorage };
}

/**
 * Legacy no-op: delivery acknowledgements are emitted EXCLUSIVELY inside
 * `saveIncomingMessageAndQueueAck` AFTER IndexedDB `tx.oncomplete` succeeds!
 */
export async function markChatDelivered(_chatId: string, _myUid: string): Promise<void> {
  // Intentionally empty — push notifications or chat previews never trigger delivered acks.
}

export async function markChatRead(
  chatId: string,
  myUid: string,
  sendReadReceipts = true
): Promise<void> {
  const changed = await markLocalMessagesReadAndQueueReceipts(myUid, chatId, sendReadReceipts);
  if (!changed) return;
  await updateDoc(doc(db, 'chats', chatId), {
    [`unread.${myUid}`]: 0,
  }).catch(() => {});
  if (sendReadReceipts) {
    void flushLocalOutbox(myUid);
  }
}

export async function deleteMessageForMe(
  chatId: string,
  msgId: string,
  myUid: string
): Promise<void> {
  await markLocalDeletedForMe(myUid, chatId, [msgId]);
}

export async function deleteMessagesForMe(
  chatId: string,
  msgIds: string[],
  myUid: string
): Promise<void> {
  await markLocalDeletedForMe(myUid, chatId, msgIds);
}

/**
 * Intentional "Delete for everyone": tombstones locally, removes undelivered doc if
 * still in Firebase, AND sends a separate durable `kind: 'revoke'` event so peers
 * remove the message from their local DB even after automatic server cleanup!
 */
export async function deleteRemoteMessage(
  chatId: string,
  msgId: string,
  myUid?: string
): Promise<void> {
  if (!myUid) return;
  const localMsg = await getLocalMessageRecord(myUid, chatId, msgId);
  if (!localMsg || localMsg.senderId !== myUid) {
    throw new Error('You can only delete your own messages for everyone.');
  }
  const localChat = await getLocalChatRecord(myUid, chatId);
  await markLocalRevokedByMeAndQueue(myUid, chatId, [msgId], localChat?.participants ?? []);
  void flushLocalOutbox(myUid);
}

export async function deleteRemoteMessages(
  chatId: string,
  msgIds: string[],
  myUid: string
): Promise<number> {
  if (!msgIds.length) return 0;
  const localChat = await getLocalChatRecord(myUid, chatId);
  const count = await markLocalRevokedByMeAndQueue(
    myUid,
    chatId,
    msgIds,
    localChat?.participants ?? []
  );
  if (count === 0) {
    throw new Error('You can only delete your own messages for everyone.');
  }
  void flushLocalOutbox(myUid);
  return count;
}

/**
 * Per-user clear chat: clears local IndexedDB messages up to now and records
 * `clearedAt.{myUid}` so clearing NEVER removes messages for the friend.
 */
export async function clearRemoteChat(chatId: string, myUid: string): Promise<void> {
  if (!myUid) {
    throw new Error('Sign in required to clear chat.');
  }
  const now = Date.now();
  await clearLocalChat(myUid, chatId, now);
  await updateDoc(doc(db, 'chats', chatId), {
    [`clearedAt.${myUid}`]: serverTimestamp(),
    [`unread.${myUid}`]: 0,
  }).catch(() => {});
}

export async function removeFriendAndChat(
  myUid: string,
  chatId: string,
  peerUid?: string
): Promise<void> {
  const now = Date.now();
  await deleteLocalChat(myUid, chatId, now);
  if (peerUid) {
    await deleteDoc(doc(db, 'users', myUid, 'friends', peerUid)).catch(() => {});
    // Keep the peer's chat doc & undelivered messages intact! Only mark my cleared watermark.
    await updateDoc(doc(db, 'chats', chatId), {
      [`clearedAt.${myUid}`]: serverTimestamp(),
      [`unread.${myUid}`]: 0,
    }).catch(() => {});
    return;
  }
  // Empty group cleanup only when no participants remain
  const msgsSnap = await getDocs(collection(db, 'chats', chatId, 'messages')).catch(() => null);
  if (msgsSnap) {
    for (let i = 0; i < msgsSnap.docs.length; i += 400) {
      const batch = writeBatch(db);
      msgsSnap.docs.slice(i, i + 400).forEach((d) => batch.delete(d.ref));
      await batch.commit().catch(() => {});
    }
  }
  await deleteDoc(doc(db, 'chats', chatId)).catch(() => {});
}

export { getLocalMessages };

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
  isCancelled?: () => boolean;
  onRemoteStream: (stream: MediaStream) => void;
  onConnected: () => void;
  onRemoteEnded: () => void;
  onRemoteScreenFrame?: (dataUrl: string | null) => void;
  onLocalScreenFrame?: (dataUrl: string | null) => void;
  onLocalScreenStopped?: () => void;
  onPeerScreenSharing?: (sharing: boolean) => void;
}): Promise<LiveCallController> {
  const localStream = await navigator.mediaDevices.getUserMedia({
    audio: CALL_AUDIO_CONSTRAINTS,
    video: params.type === 'video',
  });
  if (params.isCancelled?.()) {
    localStream.getTracks().forEach((t) => t.stop());
    throw new Error('Call cancelled');
  }
  localStream.getAudioTracks().forEach((t) => {
    t.enabled = true;
  });
  const remoteStream = new MediaStream();
  const pc = new RTCPeerConnection(ICE_SERVERS);
  const pendingIce: RTCIceCandidateInit[] = [];
  let offerSeq = 1;
  let answerSeqHandled = 0;
  let ended = false;
  let disposed = false;
  let restartAttempted = false;
  let disconnectTimer: number | null = null;
  let failTimer: number | null = null;
  let unsubCall: Unsubscribe | null = null;
  let unsubAnswerIce: Unsubscribe | null = null;

  const clearRecoveryTimers = () => {
    if (disconnectTimer !== null) {
      window.clearTimeout(disconnectTimer);
      disconnectTimer = null;
    }
    if (failTimer !== null) {
      window.clearTimeout(failTimer);
      failTimer = null;
    }
  };

  const triggerRemoteEnded = () => {
    if (disposed || ended) return;
    ended = true;
    clearRecoveryTimers();
    params.onRemoteEnded();
  };

  // Create bidirectional P2P DataChannel BEFORE createOffer so both caller and callee
  // can share their native Android screen over WebRTC with zero database load!
  const screenDc = pc.createDataChannel('screen', { ordered: true });

  localStream.getTracks().forEach((track) => pc.addTrack(track, localStream));
  pc.ontrack = (event) => {
    const incomingTrack = event.track;
    incomingTrack.enabled = true;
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
      void addDoc(offerCandidatesCol, event.candidate.toJSON()).catch(() => {});
    }
  };

  const attemptIceRestart = () => {
    if (disposed || ended || restartAttempted) return;
    if (pc.signalingState !== 'stable') return;
    restartAttempted = true;
    void (async () => {
      try {
        const restartOffer = await pc.createOffer({ iceRestart: true });
        if (disposed || ended) return;
        await pc.setLocalDescription(restartOffer);
        offerSeq += 1;
        await updateDoc(callDocRef, {
          offer: { type: restartOffer.type, sdp: restartOffer.sdp },
          offerSeq,
        }).catch(() => {});
      } catch {
        // Grace timer below will cleanly end the call if media never recovers
      }
    })();
    if (failTimer === null) {
      failTimer = window.setTimeout(() => {
        failTimer = null;
        if (
          !disposed &&
          !ended &&
          pc.iceConnectionState !== 'connected' &&
          pc.iceConnectionState !== 'completed'
        ) {
          void updateCallStatus(callId, 'ended', 0);
          triggerRemoteEnded();
        }
      }, 8000);
    }
  };

  const handlePeerLinkState = (state: string) => {
    if (disposed || ended) return;
    if (state === 'connected' || state === 'completed') {
      clearRecoveryTimers();
      restartAttempted = false;
      params.onConnected();
      return;
    }
    if (state === 'closed') {
      triggerRemoteEnded();
      return;
    }
    if (state === 'failed') {
      if (disconnectTimer !== null) {
        window.clearTimeout(disconnectTimer);
        disconnectTimer = null;
      }
      if (!restartAttempted) {
        attemptIceRestart();
      } else if (failTimer === null) {
        failTimer = window.setTimeout(() => {
          failTimer = null;
          if (
            !disposed &&
            !ended &&
            pc.iceConnectionState !== 'connected' &&
            pc.iceConnectionState !== 'completed'
          ) {
            void updateCallStatus(callId, 'ended', 0);
            triggerRemoteEnded();
          }
        }, 4000);
      }
      return;
    }
    if (state === 'disconnected' && disconnectTimer === null) {
      disconnectTimer = window.setTimeout(() => {
        disconnectTimer = null;
        if (disposed || ended) return;
        const st = pc.iceConnectionState;
        if (st === 'disconnected' || st === 'failed') {
          if (!restartAttempted) {
            attemptIceRestart();
          } else {
            void updateCallStatus(callId, 'ended', 0);
            triggerRemoteEnded();
          }
        }
      }, 10_000);
    }
  };

  pc.oniceconnectionstatechange = () => handlePeerLinkState(pc.iceConnectionState);
  pc.onconnectionstatechange = () => handlePeerLinkState(pc.connectionState);

  const cleanup = () => {
    if (disposed) return;
    disposed = true;
    clearRecoveryTimers();
    screen.cleanupScreen();
    unsubCall?.();
    unsubAnswerIce?.();
    localStream.getTracks().forEach((t) => t.stop());
    try {
      pc.close();
    } catch {
      // Ignore
    }
  };

  const offer = await pc.createOffer();
  if (params.isCancelled?.()) {
    cleanup();
    throw new Error('Call cancelled');
  }
  await pc.setLocalDescription(offer);
  if (params.isCancelled?.()) {
    cleanup();
    throw new Error('Call cancelled');
  }

  // Clean up any stale unanswered ringing call docs from this caller to the same callee
  void getDocs(query(collection(db, 'calls'), where('participants', 'array-contains', params.me.uid)))
    .then((oldSnap) => {
      oldSnap.docs.forEach((d) => {
        const od = d.data();
        if (
          d.id !== callId &&
          od.callerId === params.me.uid &&
          od.calleeId === params.callee.uid &&
          od.status === 'ringing'
        ) {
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

  if (params.isCancelled?.()) {
    cleanup();
    await updateCallStatus(callId, 'missed', 0);
    throw new Error('Call cancelled');
  }

  enqueueCallPush(callId);

  const flushIce = async () => {
    while (pendingIce.length > 0 && pc.remoteDescription && !disposed) {
      const next = pendingIce.shift();
      if (next) await pc.addIceCandidate(new RTCIceCandidate(next)).catch(() => {});
    }
  };

  unsubCall = onSnapshot(callDocRef, async (snap) => {
    if (disposed) return;
    if (!snap.exists()) {
      triggerRemoteEnded();
      return;
    }
    const data = snap.data();
    if (!data) return;
    screen.syncRemoteSharer(data.screenSharerUid);
    if (data.status === 'ended' || data.status === 'declined' || data.status === 'missed') {
      triggerRemoteEnded();
      return;
    }
    const remoteAnswerSeq = Number(data.answerSeq ?? 1);
    if (
      data.answer &&
      (!pc.currentRemoteDescription ||
        (remoteAnswerSeq > answerSeqHandled && pc.signalingState === 'have-local-offer'))
    ) {
      answerSeqHandled = remoteAnswerSeq;
      await pc.setRemoteDescription(new RTCSessionDescription(data.answer)).catch(() => {});
      await flushIce();
      if (!disposed && !ended) params.onConnected();
    } else if (data.offer && Number(data.offerSeq ?? 0) > offerSeq) {
      offerSeq = Number(data.offerSeq);
      await pc.setRemoteDescription(new RTCSessionDescription(data.offer)).catch(() => {});
      await flushIce();
      const ans = await pc.createAnswer();
      await pc.setLocalDescription(ans);
      answerSeqHandled = offerSeq;
      await updateDoc(callDocRef, {
        answer: { type: ans.type, sdp: ans.sdp },
        answerSeq: offerSeq,
      }).catch(() => {});
    }
  });

  unsubAnswerIce = onSnapshot(answerCandidatesCol, (snap) => {
    if (disposed) return;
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
  isCancelled?: () => boolean;
  onRemoteStream: (stream: MediaStream) => void;
  onConnected: () => void;
  onRemoteEnded: () => void;
  onRemoteScreenFrame?: (dataUrl: string | null) => void;
  onLocalScreenFrame?: (dataUrl: string | null) => void;
  onLocalScreenStopped?: () => void;
  onPeerScreenSharing?: (sharing: boolean) => void;
}): Promise<LiveCallController> {
  const localStream = await navigator.mediaDevices.getUserMedia({
    audio: CALL_AUDIO_CONSTRAINTS,
    video: params.incoming.type === 'video',
  });
  if (params.isCancelled?.()) {
    localStream.getTracks().forEach((t) => t.stop());
    throw new Error('Call cancelled');
  }
  localStream.getAudioTracks().forEach((t) => {
    t.enabled = true;
  });
  const remoteStream = new MediaStream();
  const pc = new RTCPeerConnection(ICE_SERVERS);
  const pendingIce: RTCIceCandidateInit[] = [];
  let offerSeqHandled = 1;
  let answerSeq = 1;
  let ended = false;
  let disposed = false;
  let disconnectTimer: number | null = null;
  let failTimer: number | null = null;
  let unsubCall: Unsubscribe | null = null;
  let unsubOfferIce: Unsubscribe | null = null;

  const clearRecoveryTimers = () => {
    if (disconnectTimer !== null) {
      window.clearTimeout(disconnectTimer);
      disconnectTimer = null;
    }
    if (failTimer !== null) {
      window.clearTimeout(failTimer);
      failTimer = null;
    }
  };

  const triggerRemoteEnded = () => {
    if (disposed || ended) return;
    ended = true;
    clearRecoveryTimers();
    params.onRemoteEnded();
  };

  localStream.getTracks().forEach((track) => pc.addTrack(track, localStream));
  pc.ontrack = (event) => {
    const incomingTrack = event.track;
    incomingTrack.enabled = true;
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
      void addDoc(answerCandidatesCol, event.candidate.toJSON()).catch(() => {});
    }
  };

  const handlePeerLinkState = (state: string) => {
    if (disposed || ended) return;
    if (state === 'connected' || state === 'completed') {
      clearRecoveryTimers();
      params.onConnected();
      return;
    }
    if (state === 'closed') {
      triggerRemoteEnded();
      return;
    }
    if (state === 'failed') {
      if (disconnectTimer !== null) {
        window.clearTimeout(disconnectTimer);
        disconnectTimer = null;
      }
      if (failTimer === null) {
        // Give caller's ICE restart offer a brief window before closing
        failTimer = window.setTimeout(() => {
          failTimer = null;
          if (
            !disposed &&
            !ended &&
            pc.iceConnectionState !== 'connected' &&
            pc.iceConnectionState !== 'completed'
          ) {
            void updateCallStatus(params.incoming.callId, 'ended', 0);
            triggerRemoteEnded();
          }
        }, 9000);
      }
      return;
    }
    if (state === 'disconnected' && disconnectTimer === null) {
      disconnectTimer = window.setTimeout(() => {
        disconnectTimer = null;
        if (disposed || ended) return;
        const st = pc.iceConnectionState;
        if (st === 'disconnected' || st === 'failed') {
          void updateCallStatus(params.incoming.callId, 'ended', 0);
          triggerRemoteEnded();
        }
      }, 12_000);
    }
  };

  pc.oniceconnectionstatechange = () => handlePeerLinkState(pc.iceConnectionState);
  pc.onconnectionstatechange = () => handlePeerLinkState(pc.connectionState);

  const cleanup = () => {
    if (disposed) return;
    disposed = true;
    clearRecoveryTimers();
    screen.cleanupScreen();
    unsubCall?.();
    unsubOfferIce?.();
    localStream.getTracks().forEach((t) => t.stop());
    try {
      pc.close();
    } catch {
      // Ignore
    }
  };

  const flushIce = async () => {
    while (pendingIce.length > 0 && pc.remoteDescription && !disposed) {
      const next = pendingIce.shift();
      if (next) await pc.addIceCandidate(new RTCIceCandidate(next)).catch(() => {});
    }
  };

  // Always verify the call doc is still ringing on Firestore so answering right as the caller
  // hangs up never resurrects a cancelled call on the callee side.
  const snap = await getDoc(callDocRef);
  if (params.isCancelled?.()) {
    cleanup();
    throw new Error('Call cancelled');
  }
  if (!snap.exists()) {
    cleanup();
    throw new Error('This call has already ended.');
  }
  const rawData = snap.data();
  if (rawData.status !== 'ringing') {
    cleanup();
    throw new Error('This call is no longer ringing.');
  }
  const callDataOffer = (rawData.offer as RTCSessionDescriptionInit | undefined) || params.incoming.offer;
  if (!callDataOffer) {
    cleanup();
    throw new Error('Call connection data unavailable.');
  }
  offerSeqHandled = Number(rawData.offerSeq ?? 1);

  await pc.setRemoteDescription(new RTCSessionDescription(callDataOffer));
  if (params.isCancelled?.()) {
    cleanup();
    throw new Error('Call cancelled');
  }
  await flushIce();
  const answer = await pc.createAnswer();
  await pc.setLocalDescription(answer);
  if (params.isCancelled?.()) {
    cleanup();
    throw new Error('Call cancelled');
  }

  await updateDoc(callDocRef, {
    answer: { type: answer.type, sdp: answer.sdp },
    answerSeq: offerSeqHandled,
    status: 'connected',
  });
  answerSeq = offerSeqHandled;
  if (params.isCancelled?.()) {
    cleanup();
    await updateCallStatus(params.incoming.callId, 'ended', 0);
    throw new Error('Call cancelled');
  }
  params.onConnected();

  unsubCall = onSnapshot(callDocRef, async (docSnap) => {
    if (disposed) return;
    if (!docSnap.exists()) {
      triggerRemoteEnded();
      return;
    }
    const data = docSnap.data();
    if (!data) return;
    screen.syncRemoteSharer(data.screenSharerUid);
    if (data.status === 'ended' || data.status === 'declined' || data.status === 'missed') {
      triggerRemoteEnded();
      return;
    }
    const remoteOfferSeq = Number(data.offerSeq ?? 1);
    if (data.offer && remoteOfferSeq > offerSeqHandled) {
      offerSeqHandled = remoteOfferSeq;
      await pc.setRemoteDescription(new RTCSessionDescription(data.offer)).catch(() => {});
      await flushIce();
      const ans = await pc.createAnswer();
      await pc.setLocalDescription(ans);
      answerSeq = remoteOfferSeq;
      await updateDoc(callDocRef, {
        answer: { type: ans.type, sdp: ans.sdp },
        answerSeq: remoteOfferSeq,
      }).catch(() => {});
    } else if (
      data.answer &&
      Number(data.answerSeq ?? 0) > answerSeq &&
      pc.signalingState === 'have-local-offer'
    ) {
      answerSeq = Number(data.answerSeq);
      await pc.setRemoteDescription(new RTCSessionDescription(data.answer)).catch(() => {});
      await flushIce();
    }
  });

  unsubOfferIce = onSnapshot(offerCandidatesCol, (iceSnap) => {
    if (disposed) return;
    iceSnap.docChanges().forEach((change) => {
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
  if (!callId || callId.startsWith('starting-')) return;
  const delays = [0, 600, 1500];
  for (let i = 0; i < delays.length; i += 1) {
    if (delays[i] > 0) {
      await new Promise((r) => window.setTimeout(r, delays[i]));
    }
    try {
      await updateDoc(doc(db, 'calls', callId), {
        status,
        durationSec,
        endedAt: serverTimestamp(),
      });
      return;
    } catch {
      // Retry transient network hiccups so peer never stays stranded on an ended call
    }
  }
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
