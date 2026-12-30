import type {
  ChatMessage,
  ChatThread,
  MessageAttachment,
  MessageStatus,
  ParticipantProfile,
  ReplyMeta,
} from '../types';

/**
 * Local-first permanent IndexedDB store for Textify v1.1.5.
 *
 * Design guarantees:
 *  - IndexedDB is the SOLE source of truth for the chat UI (`chats` & `messages`).
 *  - Cloud Firestore is strictly a temporary relay; deleting a document on Firebase
 *    NEVER deletes local records here.
 *  - Outgoing messages are committed to `messages` + `outbox` BEFORE uploading.
 *  - Incoming messages are committed to `messages` + `outbox` (tx.oncomplete) BEFORE
 *    any delivery acknowledgement is sent to Firebase.
 *  - If IndexedDB fails to commit (`durable === false`), callers MUST NOT ack or delete
 *    the remote message.
 *  - All keys are scoped by `ownerUid` so multiple accounts on one device stay isolated.
 */

const DB_NAME = 'textify_local_db';
const DB_VERSION = 1;
const STORE_CHATS = 'chats';
const STORE_MESSAGES = 'messages';
const STORE_OUTBOX = 'outbox';
const STORE_META = 'meta';

export const STATUS_RANK: Record<MessageStatus, number> = {
  sending: 0,
  sent: 1,
  delivered: 2,
  read: 3,
};

export type MessageSyncState = 'pending_upload' | 'uploaded' | 'server_cleaned';

export interface LocalChatRecord {
  key: string; // `${ownerUid}::${chatId}`
  ownerUid: string;
  id: string; // chatId
  peerUid?: string;
  participants: string[];
  name: string;
  handle: string;
  avatar?: string;
  isGroup: boolean;
  memberCount?: number;
  groupDescription?: string;
  admins?: string[];
  memberProfiles?: ParticipantProfile[];
  createdBy?: string;
  online: boolean;
  lastSeen: string;
  unreadCount: number;
  muted?: boolean;
  lastMessageText?: string;
  lastMessageTime?: string;
  lastMessageSenderId?: string;
  lastMessageStatus?: MessageStatus;
  lastMessageAt?: number;
  lastMessageId?: string;
  lastMessagePending?: boolean;
  clearedAtMs: number;
  hiddenAtMs: number;
  hidden: boolean;
  peerTypingAt?: number;
  lastPulledRelaySeq: number;
  remoteRelaySeq: number;
  localUpdatedAt: number;
}

export interface LocalMessageRecord {
  key: string; // `${ownerUid}::${chatId}::${msgId}`
  ownerUid: string;
  chatId: string;
  id: string; // msgId
  senderId: string;
  senderName?: string;
  text?: string;
  stickerId?: string;
  attachment?: MessageAttachment;
  replyTo?: ReplyMeta;
  time: string;
  createdAt: number;
  status: MessageStatus;
  pendingFor: string[];
  deliveredBy: Record<string, number>;
  readBy: Record<string, number>;
  syncState: MessageSyncState;
  isReadByMe: boolean;
  localDeleted: boolean;
  revoked: boolean;
  relayVersion: number;
}

export type OutboxJobKind =
  | 'upload_msg'
  | 'send_receipt'
  | 'delete_msg_server'
  | 'send_revoke'
  | 'delete_event_server';

export interface OutboxJob {
  key: string; // `${ownerUid}::${jobId}`
  ownerUid: string;
  jobId: string;
  kind: OutboxJobKind;
  chatId: string;
  msgId?: string;
  eventDocId?: string;
  originalSenderId?: string;
  receiptState?: 'delivered' | 'read';
  pendingFor?: string[];
  ts: number;
  attempts: number;
  createdAt: number;
  nextTryAt: number;
}

export interface RemoteChatMetaInput {
  id: string;
  peerUid?: string;
  participants: string[];
  name: string;
  handle: string;
  avatar?: string;
  isGroup: boolean;
  memberCount?: number;
  groupDescription?: string;
  admins?: string[];
  memberProfiles?: ParticipantProfile[];
  createdBy?: string;
  online: boolean;
  lastSeen: string;
  remoteUnreadCount?: number;
  remoteLastMessageText?: string;
  remoteLastMessageTime?: string;
  remoteLastMessageSenderId?: string;
  remoteLastMessageStatus?: MessageStatus;
  remoteLastMessageAt?: number;
  remoteLastMessageId?: string;
  remoteClearedAtMs?: number;
  peerTypingAt?: number;
  remoteRelaySeq?: number;
}

function chatKey(ownerUid: string, chatId: string): string {
  return `${ownerUid}::${chatId}`;
}

function msgKey(ownerUid: string, chatId: string, msgId: string): string {
  return `${ownerUid}::${chatId}::${msgId}`;
}

function outboxKey(ownerUid: string, jobId: string): string {
  return `${ownerUid}::${jobId}`;
}

function formatClock(ms: number): string {
  return new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
}

export function derivePreviewText(msg: {
  text?: string;
  stickerId?: string;
  attachment?: MessageAttachment;
}): string {
  if (msg.text) return msg.text;
  if (msg.stickerId) return 'Sticker';
  if (msg.attachment?.kind === 'audio') {
    return `Voice note (${msg.attachment.duration || msg.attachment.fileSize || ''})`;
  }
  if (msg.attachment?.fileName) return `File: ${msg.attachment.fileName}`;
  return '';
}

export function createUniqueMessageId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `m_${crypto.randomUUID().replace(/-/g, '')}`;
  }
  let rand = '';
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const buf = new Uint8Array(12);
    crypto.getRandomValues(buf);
    rand = Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
  } else {
    rand = Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
  }
  return `m_${Date.now().toString(36)}_${rand}`;
}

function pickHigherStatus(a: MessageStatus | undefined, b: MessageStatus | undefined): MessageStatus {
  const sa: MessageStatus = a ?? 'sending';
  const sb: MessageStatus = b ?? 'sending';
  return STATUS_RANK[sb] > STATUS_RANK[sa] ? sb : sa;
}

// ---------------------------------------------------------------------------
// IndexedDB lifecycle + in-memory cache/listeners (UI mirrors committed DB!)
// ---------------------------------------------------------------------------

let dbPromise: Promise<IDBDatabase | null> | null = null;
let durableStorageAvailable = false;
let persistRequested = false;

const chatSubscribers = new Map<string, Set<(chats: ChatThread[]) => void>>();
const msgSubscribers = new Map<string, Set<(msgs: ChatMessage[]) => void>>();

// Volatile fallback cache ONLY used to read if IDB is blocked; never counts as durable ack!
const memChats = new Map<string, LocalChatRecord>();
const memMessages = new Map<string, LocalMessageRecord>();
const memOutbox = new Map<string, OutboxJob>();

export function isDurableStorageAvailable(): boolean {
  return durableStorageAvailable;
}

function requestPersistentStorageOnce(): void {
  if (persistRequested) return;
  persistRequested = true;
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
      void navigator.storage.persist().catch(() => {});
    }
  } catch {
    // Ignore on unsupported WebViews
  }
}

export function openLocalDb(): Promise<IDBDatabase | null> {
  if (dbPromise) return dbPromise;
  requestPersistentStorageOnce();
  dbPromise = new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      durableStorageAvailable = false;
      resolve(null);
      return;
    }
    try {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_CHATS)) {
          const chats = db.createObjectStore(STORE_CHATS, { keyPath: 'key' });
          chats.createIndex('by_owner', 'ownerUid', { unique: false });
        }
        if (!db.objectStoreNames.contains(STORE_MESSAGES)) {
          const msgs = db.createObjectStore(STORE_MESSAGES, { keyPath: 'key' });
          msgs.createIndex('by_owner', 'ownerUid', { unique: false });
          msgs.createIndex('by_chat', ['ownerUid', 'chatId'], { unique: false });
        }
        if (!db.objectStoreNames.contains(STORE_OUTBOX)) {
          const outbox = db.createObjectStore(STORE_OUTBOX, { keyPath: 'key' });
          outbox.createIndex('by_owner', 'ownerUid', { unique: false });
        }
        if (!db.objectStoreNames.contains(STORE_META)) {
          db.createObjectStore(STORE_META, { keyPath: 'key' });
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        durableStorageAvailable = true;
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        resolve(db);
      };
      req.onerror = () => {
        durableStorageAvailable = false;
        resolve(null);
      };
      req.onblocked = () => {
        durableStorageAvailable = false;
        resolve(null);
      };
    } catch {
      durableStorageAvailable = false;
      resolve(null);
    }
  });
  return dbPromise;
}

