export type HomeTab = 'chats' | 'calls';

export type ScreenRoute =
  | { name: 'splash' }
  | { name: 'auth' }
  | { name: 'home' }
  | { name: 'chat'; chatId: string }
  | { name: 'call-details'; callId: string }
  | { name: 'settings' };

export type ThemeMode = 'light' | 'dark' | 'system';

export type FontSizeMode = 'small' | 'medium' | 'large';

export type MessageStatus = 'sending' | 'sent' | 'delivered' | 'read';

export type AttachmentKind = 'ppt' | 'pdf' | 'image' | 'video' | 'txt' | 'doc' | 'audio';

export interface MessageAttachment {
  kind: AttachmentKind;
  fileName: string;
  fileSize: string;
  mimeType?: string;
  /** Either an inline DataURL (<= 700KB free Firestore) or a Firebase Storage URL */
  url?: string;
  duration?: string;
}

export interface ReplyMeta {
  id: string;
  senderId: string;
  senderName: string;
  preview: string;
  kind?: 'text' | 'sticker' | 'image' | 'video' | 'audio' | 'txt' | 'file';
}

export interface ChatMessage {
  id: string;
  senderId: string;
  senderName?: string;
  text?: string;
  stickerId?: string;
  time: string;
  createdAt: number;
  status?: MessageStatus;
  attachment?: MessageAttachment;
  replyTo?: ReplyMeta;
  deletedFor?: string[];
}

export interface ParticipantProfile {
  uid: string;
  name: string;
  handle: string;
  email?: string;
  bio?: string;
  avatar?: string;
  online?: boolean;
  lastSeen?: string;
}

export interface ChatThread {
  id: string;
  /** Other participant UID for 1-on-1 chats */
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
  clearedAtMs?: number;
  peerTypingAt?: number;
  peerDeleted?: boolean;
  messages: ChatMessage[];
}

export type CallDirection = 'incoming' | 'outgoing' | 'missed';
export type CallType = 'voice' | 'video';

export interface CallRecord {
  id: string;
  contactId: string;
  contactName: string;
  contactHandle: string;
  avatar?: string;
  isGroup?: boolean;
  direction: CallDirection;
  type: CallType;
  dateLabel: string;
  timeLabel: string;
  timestamp: number;
  durationSec: number;
  networkLabel: string;
  qualityLabel: string;
  callerId?: string;
  calleeId?: string;
  status?: 'ringing' | 'connected' | 'ended' | 'declined' | 'missed';
}

export interface UserProfile {
  uid: string;
  name: string;
  email: string;
  username: string;
  bio: string;
  avatar: string;
  online?: boolean;
  emailVerified?: boolean;
  blockedIds?: string[];
}

export interface AppSettings {
  theme: ThemeMode;
  fontSize: FontSizeMode;
  chatWallpaper: boolean;
  messageSounds: boolean;
  vibration: boolean;
  callAlerts: boolean;
  readReceipts: boolean;
  lastSeenVisible: boolean;
  appLock: boolean;
  twoStep: boolean;
  autoDownloadWifi: boolean;
  language: string;
  simulatedReplies: boolean;
  backgroundService?: boolean;
}

export interface TextifyState {
  profile: UserProfile;
  chats: ChatThread[];
  calls: CallRecord[];
  welcomeDismissed: boolean;
  blockedContactIds: string[];
  settings: AppSettings;
}

export interface ActiveCallSession {
  callId: string;
  contactId: string;
  contactName: string;
  contactHandle: string;
  avatar?: string;
  type: CallType;
  direction: 'outgoing' | 'incoming';
  phase: 'ringing' | 'connected';
  elapsedSec: number;
  speaker: boolean;
  muted: boolean;
  cameraOn: boolean;
  minimized: boolean;
  participants: string[];
  screenSharing?: boolean;
  /** True when backed by live Firestore + WebRTC signaling */
  isLiveWebRtc: boolean;
}

export interface IncomingCallDoc {
  callId: string;
  callerId: string;
  callerName: string;
  callerHandle: string;
  callerAvatar?: string;
  calleeId: string;
  type: CallType;
  status: string;
  offer?: RTCSessionDescriptionInit;
}