function reqToPromise<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB request failed'));
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error || new Error('IndexedDB transaction aborted'));
  });
}

function toChatThread(rec: LocalChatRecord): ChatThread {
  return {
    id: rec.id,
    peerUid: rec.peerUid,
    participants: rec.participants,
    name: rec.name,
    handle: rec.handle,
    avatar: rec.avatar,
    isGroup: rec.isGroup,
    memberCount: rec.memberCount,
    groupDescription: rec.groupDescription,
    admins: rec.admins,
    memberProfiles: rec.memberProfiles,
    createdBy: rec.createdBy,
    online: rec.online,
    lastSeen: rec.lastSeen,
    unreadCount: rec.unreadCount,
    muted: rec.muted,
    lastMessageText: rec.lastMessageText,
    lastMessageTime: rec.lastMessageTime,
    lastMessageSenderId: rec.lastMessageSenderId,
    lastMessageStatus: rec.lastMessageStatus,
    lastMessageAt: rec.lastMessageAt,
    lastMessageId: rec.lastMessageId,
    lastMessagePending: rec.lastMessagePending,
    clearedAtMs: rec.clearedAtMs,
    peerTypingAt: rec.peerTypingAt,
    messages: [],
  };
}

function toChatMessage(rec: LocalMessageRecord): ChatMessage {
  return {
    id: rec.id,
    senderId: rec.senderId,
    senderName: rec.senderName,
    text: rec.text,
    stickerId: rec.stickerId,
    attachment: rec.attachment,
    replyTo: rec.replyTo,
    createdAt: rec.createdAt,
    time: rec.time || formatClock(rec.createdAt),
    status: rec.status,
  };
}

async function readChatsRaw(ownerUid: string): Promise<LocalChatRecord[]> {
  const db = await openLocalDb();
  if (!db) {
    return Array.from(memChats.values()).filter((c) => c.ownerUid === ownerUid);
  }
  const tx = db.transaction(STORE_CHATS, 'readonly');
  const idx = tx.objectStore(STORE_CHATS).index('by_owner');
  const list = (await reqToPromise(idx.getAll(ownerUid))) as LocalChatRecord[];
  await txDone(tx);
  return list;
}

async function readMessagesRaw(ownerUid: string, chatId: string): Promise<LocalMessageRecord[]> {
  const db = await openLocalDb();
  if (!db) {
    return Array.from(memMessages.values()).filter(
      (m) => m.ownerUid === ownerUid && m.chatId === chatId
    );
  }
  const tx = db.transaction(STORE_MESSAGES, 'readonly');
  const idx = tx.objectStore(STORE_MESSAGES).index('by_chat');
  const list = (await reqToPromise(idx.getAll([ownerUid, chatId]))) as LocalMessageRecord[];
  await txDone(tx);
  return list;
}

function sortMessages(msgs: LocalMessageRecord[]): LocalMessageRecord[] {
  return msgs.slice().sort((a, b) => {
    if (a.createdAt !== b.createdAt) return a.createdAt - b.createdAt;
    return a.id.localeCompare(b.id);
  });
}

function recomputePreview(
  chat: LocalChatRecord,
  allMsgs: LocalMessageRecord[],
  ownerUid: string
): LocalChatRecord {
  const visible = sortMessages(
    allMsgs.filter((m) => !m.localDeleted && !m.revoked && (!chat.clearedAtMs || m.createdAt > chat.clearedAtMs))
  );
  const unreadCount = visible.filter((m) => m.senderId !== ownerUid && !m.isReadByMe).length;
  const newest = visible[visible.length - 1];
  if (!newest) {
    return {
      ...chat,
      unreadCount,
      lastMessageText: '',
      lastMessageTime: '',
      lastMessageSenderId: '',
      lastMessageStatus: 'sent',
      lastMessageAt: chat.lastMessageAt ?? 0,
      lastMessageId: '',
      lastMessagePending: false,
      localUpdatedAt: Date.now(),
    };
  }
  return {
    ...chat,
    unreadCount,
    lastMessageText: derivePreviewText(newest),
    lastMessageTime: newest.time || formatClock(newest.createdAt),
    lastMessageSenderId: newest.senderId,
    lastMessageStatus: newest.status,
    lastMessageAt: newest.createdAt,
    lastMessageId: newest.id,
    lastMessagePending: newest.status === 'sending',
    localUpdatedAt: Date.now(),
  };
}

async function emitChats(ownerUid: string): Promise<void> {
  const subs = chatSubscribers.get(ownerUid);
  if (!subs || subs.size === 0) return;
  const threads = await getLocalChats(ownerUid);
  subs.forEach((cb) => {
    try {
      cb(threads);
    } catch {
      // Ignore subscriber error
    }
  });
}

async function emitMessages(ownerUid: string, chatId: string): Promise<void> {
  const subs = msgSubscribers.get(chatKey(ownerUid, chatId));
  if (!subs || subs.size === 0) return;
  const msgs = await getLocalMessages(ownerUid, chatId);
  subs.forEach((cb) => {
    try {
      cb(msgs);
    } catch {
      // Ignore subscriber error
    }
  });
}

// ---------------------------------------------------------------------------
// Public read & reactive subscription APIs (UI reads ONLY from here)
// ---------------------------------------------------------------------------

export async function getLocalChats(ownerUid: string): Promise<ChatThread[]> {
  if (!ownerUid) return [];
  const raw = await readChatsRaw(ownerUid);
  return raw
    .filter((c) => !c.hidden)
    .sort((a, b) => (b.lastMessageAt ?? 0) - (a.lastMessageAt ?? 0))
    .map(toChatThread);
}

export async function getLocalChatRecord(
  ownerUid: string,
  chatId: string
): Promise<LocalChatRecord | null> {
  if (!ownerUid || !chatId) return null;
  const db = await openLocalDb();
  if (!db) return memChats.get(chatKey(ownerUid, chatId)) ?? null;
  const tx = db.transaction(STORE_CHATS, 'readonly');
  const rec = (await reqToPromise(tx.objectStore(STORE_CHATS).get(chatKey(ownerUid, chatId)))) as
    | LocalChatRecord
    | undefined;
  await txDone(tx);
  return rec ?? null;
}

export async function getLocalMessages(ownerUid: string, chatId: string): Promise<ChatMessage[]> {
  if (!ownerUid || !chatId) return [];
  const raw = await readMessagesRaw(ownerUid, chatId);
  return sortMessages(raw.filter((m) => !m.localDeleted && !m.revoked)).map(toChatMessage);
}

export async function getLocalMessageRecord(
  ownerUid: string,
  chatId: string,
  msgId: string
): Promise<LocalMessageRecord | null> {
  if (!ownerUid || !chatId || !msgId) return null;
  const db = await openLocalDb();
  if (!db) return memMessages.get(msgKey(ownerUid, chatId, msgId)) ?? null;
  const tx = db.transaction(STORE_MESSAGES, 'readonly');
  const rec = (await reqToPromise(
    tx.objectStore(STORE_MESSAGES).get(msgKey(ownerUid, chatId, msgId))
  )) as LocalMessageRecord | undefined;
  await txDone(tx);
  return rec ?? null;
}

export async function getLocalUnreadIncomingMessages(
  ownerUid: string,
  chatId: string
): Promise<LocalMessageRecord[]> {
  const raw = await readMessagesRaw(ownerUid, chatId);
  return raw.filter(
    (m) => m.senderId !== ownerUid && !m.localDeleted && !m.revoked && !m.isReadByMe
  );
}

export function subscribeLocalChats(
  ownerUid: string,
  onUpdate: (chats: ChatThread[]) => void
): () => void {
  if (!ownerUid) return () => {};
  let set = chatSubscribers.get(ownerUid);
  if (!set) {
    set = new Set();
    chatSubscribers.set(ownerUid, set);
  }
  set.add(onUpdate);
  void getLocalChats(ownerUid).then(onUpdate);
  return () => {
    const s = chatSubscribers.get(ownerUid);
    if (!s) return;
    s.delete(onUpdate);
    if (s.size === 0) chatSubscribers.delete(ownerUid);
  };
}

export function subscribeLocalMessages(
  ownerUid: string,
  chatId: string,
  onUpdate: (messages: ChatMessage[]) => void
): () => void {
  if (!ownerUid || !chatId) return () => {};
  const k = chatKey(ownerUid, chatId);
  let set = msgSubscribers.get(k);
  if (!set) {
    set = new Set();
    msgSubscribers.set(k, set);
  }
  set.add(onUpdate);
  void getLocalMessages(ownerUid, chatId).then(onUpdate);
  return () => {
    const s = msgSubscribers.get(k);
    if (!s) return;
    s.delete(onUpdate);
    if (s.size === 0) msgSubscribers.delete(k);
  };
}

// ---------------------------------------------------------------------------
// Chat metadata sync (NEVER deletes local chats or erases local previews!)
// ---------------------------------------------------------------------------

export async function upsertRemoteChatMetadata(
  ownerUid: string,
  remote: RemoteChatMetaInput
): Promise<{ needRelaySync: boolean; clearedLocally: boolean }> {
  const db = await openLocalDb();
  const cKey = chatKey(ownerUid, remote.id);
  let needRelaySync = false;
  let clearedLocally = false;

  const mergeRecord = (
    existing: LocalChatRecord | undefined,
    msgsForPreview: LocalMessageRecord[]
  ): LocalChatRecord => {
    const remoteClearedMs = remote.remoteClearedAtMs ?? 0;
    const prevClearedMs = existing?.clearedAtMs ?? 0;
    const effectiveClearedMs = Math.max(prevClearedMs, remoteClearedMs);
    if (remoteClearedMs > prevClearedMs) {
      clearedLocally = true;
    }

    const remoteSeq = remote.remoteRelaySeq ?? 0;
    const prevPulledSeq = existing?.lastPulledRelaySeq ?? 0;
    const remoteHasNewerAt =
      (remote.remoteLastMessageAt ?? 0) > (existing?.lastMessageAt ?? 0) &&
      Boolean(remote.remoteLastMessageId && remote.remoteLastMessageId !== existing?.lastMessageId);

    const hiddenAtMs = existing?.hiddenAtMs ?? 0;
    const unhide =
      Boolean(existing?.hidden) &&
      ((remote.remoteLastMessageAt ?? 0) > hiddenAtMs && Boolean(remote.remoteLastMessageId));
    const hidden = unhide ? false : Boolean(existing?.hidden);

    if (
      !existing ||
      remoteSeq > prevPulledSeq ||
      (remote.remoteUnreadCount ?? 0) > 0 ||
      remoteHasNewerAt
    ) {
      needRelaySync = true;
    }

    const base: LocalChatRecord = {
      key: cKey,
      ownerUid,
      id: remote.id,
      peerUid: remote.peerUid ?? existing?.peerUid,
      participants: remote.participants.length > 0 ? remote.participants : existing?.participants ?? [],
      name: remote.name || existing?.name || (remote.isGroup ? 'Group' : 'Friend'),
      handle: remote.handle || existing?.handle || '@friend',
      avatar: remote.avatar !== undefined ? remote.avatar : existing?.avatar,
      isGroup: remote.isGroup,
      memberCount: remote.memberCount ?? remote.participants.length,
      groupDescription: remote.groupDescription ?? existing?.groupDescription,
      admins: remote.admins ?? existing?.admins,
      memberProfiles: remote.memberProfiles ?? existing?.memberProfiles,
      createdBy: remote.createdBy ?? existing?.createdBy,
      online: remote.online,
      lastSeen: remote.lastSeen,
      unreadCount: existing?.unreadCount ?? 0,
      muted: existing?.muted,
      lastMessageText: existing?.lastMessageText,
      lastMessageTime: existing?.lastMessageTime,
      lastMessageSenderId: existing?.lastMessageSenderId,
      lastMessageStatus: existing?.lastMessageStatus,
      lastMessageAt: existing?.lastMessageAt ?? 0,
      lastMessageId: existing?.lastMessageId,
      lastMessagePending: existing?.lastMessagePending,
      clearedAtMs: effectiveClearedMs,
      hiddenAtMs: unhide ? 0 : hiddenAtMs,
      hidden,
      peerTypingAt: remote.peerTypingAt,
      lastPulledRelaySeq: prevPulledSeq,
      remoteRelaySeq: Math.max(existing?.remoteRelaySeq ?? 0, remoteSeq),
      localUpdatedAt: Date.now(),
    };

    // Keep preview anchored to local messages whenever we have any local messages;
    // only seed preview from remote if we have zero local messages yet and not cleared.
    if (msgsForPreview.length > 0 || clearedLocally) {
      return recomputePreview(base, msgsForPreview, ownerUid);
    }
    const remoteClearedAll =
      effectiveClearedMs > 0 && ((remote.remoteLastMessageAt ?? 0) === 0 || (remote.remoteLastMessageAt ?? 0) <= effectiveClearedMs);
    if (!existing && remote.remoteLastMessageText && !remoteClearedAll) {
      base.lastMessageText = remote.remoteLastMessageText;
      base.lastMessageTime = remote.remoteLastMessageTime || '';
      base.lastMessageSenderId = remote.remoteLastMessageSenderId || '';
      base.lastMessageStatus = remote.remoteLastMessageStatus || 'sent';
      base.lastMessageAt = remote.remoteLastMessageAt || 0;
      base.lastMessageId = remote.remoteLastMessageId || '';
    } else if (existing && !existing.lastMessageText && remote.remoteLastMessageText && !remoteClearedAll) {
      base.lastMessageText = remote.remoteLastMessageText;
      base.lastMessageTime = remote.remoteLastMessageTime || '';
      base.lastMessageSenderId = remote.remoteLastMessageSenderId || '';
      base.lastMessageStatus = remote.remoteLastMessageStatus || 'sent';
      base.lastMessageAt = remote.remoteLastMessageAt || 0;
      base.lastMessageId = remote.remoteLastMessageId || '';
    }
    return base;
  };

  if (!db) {
    const existing = memChats.get(cKey);
    const msgs = Array.from(memMessages.values()).filter(
      (m) => m.ownerUid === ownerUid && m.chatId === remote.id
    );
    memChats.set(cKey, mergeRecord(existing, msgs));
    await emitChats(ownerUid);
    return { needRelaySync, clearedLocally };
  }

  const tx = db.transaction([STORE_CHATS, STORE_MESSAGES], 'readwrite');
  const chatStore = tx.objectStore(STORE_CHATS);
  const msgStore = tx.objectStore(STORE_MESSAGES);
  const existing = (await reqToPromise(chatStore.get(cKey))) as LocalChatRecord | undefined;
  const remoteClearedMs = remote.remoteClearedAtMs ?? 0;
  const prevClearedMs = existing?.clearedAtMs ?? 0;
  const willClearLocally = remoteClearedMs > prevClearedMs;
  // Avoid reading megabytes of Base64 photo/video messages on every typing/online ping!
  const needsMessageScan = willClearLocally || !existing;
  const msgs = needsMessageScan
    ? ((await reqToPromise(msgStore.index('by_chat').getAll([ownerUid, remote.id]))) as LocalMessageRecord[])
    : [];
  const nextChat = mergeRecord(existing, msgs);
  if (clearedLocally && nextChat.clearedAtMs > 0) {
    for (const m of msgs) {
      if (!m.localDeleted && m.createdAt <= nextChat.clearedAtMs) {
        msgStore.put({
          ...m,
          text: undefined,
          stickerId: undefined,
          attachment: undefined,
          replyTo: undefined,
          localDeleted: true,
          isReadByMe: true,
        });
      }
    }
  }
  chatStore.put(nextChat);
  await txDone(tx);
  await emitChats(ownerUid);
  if (clearedLocally) await emitMessages(ownerUid, remote.id);
  return { needRelaySync, clearedLocally };
}

export async function markChatRelaySynced(
  ownerUid: string,
  chatId: string,
  relaySeq: number
): Promise<void> {
  const db = await openLocalDb();
  const cKey = chatKey(ownerUid, chatId);
  if (!db) {
    const cur = memChats.get(cKey);
    if (cur) cur.lastPulledRelaySeq = Math.max(cur.lastPulledRelaySeq, relaySeq);
    return;
  }
  const tx = db.transaction(STORE_CHATS, 'readwrite');
  const store = tx.objectStore(STORE_CHATS);
  const cur = (await reqToPromise(store.get(cKey))) as LocalChatRecord | undefined;
  if (cur) {
    const nextPulled = Math.max(cur.lastPulledRelaySeq, relaySeq, cur.remoteRelaySeq);
    if (nextPulled !== cur.lastPulledRelaySeq) {
      cur.lastPulledRelaySeq = nextPulled;
      store.put(cur);
    }
  }
  await txDone(tx);
}

// ---------------------------------------------------------------------------
// Outgoing message lifecycle (save locally FIRST, upload asynchronously!)
// ---------------------------------------------------------------------------

export async function saveOutgoingMessageAndQueueUpload(params: {
  ownerUid: string;
  chatId: string;
  msgId: string;
  senderName: string;
  text?: string;
  stickerId?: string;
  attachment?: MessageAttachment;
  replyTo?: ReplyMeta;
  createdAt: number;
  pendingFor: string[];
  peerUid?: string;
  participants?: string[];
  isGroup?: boolean;
}): Promise<{ durable: boolean; message: LocalMessageRecord }> {
  const rec: LocalMessageRecord = {
    key: msgKey(params.ownerUid, params.chatId, params.msgId),
    ownerUid: params.ownerUid,
    chatId: params.chatId,
    id: params.msgId,
    senderId: params.ownerUid,
    senderName: params.senderName,
    text: params.text,
    stickerId: params.stickerId,
    attachment: params.attachment,
    replyTo: params.replyTo,
    time: formatClock(params.createdAt),
    createdAt: params.createdAt,
    status: 'sending',
    pendingFor: Array.from(new Set(params.pendingFor.filter((u) => u && u !== params.ownerUid))),
    deliveredBy: {},
    readBy: {},
    syncState: 'pending_upload',
    isReadByMe: true,
    localDeleted: false,
    revoked: false,
    relayVersion: 2,
  };
  const jobId = `upload:${params.chatId}:${params.msgId}`;
  const job: OutboxJob = {
    key: outboxKey(params.ownerUid, jobId),
    ownerUid: params.ownerUid,
    jobId,
    kind: 'upload_msg',
    chatId: params.chatId,
    msgId: params.msgId,
    ts: params.createdAt,
    attempts: 0,
    createdAt: params.createdAt,
    nextTryAt: params.createdAt,
  };

  const cKey = chatKey(params.ownerUid, params.chatId);
  const db = await openLocalDb();
  if (!db) {
    memMessages.set(rec.key, rec);
    memOutbox.set(job.key, job);
    const existingChat = memChats.get(cKey);
    const allMsgs = Array.from(memMessages.values()).filter(
      (m) => m.ownerUid === params.ownerUid && m.chatId === params.chatId
    );
    const base: LocalChatRecord = existingChat ?? {
      key: cKey,
      ownerUid: params.ownerUid,
      id: params.chatId,
      peerUid: params.peerUid,
      participants: params.participants ?? [params.ownerUid, ...(params.pendingFor ?? [])],
      name: 'Chat',
      handle: '@chat',
      isGroup: Boolean(params.isGroup),
      online: false,
      lastSeen: '',
      unreadCount: 0,
      clearedAtMs: 0,
      hiddenAtMs: 0,
      hidden: false,
      lastPulledRelaySeq: 0,
      remoteRelaySeq: 0,
      localUpdatedAt: Date.now(),
    };
    base.hidden = false;
    memChats.set(cKey, recomputePreview(base, allMsgs, params.ownerUid));
    await emitMessages(params.ownerUid, params.chatId);
    await emitChats(params.ownerUid);
    return { durable: false, message: rec };
  }

  const tx = db.transaction([STORE_MESSAGES, STORE_CHATS, STORE_OUTBOX], 'readwrite');
  const msgStore = tx.objectStore(STORE_MESSAGES);
  const chatStore = tx.objectStore(STORE_CHATS);
  const outStore = tx.objectStore(STORE_OUTBOX);

  msgStore.put(rec);
  outStore.put(job);

  const existingChat = (await reqToPromise(chatStore.get(cKey))) as LocalChatRecord | undefined;
  const msgs = (await reqToPromise(
    msgStore.index('by_chat').getAll([params.ownerUid, params.chatId])
  )) as LocalMessageRecord[];
  const base: LocalChatRecord = existingChat ?? {
    key: cKey,
    ownerUid: params.ownerUid,
    id: params.chatId,
    peerUid: params.peerUid,
    participants: params.participants ?? [params.ownerUid, ...rec.pendingFor],
    name: 'Chat',
    handle: '@chat',
    isGroup: Boolean(params.isGroup),
    online: false,
    lastSeen: '',
    unreadCount: 0,
    clearedAtMs: 0,
    hiddenAtMs: 0,
    hidden: false,
    lastPulledRelaySeq: 0,
    remoteRelaySeq: 0,
    localUpdatedAt: Date.now(),
  };
  base.hidden = false;
  chatStore.put(recomputePreview(base, msgs, params.ownerUid));

  await txDone(tx);
  await emitMessages(params.ownerUid, params.chatId);
  await emitChats(params.ownerUid);
  return { durable: true, message: rec };
}

export async function markOutgoingUploaded(
  ownerUid: string,
  chatId: string,
  msgId: string
): Promise<void> {
  const mKey = msgKey(ownerUid, chatId, msgId);
  const cKey = chatKey(ownerUid, chatId);
  const jobId = `upload:${chatId}:${msgId}`;
  const db = await openLocalDb();
  if (!db) {
    const m = memMessages.get(mKey);
    if (m) {
      m.status = pickHigherStatus(m.status, 'sent');
      if (m.syncState === 'pending_upload') m.syncState = 'uploaded';
    }
    memOutbox.delete(outboxKey(ownerUid, jobId));
    await emitMessages(ownerUid, chatId);
    await emitChats(ownerUid);
    return;
  }

  const tx = db.transaction([STORE_MESSAGES, STORE_CHATS, STORE_OUTBOX], 'readwrite');
  const msgStore = tx.objectStore(STORE_MESSAGES);
  const chatStore = tx.objectStore(STORE_CHATS);
  const outStore = tx.objectStore(STORE_OUTBOX);

  const cur = (await reqToPromise(msgStore.get(mKey))) as LocalMessageRecord | undefined;
  if (cur) {
    cur.status = pickHigherStatus(cur.status, 'sent');
    if (cur.syncState === 'pending_upload') cur.syncState = 'uploaded';
    msgStore.put(cur);
  }
  outStore.delete(outboxKey(ownerUid, jobId));

  const existingChat = (await reqToPromise(chatStore.get(cKey))) as LocalChatRecord | undefined;
  if (existingChat && cur) {
    const msgs = (await reqToPromise(msgStore.index('by_chat').getAll([ownerUid, chatId]))) as LocalMessageRecord[];
    chatStore.put(recomputePreview(existingChat, msgs, ownerUid));
  }

  await txDone(tx);
  await emitMessages(ownerUid, chatId);
  await emitChats(ownerUid);
}

// ---------------------------------------------------------------------------
// Incoming message lifecycle (commit durably FIRST, queue ack in SAME tx!)
// ---------------------------------------------------------------------------

export async function saveIncomingMessageAndQueueAck(params: {
  ownerUid: string;
  chatId: string;
  msgId: string;
  senderId: string;
  senderName?: string;
  text?: string;
  stickerId?: string;
  attachment?: MessageAttachment;
  replyTo?: ReplyMeta;
  createdAt: number;
  serverStatus: MessageStatus;
  pendingFor: string[];
  deliveredBy?: Record<string, number>;
  readBy?: Record<string, number>;
  relayVersion: number;
  isChatOpenNow: boolean;
  sendReadReceipts: boolean;
  remoteDeletedForMe?: boolean;
}): Promise<{
  durable: boolean;
  isNew: boolean;
  shouldNotify: boolean;
  alreadyTombstoned: boolean;
}> {
  const mKey = msgKey(params.ownerUid, params.chatId, params.msgId);
  const cKey = chatKey(params.ownerUid, params.chatId);
  const now = Date.now();
  const isFromMe = params.senderId === params.ownerUid;

  const db = await openLocalDb();
  if (!db) {
    // Do NOT ack when IndexedDB is unavailable — keep message preserved on Firebase!
    const existing = memMessages.get(mKey);
    if (!existing) {
      memMessages.set(mKey, {
        key: mKey,
        ownerUid: params.ownerUid,
        chatId: params.chatId,
        id: params.msgId,
        senderId: params.senderId,
        senderName: params.senderName,
        text: params.text,
        stickerId: params.stickerId,
        attachment: params.attachment,
        replyTo: params.replyTo,
        time: formatClock(params.createdAt),
        createdAt: params.createdAt,
        status: pickHigherStatus('sent', params.serverStatus),
        pendingFor: params.pendingFor,
        deliveredBy: params.deliveredBy ?? {},
        readBy: params.readBy ?? {},
        syncState: 'uploaded',
        isReadByMe: isFromMe || params.isChatOpenNow,
        localDeleted: Boolean(params.remoteDeletedForMe),
        revoked: false,
        relayVersion: params.relayVersion,
      });
      await emitMessages(params.ownerUid, params.chatId);
      await emitChats(params.ownerUid);
    }
    return { durable: false, isNew: !existing, shouldNotify: !existing && !isFromMe, alreadyTombstoned: false };
  }

  let isNew = false;
  let shouldNotify = false;
  let alreadyTombstoned = false;

  const tx = db.transaction([STORE_MESSAGES, STORE_CHATS, STORE_OUTBOX], 'readwrite');
  const msgStore = tx.objectStore(STORE_MESSAGES);
  const chatStore = tx.objectStore(STORE_CHATS);
  const outStore = tx.objectStore(STORE_OUTBOX);

  const existing = (await reqToPromise(msgStore.get(mKey))) as LocalMessageRecord | undefined;
  const existingChat = (await reqToPromise(chatStore.get(cKey))) as LocalChatRecord | undefined;
  const clearedAtMs = existingChat?.clearedAtMs ?? 0;
  const hiddenByClear = clearedAtMs > 0 && params.createdAt <= clearedAtMs;

  if (existing) {
    alreadyTombstoned = existing.localDeleted || existing.revoked;
    const mergedDelivered = { ...existing.deliveredBy, ...(params.deliveredBy ?? {}) };
    const mergedRead = { ...existing.readBy, ...(params.readBy ?? {}) };
    let nextStatus = pickHigherStatus(existing.status, params.serverStatus);
    if (isFromMe) {
      const targets = existing.pendingFor.length > 0 ? existing.pendingFor : params.pendingFor;
      if (targets.length > 0 && targets.every((u) => mergedRead[u])) {
        nextStatus = pickHigherStatus(nextStatus, 'read');
      } else if (targets.length > 0 && targets.every((u) => mergedDelivered[u])) {
        nextStatus = pickHigherStatus(nextStatus, 'delivered');
      }
    }
    const nextIsRead = existing.isReadByMe || (!isFromMe && params.isChatOpenNow);
    const updated: LocalMessageRecord = {
      ...existing,
      status: nextStatus,
      deliveredBy: mergedDelivered,
      readBy: mergedRead,
      isReadByMe: nextIsRead,
      syncState: existing.syncState === 'server_cleaned' ? 'server_cleaned' : 'uploaded',
      pendingFor: existing.pendingFor.length > 0 ? existing.pendingFor : params.pendingFor,
      relayVersion: Math.max(existing.relayVersion, params.relayVersion),
    };
    msgStore.put(updated);
    if (!isFromMe && params.isChatOpenNow && !existing.isReadByMe && params.sendReadReceipts && !alreadyTombstoned) {
      const readJobId = `rcpt:${params.msgId}:${params.ownerUid}:read`;
      outStore.put({
        key: outboxKey(params.ownerUid, readJobId),
        ownerUid: params.ownerUid,
        jobId: readJobId,
        kind: 'send_receipt',
        chatId: params.chatId,
        msgId: params.msgId,
        originalSenderId: params.senderId,
        receiptState: 'read',
        ts: now,
        attempts: 0,
        createdAt: now,
        nextTryAt: now,
      } satisfies OutboxJob);
    }
  } else {
    isNew = true;
    const isDeleted = Boolean(params.remoteDeletedForMe || hiddenByClear);
    const rec: LocalMessageRecord = {
      key: mKey,
      ownerUid: params.ownerUid,
      chatId: params.chatId,
      id: params.msgId,
      senderId: params.senderId,
      senderName: params.senderName,
      text: isDeleted ? undefined : params.text,
      stickerId: isDeleted ? undefined : params.stickerId,
      attachment: isDeleted ? undefined : params.attachment,
      replyTo: isDeleted ? undefined : params.replyTo,
      time: formatClock(params.createdAt),
      createdAt: params.createdAt,
      status: isFromMe ? pickHigherStatus('sent', params.serverStatus) : pickHigherStatus('sent', params.serverStatus),
      pendingFor: params.pendingFor,
      deliveredBy: params.deliveredBy ?? {},
      readBy: params.readBy ?? {},
      syncState: 'uploaded',
      isReadByMe: isFromMe || isDeleted || params.isChatOpenNow,
      localDeleted: isDeleted,
      revoked: false,
      relayVersion: params.relayVersion,
    };
    msgStore.put(rec);
    shouldNotify = !isFromMe && !isDeleted && !params.isChatOpenNow;
    alreadyTombstoned = isDeleted;
  }

  // Queue durable delivery ack ONLY after our msgStore.put is inside the same committed tx!
  if (!isFromMe && params.relayVersion >= 2) {
    const alreadyAckedLocally = Boolean(existing?.deliveredBy?.[params.ownerUid]);
    const alreadyAckedOnDoc = Boolean(params.deliveredBy?.[params.ownerUid]);
    if (!alreadyAckedLocally && (!alreadyAckedOnDoc || isNew)) {
      const delJobId = `rcpt:${params.msgId}:${params.ownerUid}:delivered`;
      const existingDelJob = await reqToPromise(outStore.get(outboxKey(params.ownerUid, delJobId)));
      if (!existingDelJob) {
        outStore.put({
          key: outboxKey(params.ownerUid, delJobId),
          ownerUid: params.ownerUid,
          jobId: delJobId,
          kind: 'send_receipt',
          chatId: params.chatId,
          msgId: params.msgId,
          originalSenderId: params.senderId,
          receiptState: 'delivered',
          ts: now,
          attempts: 0,
          createdAt: now,
          nextTryAt: now,
        } satisfies OutboxJob);
      }
    }
    if (isNew && !alreadyTombstoned && params.isChatOpenNow && params.sendReadReceipts) {
      const readJobId = `rcpt:${params.msgId}:${params.ownerUid}:read`;
      outStore.put({
        key: outboxKey(params.ownerUid, readJobId),
        ownerUid: params.ownerUid,
        jobId: readJobId,
        kind: 'send_receipt',
        chatId: params.chatId,
        msgId: params.msgId,
        originalSenderId: params.senderId,
        receiptState: 'read',
        ts: now,
        attempts: 0,
        createdAt: now,
        nextTryAt: now,
      } satisfies OutboxJob);
    }
  } else if (!isFromMe && params.relayVersion < 2) {
    // Legacy v1.1.4 sender: only emit receipt after durable save (never delete legacy msg doc!)
    const alreadyAckedLocally = Boolean(existing?.deliveredBy?.[params.ownerUid]);
    const alreadyAckedOnDoc = Boolean(params.deliveredBy?.[params.ownerUid]);
    if (!alreadyAckedLocally && !alreadyAckedOnDoc && isNew) {
      const delJobId = `rcpt:${params.msgId}:${params.ownerUid}:delivered`;
      outStore.put({
        key: outboxKey(params.ownerUid, delJobId),
        ownerUid: params.ownerUid,
        jobId: delJobId,
        kind: 'send_receipt',
        chatId: params.chatId,
        msgId: params.msgId,
        originalSenderId: params.senderId,
        receiptState: 'delivered',
        ts: now,
        attempts: 0,
        createdAt: now,
        nextTryAt: now,
      } satisfies OutboxJob);
    }
  }

  const msgs = (await reqToPromise(
    msgStore.index('by_chat').getAll([params.ownerUid, params.chatId])
  )) as LocalMessageRecord[];
  const baseChat: LocalChatRecord = existingChat ?? {
    key: cKey,
    ownerUid: params.ownerUid,
    id: params.chatId,
    participants: [params.ownerUid, params.senderId],
    name: params.senderName || 'Friend',
    handle: '@friend',
    isGroup: params.pendingFor.length > 1,
    online: false,
    lastSeen: '',
    unreadCount: 0,
    clearedAtMs: 0,
    hiddenAtMs: 0,
    hidden: false,
    lastPulledRelaySeq: 0,
    remoteRelaySeq: 0,
    localUpdatedAt: now,
  };
  if (isNew && !alreadyTombstoned) {
    baseChat.hidden = false;
  }
  chatStore.put(recomputePreview(baseChat, msgs, params.ownerUid));

  await txDone(tx);
  await emitMessages(params.ownerUid, params.chatId);
  await emitChats(params.ownerUid);
  return { durable: true, isNew, shouldNotify, alreadyTombstoned };
}

// ---------------------------------------------------------------------------
// Receipts (delivered/read) & Server Cleanup Queue (sender-side!)
// ---------------------------------------------------------------------------

export async function applyReceiptAndQueueCleanup(params: {
  ownerUid: string;
  chatId: string;
  eventDocId: string;
  targetMsgId: string;
  fromUid: string;
  state: 'delivered' | 'read';
  ts: number;
}): Promise<{ matchedMessage: boolean; readyToDeleteMessage: boolean }> {
  const db = await openLocalDb();
  const mKey = msgKey(params.ownerUid, params.chatId, params.targetMsgId);
  const cKey = chatKey(params.ownerUid, params.chatId);
  const now = Date.now();
  let matchedMessage = false;
  let readyToDeleteMessage = false;

  if (!db) {
    return { matchedMessage: false, readyToDeleteMessage: false };
  }

  const tx = db.transaction([STORE_MESSAGES, STORE_CHATS, STORE_OUTBOX], 'readwrite');
  const msgStore = tx.objectStore(STORE_MESSAGES);
  const chatStore = tx.objectStore(STORE_CHATS);
  const outStore = tx.objectStore(STORE_OUTBOX);

  const cur = (await reqToPromise(msgStore.get(mKey))) as LocalMessageRecord | undefined;
  const existingChat = (await reqToPromise(chatStore.get(cKey))) as LocalChatRecord | undefined;

  if (cur && cur.senderId === params.ownerUid) {
    matchedMessage = true;
    const deliveredBy = { ...cur.deliveredBy };
    const readBy = { ...cur.readBy };
    // A valid 'read' receipt also implies the peer stored & received the message
    if (!deliveredBy[params.fromUid]) {
      deliveredBy[params.fromUid] = params.ts || now;
    }
    if (params.state === 'read' && !readBy[params.fromUid]) {
      readBy[params.fromUid] = params.ts || now;
    }

    const targets =
      cur.pendingFor.length > 0
        ? cur.pendingFor
        : (existingChat?.participants ?? []).filter((u) => u && u !== params.ownerUid);

    const allDelivered = targets.length > 0 && targets.every((u) => Boolean(deliveredBy[u]));
    const allRead = targets.length > 0 && targets.every((u) => Boolean(readBy[u]));

    let nextStatus = pickHigherStatus(cur.status, 'sent');
    if (allRead) nextStatus = pickHigherStatus(nextStatus, 'read');
    else if (allDelivered) nextStatus = pickHigherStatus(nextStatus, 'delivered');

    const updated: LocalMessageRecord = {
      ...cur,
      deliveredBy,
      readBy,
      status: nextStatus,
      syncState: allDelivered && cur.relayVersion >= 2 ? 'server_cleaned' : cur.syncState,
    };
    msgStore.put(updated);

    // Delete the temporary message doc from Firebase ONLY once ALL recipients confirmed local storage!
    if (allDelivered && cur.relayVersion >= 2) {
      readyToDeleteMessage = true;
      const delMsgJobId = `delmsg:${params.chatId}:${params.targetMsgId}`;
      outStore.put({
        key: outboxKey(params.ownerUid, delMsgJobId),
        ownerUid: params.ownerUid,
        jobId: delMsgJobId,
        kind: 'delete_msg_server',
        chatId: params.chatId,
        msgId: params.targetMsgId,
        ts: now,
        attempts: 0,
        createdAt: now,
        nextTryAt: now,
      } satisfies OutboxJob);
    }

    if (existingChat) {
      const msgs = (await reqToPromise(
        msgStore.index('by_chat').getAll([params.ownerUid, params.chatId])
      )) as LocalMessageRecord[];
      chatStore.put(recomputePreview(existingChat, msgs, params.ownerUid));
    }
  }

  // Always clean up the consumed receipt event doc from Firebase so resting storage stays ~0 B
  const delEvtJobId = `delevt:${params.chatId}:${params.eventDocId}`;
  outStore.put({
    key: outboxKey(params.ownerUid, delEvtJobId),
    ownerUid: params.ownerUid,
    jobId: delEvtJobId,
    kind: 'delete_event_server',
    chatId: params.chatId,
    eventDocId: params.eventDocId,
    ts: now,
    attempts: 0,
    createdAt: now,
    nextTryAt: now,
  } satisfies OutboxJob);

  await txDone(tx);
  if (matchedMessage) {
    await emitMessages(params.ownerUid, params.chatId);
    await emitChats(params.ownerUid);
  }
  return { matchedMessage, readyToDeleteMessage };
}

// ---------------------------------------------------------------------------
// Intentional "Delete for everyone" revocation vs. Delete for me vs. Clear
// ---------------------------------------------------------------------------

export async function applyRevokeLocally(params: {
  ownerUid: string;
  chatId: string;
  targetMsgId: string;
  revokerUid: string;
}): Promise<{ applied: boolean }> {
  const db = await openLocalDb();
  if (!db) return { applied: false };
  const mKey = msgKey(params.ownerUid, params.chatId, params.targetMsgId);
  const cKey = chatKey(params.ownerUid, params.chatId);
  let applied = false;

  const tx = db.transaction([STORE_MESSAGES, STORE_CHATS], 'readwrite');
  const msgStore = tx.objectStore(STORE_MESSAGES);
  const chatStore = tx.objectStore(STORE_CHATS);

  const cur = (await reqToPromise(msgStore.get(mKey))) as LocalMessageRecord | undefined;
  if (cur) {
    // Only the original author can revoke a message for everyone!
    if (cur.senderId !== params.revokerUid) {
      await txDone(tx);
      return { applied: false };
    }
    msgStore.put({
      ...cur,
      text: undefined,
      stickerId: undefined,
      attachment: undefined,
      replyTo: undefined,
      revoked: true,
      isReadByMe: true,
      syncState: 'server_cleaned',
    });
    applied = true;
  } else {
    // Store tombstone so a delayed out-of-order delivery of this revoked msgId is dropped silently
    msgStore.put({
      key: mKey,
      ownerUid: params.ownerUid,
      chatId: params.chatId,
      id: params.targetMsgId,
      senderId: params.revokerUid,
      time: '',
      createdAt: Date.now(),
      status: 'sent',
      pendingFor: [],
      deliveredBy: {},
      readBy: {},
      syncState: 'server_cleaned',
      isReadByMe: true,
      localDeleted: true,
      revoked: true,
      relayVersion: 2,
    });
    applied = true;
  }

  const existingChat = (await reqToPromise(chatStore.get(cKey))) as LocalChatRecord | undefined;
  if (existingChat) {
    const msgs = (await reqToPromise(
      msgStore.index('by_chat').getAll([params.ownerUid, params.chatId])
    )) as LocalMessageRecord[];
    chatStore.put(recomputePreview(existingChat, msgs, params.ownerUid));
  }

  await txDone(tx);
  await emitMessages(params.ownerUid, params.chatId);
  await emitChats(params.ownerUid);
  return { applied };
}

export async function markLocalRevokedByMeAndQueue(
  ownerUid: string,
  chatId: string,
  msgIds: string[],
  fallbackParticipants: string[]
): Promise<number> {
  if (!msgIds.length) return 0;
  const db = await openLocalDb();
  if (!db) return 0;
  const cKey = chatKey(ownerUid, chatId);
  const now = Date.now();
  let revokedCount = 0;

  const tx = db.transaction([STORE_MESSAGES, STORE_CHATS, STORE_OUTBOX], 'readwrite');
  const msgStore = tx.objectStore(STORE_MESSAGES);
  const chatStore = tx.objectStore(STORE_CHATS);
  const outStore = tx.objectStore(STORE_OUTBOX);

  const existingChat = (await reqToPromise(chatStore.get(cKey))) as LocalChatRecord | undefined;
  const recipients = Array.from(
    new Set((existingChat?.participants ?? fallbackParticipants).filter((u) => u && u !== ownerUid))
  );

  for (const id of msgIds) {
    const mKey = msgKey(ownerUid, chatId, id);
    const cur = (await reqToPromise(msgStore.get(mKey))) as LocalMessageRecord | undefined;
    if (!cur || cur.senderId !== ownerUid) continue;
    msgStore.put({
      ...cur,
      text: undefined,
      stickerId: undefined,
      attachment: undefined,
      replyTo: undefined,
      revoked: true,
      isReadByMe: true,
    });
    // Cancel any queued upload for this revoked message
    outStore.delete(outboxKey(ownerUid, `upload:${chatId}:${id}`));
    // Queue durable server revoke event (+ delete undelivered msg doc if still present)
    const revJobId = `rev:${chatId}:${id}`;
    outStore.put({
      key: outboxKey(ownerUid, revJobId),
      ownerUid,
      jobId: revJobId,
      kind: 'send_revoke',
      chatId,
      msgId: id,
      pendingFor: recipients,
      ts: now,
      attempts: 0,
      createdAt: now,
      nextTryAt: now,
    } satisfies OutboxJob);
    revokedCount += 1;
  }

  if (existingChat && revokedCount > 0) {
    const msgs = (await reqToPromise(
      msgStore.index('by_chat').getAll([ownerUid, chatId])
    )) as LocalMessageRecord[];
    chatStore.put(recomputePreview(existingChat, msgs, ownerUid));
  }

  await txDone(tx);
  await emitMessages(ownerUid, chatId);
  await emitChats(ownerUid);
  return revokedCount;
}

export async function markLocalDeletedForMe(
  ownerUid: string,
  chatId: string,
  msgIds: string[]
): Promise<void> {
  if (!msgIds.length) return;
  const db = await openLocalDb();
  if (!db) return;
  const cKey = chatKey(ownerUid, chatId);

  const tx = db.transaction([STORE_MESSAGES, STORE_CHATS], 'readwrite');
  const msgStore = tx.objectStore(STORE_MESSAGES);
  const chatStore = tx.objectStore(STORE_CHATS);

  for (const id of msgIds) {
    const mKey = msgKey(ownerUid, chatId, id);
    const cur = (await reqToPromise(msgStore.get(mKey))) as LocalMessageRecord | undefined;
    if (cur) {
      msgStore.put({
        ...cur,
        text: undefined,
        stickerId: undefined,
        attachment: undefined,
        localDeleted: true,
        isReadByMe: true,
      });
    }
  }

  const existingChat = (await reqToPromise(chatStore.get(cKey))) as LocalChatRecord | undefined;
  if (existingChat) {
    const msgs = (await reqToPromise(
      msgStore.index('by_chat').getAll([ownerUid, chatId])
    )) as LocalMessageRecord[];
    chatStore.put(recomputePreview(existingChat, msgs, ownerUid));
  }

  await txDone(tx);
  await emitMessages(ownerUid, chatId);
  await emitChats(ownerUid);
}

export async function markLocalMessagesReadAndQueueReceipts(
  ownerUid: string,
  chatId: string,
  sendReadReceipts: boolean
): Promise<boolean> {
  const db = await openLocalDb();
  if (!db) return false;
  const cKey = chatKey(ownerUid, chatId);
  const now = Date.now();
  let changed = false;

  const tx = db.transaction([STORE_MESSAGES, STORE_CHATS, STORE_OUTBOX], 'readwrite');
  const msgStore = tx.objectStore(STORE_MESSAGES);
  const chatStore = tx.objectStore(STORE_CHATS);
  const outStore = tx.objectStore(STORE_OUTBOX);

  const msgs = (await reqToPromise(
    msgStore.index('by_chat').getAll([ownerUid, chatId])
  )) as LocalMessageRecord[];

  for (const m of msgs) {
    if (m.senderId === ownerUid || m.localDeleted || m.revoked || m.isReadByMe) continue;
    changed = true;
    msgStore.put({ ...m, isReadByMe: true });
    if (sendReadReceipts) {
      const readJobId = `rcpt:${m.id}:${ownerUid}:read`;
      outStore.put({
        key: outboxKey(ownerUid, readJobId),
        ownerUid,
        jobId: readJobId,
        kind: 'send_receipt',
        chatId,
        msgId: m.id,
        originalSenderId: m.senderId,
        receiptState: 'read',
        ts: now,
        attempts: 0,
        createdAt: now,
        nextTryAt: now,
      } satisfies OutboxJob);
    }
  }

  const existingChat = (await reqToPromise(chatStore.get(cKey))) as LocalChatRecord | undefined;
  if (existingChat) {
    const nextUnread = 0;
    if (changed || existingChat.unreadCount !== nextUnread) {
      chatStore.put({ ...existingChat, unreadCount: nextUnread, localUpdatedAt: now });
      changed = true;
    }
  }

  await txDone(tx);
  if (changed) {
    await emitMessages(ownerUid, chatId);
    await emitChats(ownerUid);
  }
  return changed;
}

export async function clearLocalChat(
  ownerUid: string,
  chatId: string,
  clearedAtMs: number
): Promise<void> {
  const db = await openLocalDb();
  if (!db) return;
  const cKey = chatKey(ownerUid, chatId);

  const tx = db.transaction([STORE_MESSAGES, STORE_CHATS], 'readwrite');
  const msgStore = tx.objectStore(STORE_MESSAGES);
  const chatStore = tx.objectStore(STORE_CHATS);

  const msgs = (await reqToPromise(
    msgStore.index('by_chat').getAll([ownerUid, chatId])
  )) as LocalMessageRecord[];
  for (const m of msgs) {
    if (!m.localDeleted && m.createdAt <= clearedAtMs) {
      msgStore.put({
        ...m,
        text: undefined,
        stickerId: undefined,
        attachment: undefined,
        localDeleted: true,
        isReadByMe: true,
      });
    }
  }

  const existingChat = (await reqToPromise(chatStore.get(cKey))) as LocalChatRecord | undefined;
  if (existingChat) {
    existingChat.clearedAtMs = Math.max(existingChat.clearedAtMs, clearedAtMs);
    existingChat.unreadCount = 0;
    existingChat.lastMessageText = '';
    existingChat.lastMessageTime = '';
    existingChat.lastMessageSenderId = '';
    existingChat.lastMessageId = '';
    existingChat.lastMessagePending = false;
    existingChat.localUpdatedAt = Date.now();
    chatStore.put(existingChat);
  }

  await txDone(tx);
  await emitMessages(ownerUid, chatId);
  await emitChats(ownerUid);
}

export async function deleteLocalChat(
  ownerUid: string,
  chatId: string,
  hiddenAtMs: number
): Promise<void> {
  const db = await openLocalDb();
  if (!db) return;
  const cKey = chatKey(ownerUid, chatId);

  const tx = db.transaction([STORE_MESSAGES, STORE_CHATS], 'readwrite');
  const msgStore = tx.objectStore(STORE_MESSAGES);
  const chatStore = tx.objectStore(STORE_CHATS);

  const msgs = (await reqToPromise(
    msgStore.index('by_chat').getAll([ownerUid, chatId])
  )) as LocalMessageRecord[];
  for (const m of msgs) {
    if (!m.localDeleted) {
      msgStore.put({
        ...m,
        text: undefined,
        stickerId: undefined,
        attachment: undefined,
        localDeleted: true,
        isReadByMe: true,
      });
    }
  }

  const existingChat = (await reqToPromise(chatStore.get(cKey))) as LocalChatRecord | undefined;
  if (existingChat) {
    existingChat.hidden = true;
    existingChat.hiddenAtMs = hiddenAtMs;
    existingChat.clearedAtMs = Math.max(existingChat.clearedAtMs, hiddenAtMs);
    existingChat.unreadCount = 0;
    existingChat.lastMessageText = '';
    existingChat.lastMessageTime = '';
    existingChat.lastMessageSenderId = '';
    existingChat.lastMessageId = '';
    existingChat.localUpdatedAt = Date.now();
    chatStore.put(existingChat);
  }

  await txDone(tx);
  await emitMessages(ownerUid, chatId);
  await emitChats(ownerUid);
}

// ---------------------------------------------------------------------------
// Outbox queue operations
// ---------------------------------------------------------------------------

export async function getPendingOutboxJobs(ownerUid: string): Promise<OutboxJob[]> {
  const db = await openLocalDb();
  if (!db) {
    return Array.from(memOutbox.values()).filter((j) => j.ownerUid === ownerUid);
  }
  const tx = db.transaction(STORE_OUTBOX, 'readonly');
  const list = (await reqToPromise(
    tx.objectStore(STORE_OUTBOX).index('by_owner').getAll(ownerUid)
  )) as OutboxJob[];
  await txDone(tx);
  return list.sort((a, b) => a.createdAt - b.createdAt);
}

export async function enqueueOutboxJob(job: OutboxJob): Promise<void> {
  const db = await openLocalDb();
  if (!db) {
    memOutbox.set(job.key, job);
    return;
  }
  const tx = db.transaction(STORE_OUTBOX, 'readwrite');
  tx.objectStore(STORE_OUTBOX).put(job);
  await txDone(tx);
}

export async function markAckSentLocally(
  ownerUid: string,
  chatId: string,
  msgId: string,
  state: 'delivered' | 'read',
  ts: number
): Promise<void> {
  const db = await openLocalDb();
  if (!db) return;
  const mKey = msgKey(ownerUid, chatId, msgId);
  const tx = db.transaction(STORE_MESSAGES, 'readwrite');
  const store = tx.objectStore(STORE_MESSAGES);
  const cur = (await reqToPromise(store.get(mKey))) as LocalMessageRecord | undefined;
  if (cur) {
    const deliveredBy = { ...cur.deliveredBy, [ownerUid]: cur.deliveredBy[ownerUid] || ts };
    const readBy = state === 'read' ? { ...cur.readBy, [ownerUid]: cur.readBy[ownerUid] || ts } : cur.readBy;
    store.put({ ...cur, deliveredBy, readBy });
  }
  await txDone(tx);
}

export async function removeOutboxJob(ownerUid: string, jobId: string): Promise<void> {
  const db = await openLocalDb();
  if (!db) {
    memOutbox.delete(outboxKey(ownerUid, jobId));
    return;
  }
  const tx = db.transaction(STORE_OUTBOX, 'readwrite');
  tx.objectStore(STORE_OUTBOX).delete(outboxKey(ownerUid, jobId));
  await txDone(tx);
}

export async function rescheduleOutboxJob(
  ownerUid: string,
  jobId: string,
  attempts: number,
  nextTryAt: number
): Promise<void> {
  const db = await openLocalDb();
  const k = outboxKey(ownerUid, jobId);
  if (!db) {
    const j = memOutbox.get(k);
    if (j) {
      j.attempts = attempts;
      j.nextTryAt = nextTryAt;
    }
    return;
  }
  const tx = db.transaction(STORE_OUTBOX, 'readwrite');
  const store = tx.objectStore(STORE_OUTBOX);
  const cur = (await reqToPromise(store.get(k))) as OutboxJob | undefined;
  if (cur) {
    cur.attempts = attempts;
    cur.nextTryAt = nextTryAt;
    store.put(cur);
  }
  await txDone(tx);
}

/**
 * Permanently erases a user's local IndexedDB records.
 * Call ONLY on permanent account deletion — NEVER on ordinary sign-out!
 */
export async function deleteOwnerLocalData(ownerUid: string): Promise<void> {
  if (!ownerUid) return;
  Array.from(memChats.keys()).forEach((k) => {
    if (k.startsWith(`${ownerUid}::`)) memChats.delete(k);
  });
  Array.from(memMessages.keys()).forEach((k) => {
    if (k.startsWith(`${ownerUid}::`)) memMessages.delete(k);
  });
  Array.from(memOutbox.keys()).forEach((k) => {
    if (k.startsWith(`${ownerUid}::`)) memOutbox.delete(k);
  });
  const db = await openLocalDb();
  if (!db) return;

  const tx = db.transaction([STORE_CHATS, STORE_MESSAGES, STORE_OUTBOX], 'readwrite');
  for (const storeName of [STORE_CHATS, STORE_MESSAGES, STORE_OUTBOX]) {
    const store = tx.objectStore(storeName);
    const keys = (await reqToPromise(store.index('by_owner').getAllKeys(ownerUid))) as IDBValidKey[];
    keys.forEach((k) => store.delete(k));
  }
  await txDone(tx);
  await emitChats(ownerUid);
}
