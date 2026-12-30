import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  Check,
  CheckCheck,
  CheckSquare,
  Clock,
  Copy,
  Eye,
  FileCode2,
  FileText,
  Image as ImageIcon,
  MapPin,
  Mic,
  MoreVertical,
  Paperclip,
  Phone,
  Play,
  Plus,
  Reply,
  SendHorizontal,
  Smile,
  Sticker,
  Trash2,
  UserRound,
  Video,
  X,
} from 'lucide-react';
import type { CallType, ChatMessage, ChatThread, FontSizeMode, MessageAttachment, ReplyMeta } from '../types';
import { getStickerById } from '../data/stickers';
import { Avatar } from '../components/Avatar';
import { EmojiStickerPicker } from '../components/EmojiStickerPicker';
import { MediaViewerModal, type MediaViewerTarget } from '../components/MediaViewerModal';
import { VoiceMessagePlayer } from '../components/VoiceMessagePlayer';
import { ChatWallpaperWaves } from '../components/TextifyLogo';
import { triggerHaptic } from '../services/imageUtils';
import { saveFileToDevice } from '../services/notifications';
import { formatDateDivider, formatDuration } from '../services/storage';

interface ChatScreenProps {
  myUid: string;
  chat: ChatThread;
  wallpaperEnabled: boolean;
  fontSize: FontSizeMode;
  readReceipts: boolean;
  onBack: () => void;
  onSendMessage: (chatId: string, text: string, replyTo?: ReplyMeta) => void | Promise<void>;
  onSendSticker: (chatId: string, stickerId: string, label: string, replyTo?: ReplyMeta) => void | Promise<void>;
  onSendFile: (chatId: string, file: File, duration?: string, replyTo?: ReplyMeta) => void | Promise<void>;
  onDeleteMessage: (chatId: string, messageId: string) => void | Promise<void>;
  onDeleteMessageForMe: (chatId: string, messageId: string) => void | Promise<void>;
  onDeleteMessages?: (chatId: string, messageIds: string[]) => void | Promise<void>;
  onDeleteMessagesForMe?: (chatId: string, messageIds: string[]) => void | Promise<void>;
  onClearChat: (chatId: string) => void | Promise<void>;
  onStartCall: (type: CallType) => void;
  onViewCallInfo: () => void;
  onViewProfile: () => void;
  onTypingChange?: (chatId: string, isTyping: boolean) => void;
  peerTyping?: boolean;
  onToast: (msg: string) => void;
  onRegisterBackHandler?: (handler: () => boolean) => () => void;
  hasMiniCallBar?: boolean;
}

export const ChatScreen: React.FC<ChatScreenProps> = ({
  myUid,
  chat,
  wallpaperEnabled,
  fontSize,
  readReceipts,
  onBack,
  onSendMessage,
  onSendSticker,
  onSendFile,
  onDeleteMessage,
  onDeleteMessageForMe,
  onDeleteMessages,
  onDeleteMessagesForMe,
  onClearChat,
  onStartCall,
  onViewCallInfo,
  onViewProfile,
  onTypingChange,
  peerTyping = false,
  onToast,
  onRegisterBackHandler,
  hasMiniCallBar = false,
}) => {
  const [draft, setDraft] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const [attachOpen, setAttachOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recordSec, setRecordSec] = useState(0);
  const [downloadedIds, setDownloadedIds] = useState<Record<string, 'loading' | 'done'>>({});
  const [selectedMsg, setSelectedMsg] = useState<ChatMessage | null>(null);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [viewerTarget, setViewerTarget] = useState<MediaViewerTarget | null>(null);
  const [replyTarget, setReplyTarget] = useState<ReplyMeta | null>(null);
  const [swipeState, setSwipeState] = useState<{ msgId: string; dx: number } | null>(null);
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);

  const buildReplyMeta = (msg: ChatMessage): ReplyMeta => {
    const isMe = msg.senderId === myUid || msg.senderId === 'me';
    const senderName = isMe ? 'You' : msg.senderName || chat.name;
    if (msg.stickerId) {
      return { id: msg.id, senderId: msg.senderId, senderName, preview: 'Sticker', kind: 'sticker' };
    }
    if (msg.attachment) {
      const k = msg.attachment.kind;
      const preview =
        k === 'image'
          ? `Photo · ${msg.attachment.fileName}`
          : k === 'video'
            ? `Video · ${msg.attachment.fileName}`
            : k === 'audio'
              ? `Voice note (${msg.attachment.duration || msg.attachment.fileSize})`
              : k === 'txt'
                ? `Text file · ${msg.attachment.fileName}`
                : msg.attachment.fileName;
      return {
        id: msg.id,
        senderId: msg.senderId,
        senderName,
        preview,
        kind: k === 'image' || k === 'video' || k === 'audio' || k === 'txt' ? k : 'file',
      };
    }
    return {
      id: msg.id,
      senderId: msg.senderId,
      senderName,
      preview: (msg.text || '').replace(/\s+/g, ' ').slice(0, 120),
      kind: 'text',
    };
  };

  const enterReplyMode = (msg: ChatMessage) => {
    setReplyTarget(buildReplyMeta(msg));
    window.requestAnimationFrame(() => {
      textareaRef.current?.focus({ preventScroll: true });
    });
  };

  const jumpToMessage = (msgId: string) => {
    const el = document.getElementById(`msg-row-${msgId}`);
    if (!el) {
      onToast('Original message is no longer on this device');
      return;
    }
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setHighlightedMsgId(msgId);
    window.setTimeout(() => {
      setHighlightedMsgId((cur) => (cur === msgId ? null : cur));
    }, 1400);
  };

  const toggleSelectedId = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const exitSelectMode = () => {
    setSelectMode(false);
    setSelectedIds([]);
    setConfirmBulkDelete(false);
  };

  const selectedMessagesList = chat.messages.filter((m) => selectedIds.includes(m.id));
  const allSelectedAreMine =
    selectedMessagesList.length > 0 &&
    selectedMessagesList.every((m) => m.senderId === myUid || m.senderId === 'me');

  const endRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const holdTimerRef = useRef<number | null>(null);
  const holdStartPosRef = useRef<{ x: number; y: number } | null>(null);
  const swipeTrackRef = useRef<{
    msg: ChatMessage;
    startX: number;
    startY: number;
    locked: 'none' | 'h' | 'v';
    dx: number;
    triggered: boolean;
  } | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const recordStartRef = useRef<number>(0);
  const lastTypingPingRef = useRef<number>(0);
  const typingIdleTimerRef = useRef<number | null>(null);
  const isTypingSentRef = useRef<boolean>(false);

  const stopTypingNow = () => {
    if (typingIdleTimerRef.current !== null) {
      window.clearTimeout(typingIdleTimerRef.current);
      typingIdleTimerRef.current = null;
    }
    if (isTypingSentRef.current) {
      isTypingSentRef.current = false;
      lastTypingPingRef.current = 0;
      onTypingChange?.(chat.id, false);
    }
  };

  useEffect(() => {
    return () => {
      if (typingIdleTimerRef.current !== null) {
        window.clearTimeout(typingIdleTimerRef.current);
      }
      if (isTypingSentRef.current) {
        onTypingChange?.(chat.id, false);
        isTypingSentRef.current = false;
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.onstop = null;
        mediaRecorderRef.current.stop();
      }
      mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, [chat.id]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [chat.messages.length]);

  useEffect(() => {
    if (!onRegisterBackHandler) return;
    return onRegisterBackHandler(() => {
      if (viewerTarget) {
        setViewerTarget(null);
        return true;
      }
      if (confirmBulkDelete) {
        setConfirmBulkDelete(false);
        return true;
      }
      if (selectMode) {
        exitSelectMode();
        return true;
      }
      if (selectedMsg) {
        setSelectedMsg(null);
        return true;
      }
      if (pickerOpen) {
        setPickerOpen(false);
        return true;
      }
      if (attachOpen) {
        setAttachOpen(false);
        return true;
      }
      if (menuOpen) {
        setMenuOpen(false);
        return true;
      }
      if (confirmClear) {
        setConfirmClear(false);
        return true;
      }
      return false;
    });
  }, [onRegisterBackHandler, viewerTarget, confirmBulkDelete, selectMode, selectedMsg, pickerOpen, attachOpen, menuOpen, confirmClear]);

  useEffect(() => {
    if (!recording) {
      setRecordSec(0);
      return;
    }
    const id = window.setInterval(() => setRecordSec((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [recording]);

  const textSizeClass =
    fontSize === 'small'
      ? 'text-[14px]'
      : fontSize === 'large'
        ? 'text-[16.5px]'
        : 'text-[15px]';

  const handleDraftChange = (value: string) => {
    setDraft(value);
    if (!onTypingChange || chat.peerDeleted) return;
    if (!value.trim()) {
      stopTypingNow();
      return;
    }
    const now = Date.now();
    if (!isTypingSentRef.current || now - lastTypingPingRef.current > 2200) {
      isTypingSentRef.current = true;
      lastTypingPingRef.current = now;
      onTypingChange(chat.id, true);
    }
    if (typingIdleTimerRef.current !== null) {
      window.clearTimeout(typingIdleTimerRef.current);
    }
    typingIdleTimerRef.current = window.setTimeout(() => {
      stopTypingNow();
    }, 3200);
  };

  const clearHoldTimer = () => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    holdStartPosRef.current = null;
  };

  const finishSwipe = () => {
    const tr = swipeTrackRef.current;
    swipeTrackRef.current = null;
    if (tr && tr.triggered && tr.dx >= 52) {
      enterReplyMode(tr.msg);
    }
    setSwipeState(null);
  };

  const makeHoldHandlers = (msg: ChatMessage) => ({
    onClick: selectMode
      ? (e: React.MouseEvent) => {
          e.stopPropagation();
          toggleSelectedId(msg.id);
        }
      : undefined,
    onPointerDown: (e: React.PointerEvent) => {
      if (selectMode) return;
      holdStartPosRef.current = { x: e.clientX, y: e.clientY };
      swipeTrackRef.current = chat.peerDeleted
        ? null
        : {
            msg,
            startX: e.clientX,
            startY: e.clientY,
            locked: 'none',
            dx: 0,
            triggered: false,
          };
      clearHoldTimer();
      holdStartPosRef.current = { x: e.clientX, y: e.clientY };
      holdTimerRef.current = window.setTimeout(() => {
        holdTimerRef.current = null;
        swipeTrackRef.current = null;
        setSwipeState(null);
        triggerHaptic(true, 30);
        setSelectedMsg(msg);
      }, 450);
    },
    onPointerMove: (e: React.PointerEvent) => {
      if (selectMode) return;
      const start = holdStartPosRef.current;
      if (start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 10) {
        clearHoldTimer();
      }
      const tr = swipeTrackRef.current;
      if (!tr || tr.msg.id !== msg.id) return;
      const rawDx = e.clientX - tr.startX;
      const rawDy = e.clientY - tr.startY;
      if (tr.locked === 'none') {
        if (Math.hypot(rawDx, rawDy) < 10) return;
        if (rawDx > 0 && Math.abs(rawDx) > Math.abs(rawDy) * 1.25) {
          tr.locked = 'h';
          clearHoldTimer();
        } else {
          tr.locked = 'v';
          return;
        }
      }
      if (tr.locked === 'h') {
        const clamped = Math.max(0, Math.min(72, rawDx));
        tr.dx = clamped;
        if (clamped >= 52 && !tr.triggered) {
          tr.triggered = true;
          triggerHaptic(true, 20);
        } else if (clamped < 48 && tr.triggered) {
          tr.triggered = false;
        }
        setSwipeState({ msgId: msg.id, dx: clamped });
      }
    },
    onPointerUp: () => {
      clearHoldTimer();
      finishSwipe();
    },
    onPointerCancel: () => {
      clearHoldTimer();
      swipeTrackRef.current = null;
      setSwipeState(null);
    },
    onContextMenu: (e: React.MouseEvent) => {
      e.preventDefault();
      clearHoldTimer();
      swipeTrackRef.current = null;
      setSwipeState(null);
      if (selectMode) {
        toggleSelectedId(msg.id);
      } else {
        setSelectedMsg(msg);
      }
    },
  });

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(116, Math.max(22, el.scrollHeight))}px`;
  }, [draft]);

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    const text = draft.replace(/\s+$/, '');
    if (!text.trim()) return;
    stopTypingNow();
    const activeReply = replyTarget ?? undefined;
    void onSendMessage(chat.id, text, activeReply);
    setDraft('');
    setReplyTarget(null);
    const el = textareaRef.current;
    if (el) {
      el.style.height = '22px';
      // Keep Android/iOS keyboard open after sending just like WhatsApp
      el.focus({ preventScroll: true });
      window.requestAnimationFrame(() => el.focus({ preventScroll: true }));
    }
  };

  const handleSaveAttachment = async (att: MessageAttachment, msgId?: string) => {
    if (!att.url) {
      onToast(`No file data available for ${att.fileName}`);
      return;
    }
    if (msgId) setDownloadedIds((prev) => ({ ...prev, [msgId]: 'loading' }));
    const res = await saveFileToDevice(att.fileName, att.mimeType, att.url);
    if (res.saved) {
      if (msgId) setDownloadedIds((prev) => ({ ...prev, [msgId]: 'done' }));
      onToast(`Saved to ${res.location}`);
    } else {
      if (msgId) {
        setDownloadedIds((prev) => {
          const next = { ...prev };
          delete next[msgId];
          return next;
        });
      }
      onToast(res.error || `Could not save ${att.fileName}`);
    }
  };

  const handleDownload = (msgId: string, att: MessageAttachment) => {
    void handleSaveAttachment(att, msgId);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setAttachOpen(false);
    const activeReply = replyTarget ?? undefined;
    setReplyTarget(null);
    void onSendFile(chat.id, file, undefined, activeReply);
  };

  const startVoiceRecording = async () => {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      onToast('Voice recording unavailable on this device.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      chunksRef.current = [];
      const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/mp4')
          ? 'audio/mp4'
          : '';
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      mediaRecorderRef.current = recorder;
      recordStartRef.current = Date.now();
      recorder.start();
      setRecording(true);
      setAttachOpen(false);
      setPickerOpen(false);
    } catch {
      onToast('Microphone permission denied.');
    }
  };

  const cancelVoiceRecording = () => {
    const rec = mediaRecorderRef.current;
    if (rec && rec.state !== 'inactive') {
      rec.onstop = null;
      rec.stop();
    }
    mediaRecorderRef.current = null;
    mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
    mediaStreamRef.current = null;
    chunksRef.current = [];
    setRecording(false);
  };

  const stopAndSendVoice = () => {
    const rec = mediaRecorderRef.current;
    const secs = Math.max(1, Math.round((Date.now() - recordStartRef.current) / 1000) || recordSec);
    setRecording(false);
    if (!rec || rec.state === 'inactive') {
      cancelVoiceRecording();
      return;
    }
    rec.onstop = () => {
      const mime = rec.mimeType || 'audio/webm';
      const ext = mime.includes('mp4') ? 'm4a' : 'webm';
      const blob = new Blob(chunksRef.current, { type: mime });
      mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
      mediaRecorderRef.current = null;
      chunksRef.current = [];
      if (blob.size < 200) {
        onToast('Recording was too short.');
        return;
      }
      const file = new File([blob], `Voice_${Date.now()}.${ext}`, { type: mime });
      const activeReply = replyTarget ?? undefined;
      setReplyTarget(null);
      void onSendFile(chat.id, file, formatDuration(secs), activeReply);
    };
    rec.stop();
  };

  const handleShareLocation = () => {
    setAttachOpen(false);
    if (!navigator.geolocation) {
      onToast('Location is unavailable on this device.');
      return;
    }
    onToast('Getting your location…');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const lat = pos.coords.latitude.toFixed(5);
        const lng = pos.coords.longitude.toFixed(5);
        void onSendMessage(chat.id, `My location: https://maps.google.com/?q=${lat},${lng}`);
      },
      () => onToast('Location permission denied.'),
      { timeout: 10000 }
    );
  };

  return (
    <div className="chat-enter relative flex w-full max-w-full min-w-0 flex-1 flex-col bg-[var(--bg-app)] overflow-hidden">
      {wallpaperEnabled && <ChatWallpaperWaves />}

      {/* Chat Header (or Multi-Select Action Bar) */}
      {selectMode ? (
        <header
          className={`relative z-20 ${
            hasMiniCallBar ? 'pt-2.5' : 'safe-top'
          } flex items-center gap-2 px-3 pb-2.5 border-b border-[var(--border-subtle)]/70 shrink-0`}
        >
          <div
            className="pointer-events-none absolute inset-0 bg-[var(--bg-peach)]/95 backdrop-blur-sm -z-10"
            aria-hidden="true"
          />
          <button
            type="button"
            onClick={exitSelectMode}
            className="w-10 h-10 rounded-full flex items-center justify-center text-[var(--ink-brand)] hover:bg-[var(--bg-peach-strong)] pressable shrink-0"
            aria-label="Cancel selection"
          >
            <X size={21} strokeWidth={2.4} />
          </button>
          <div className="min-w-0 flex-1 text-[16.5px] font-extrabold text-[var(--ink-brand)] tabular-nums">
            {selectedIds.length} selected
          </div>
          <button
            type="button"
            onClick={() => {
              if (selectedIds.length === chat.messages.length) {
                setSelectedIds([]);
              } else {
                setSelectedIds(chat.messages.map((m) => m.id));
              }
            }}
            className="rounded-full bg-[var(--bg-surface)] px-3 py-1.5 text-[12px] font-bold text-[var(--ink-brand)] pressable shrink-0"
          >
            {selectedIds.length === chat.messages.length ? 'None' : 'All'}
          </button>
          <button
            type="button"
            disabled={selectedIds.length === 0}
            onClick={() => setConfirmBulkDelete(true)}
            className="inline-flex h-10 items-center gap-1.5 rounded-full bg-[var(--danger)] px-3.5 text-[13px] font-bold text-white disabled:opacity-40 pressable shrink-0"
            aria-label="Delete selected messages"
          >
            <Trash2 size={16} />
            <span>Delete</span>
          </button>
        </header>
      ) : (
      <header
        className={`relative z-20 ${
          hasMiniCallBar ? 'pt-2.5' : 'safe-top'
        } flex items-center gap-2 px-2 pb-2.5 border-b border-[var(--border-subtle)]/70 shrink-0`}
      >
        <div
          className="pointer-events-none absolute inset-0 bg-[var(--bg-app)]/92 backdrop-blur-sm -z-10"
          aria-hidden="true"
        />
        <button
          type="button"
          onClick={onBack}
          className="w-10 h-10 rounded-full flex items-center justify-center text-[var(--ink-primary)] hover:bg-[var(--bg-peach)] pressable shrink-0"
          aria-label="Back to chats"
        >
          <ArrowLeft size={21} strokeWidth={2.2} />
        </button>

        <button
          type="button"
          onClick={onViewProfile}
          className="flex min-w-0 flex-1 items-center gap-2 rounded-xl py-1 pr-2 text-left hover:bg-[var(--bg-peach)]/55 pressable"
          aria-label={`View ${chat.name}'s profile`}
        >
          <Avatar
            src={chat.avatar}
            name={chat.name}
            size={40}
            isGroup={chat.isGroup}
            className="shrink-0"
          />

          <div className="min-w-0 flex-1 pl-0.5">
            <h2 className="text-[16px] font-bold tracking-[-0.01em] text-[var(--ink-primary)] truncate leading-tight">
              {chat.name}
            </h2>
            <div className="flex items-center gap-1.5 mt-0.5">
              {peerTyping && !chat.peerDeleted ? (
                <span className="inline-flex items-center gap-1 text-[12px] font-bold text-[var(--accent)]">
                  <span>typing</span>
                  <span className="inline-flex items-center gap-[2px]" aria-hidden="true">
                    <span className="typing-dot h-1 w-1 rounded-full bg-[var(--accent)]" />
                    <span className="typing-dot h-1 w-1 rounded-full bg-[var(--accent)]" style={{ animationDelay: '0.15s' }} />
                    <span className="typing-dot h-1 w-1 rounded-full bg-[var(--accent)]" style={{ animationDelay: '0.3s' }} />
                  </span>
                </span>
              ) : (
                <>
                  {chat.online && !chat.isGroup && (
                    <span
                      className="inline-block w-2 h-2 rounded-full bg-[var(--online)]"
                      aria-hidden="true"
                    />
                  )}
                  <span className="text-[12px] font-medium text-[var(--ink-secondary)] truncate">
                    {chat.isGroup ? chat.lastSeen : chat.online ? 'Online' : chat.lastSeen}
                  </span>
                </>
              )}
            </div>
          </div>
        </button>

        <button
          type="button"
          disabled={Boolean(chat.peerDeleted)}
          onClick={() => {
            if (chat.isGroup) {
              onToast('Group calls coming soon — open a member profile to call 1-on-1.');
              return;
            }
            onStartCall('voice');
          }}
          className="w-10 h-10 rounded-full flex items-center justify-center text-[var(--ink-primary)] hover:bg-[var(--bg-peach)] disabled:opacity-35 pressable shrink-0"
          aria-label={`Voice call ${chat.name}`}
        >
          <Phone size={19} strokeWidth={2} />
        </button>

        <button
          type="button"
          disabled={Boolean(chat.peerDeleted)}
          onClick={() => {
            if (chat.isGroup) {
              onToast('Group calls coming soon — open a member profile to call 1-on-1.');
              return;
            }
            onStartCall('video');
          }}
          className="w-10 h-10 rounded-full flex items-center justify-center text-[var(--ink-primary)] hover:bg-[var(--bg-peach)] disabled:opacity-35 pressable shrink-0"
          aria-label={`Video call ${chat.name}`}
        >
          <Video size={20} strokeWidth={2} />
        </button>

        <div className="relative shrink-0">
          <button
            type="button"
            onClick={() => {
              setPickerOpen(false);
              setAttachOpen(false);
              setMenuOpen((v) => !v);
            }}
            className="w-9 h-10 rounded-full flex items-center justify-center text-[var(--ink-primary)] hover:bg-[var(--bg-peach)] pressable"
            aria-label="Chat options"
            aria-expanded={menuOpen}
          >
            <MoreVertical size={19} strokeWidth={2} />
          </button>
        </div>
      </header>
      )}

      {/* Root-level click-outside backdrop & dropdown menu (never clipped by header) */}
      {menuOpen && (
        <>
          <div
            className="absolute inset-0 z-[35]"
            onClick={() => setMenuOpen(false)}
            aria-hidden="true"
          />
          <div
            role="menu"
            style={{
              top: hasMiniCallBar
                ? '54px'
                : 'calc(max(10px, env(safe-area-inset-top)) + 48px)',
            }}
            className="menu-pop absolute right-2 z-[40] w-44 rounded-2xl bg-[var(--bg-surface)] py-1.5 shadow-[0_12px_32px_rgba(80,27,0,0.16)] ring-1 ring-[var(--border-subtle)]"
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                onViewProfile();
              }}
              className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-[13.5px] font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-peach)]"
            >
              <UserRound size={15} />
              <span>View profile</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                onViewCallInfo();
              }}
              className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-[13.5px] font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-peach)]"
            >
              <Phone size={15} />
              <span>Call info</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                setConfirmClear(true);
              }}
              className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-[13.5px] font-medium text-[var(--danger)] hover:bg-[var(--bg-danger-soft)]"
            >
              <Trash2 size={15} />
              <span>Clear chat</span>
            </button>
          </div>
        </>
      )}

      {/* Clear Chat Confirmation Bar + click-outside dismissal */}
      {confirmClear && (
        <>
          <div
            className="absolute inset-0 z-[24]"
            onClick={() => setConfirmClear(false)}
            aria-hidden="true"
          />
          <div className="relative z-[26] flex items-center justify-between gap-2 px-4 py-2.5 bg-[var(--bg-danger-soft)] border-b border-[var(--border-subtle)]">
          <span className="text-[12.5px] font-bold text-[var(--danger)]">
            Clear all messages for you? (Friend keeps their copy)
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setConfirmClear(false)}
              className="rounded-full bg-[var(--bg-surface)] px-3 py-1 text-[12px] font-bold text-[var(--ink-primary)]"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                setConfirmClear(false);
                void onClearChat(chat.id);
              }}
              className="rounded-full bg-[var(--danger)] px-3 py-1 text-[12px] font-bold text-white"
            >
              Clear
            </button>
          </div>
        </div>
        </>
      )}

      {/* Selected Message Action Strip removed — replaced by WhatsApp-style hold bottom sheet below */}

      {/* Messages List */}
      <main className="textify-scroll relative z-10 flex-1 px-3.5 py-3 flex flex-col gap-2">
        {chat.messages.length === 0 && (
          <div className="my-auto text-center py-10">
            <p className="text-[14px] font-semibold text-[var(--ink-secondary)]">
              No messages yet
            </p>
            <p className="text-[12.5px] text-[var(--ink-muted)] mt-1">
              Send a message, sticker, voice note, or file to {chat.name}.
            </p>
          </div>
        )}

        {chat.messages.map((msg, idx) => {
          const isMe = msg.senderId === myUid || msg.senderId === 'me';
          const isChecked = selectedIds.includes(msg.id);
          const isSelected = selectedMsg?.id === msg.id || (selectMode && isChecked);
          const checkboxEl = selectMode ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                toggleSelectedId(msg.id);
              }}
              aria-label={isChecked ? 'Deselect message' : 'Select message'}
              className={`mr-2 mt-1 flex h-6 w-6 shrink-0 items-center justify-center rounded-full transition-colors ${
                isChecked
                  ? 'bg-[var(--accent)] text-white shadow-xs'
                  : 'border-2 border-[var(--border-input)] bg-[var(--bg-surface)]'
              }`}
            >
              {isChecked && <Check size={14} strokeWidth={3} />}
            </button>
          ) : null;
          const dlState = downloadedIds[msg.id];
          const sticker = msg.stickerId ? getStickerById(msg.stickerId) : undefined;
          const dayLabel = formatDateDivider(msg.createdAt);
          const prevDayLabel = idx > 0 ? formatDateDivider(chat.messages[idx - 1].createdAt) : null;
          const showDivider = dayLabel !== prevDayLabel;
          const tickEl = isMe ? (
            msg.status === 'sending' ? (
              <Clock size={12} strokeWidth={2.2} className="text-[var(--ink-muted)]" aria-label="Sending" />
            ) : msg.status === 'sent' ? (
              <Check size={14} strokeWidth={2.2} className="text-[var(--ink-muted)]" aria-label="Sent" />
            ) : msg.status === 'read' && readReceipts ? (
              <CheckCheck size={15} strokeWidth={2.2} className="text-[var(--accent-tick)]" aria-label="Seen" />
            ) : (
              <CheckCheck size={15} strokeWidth={2.2} className="text-[var(--ink-muted)]" aria-label="Delivered" />
            )
          ) : null;

          const swipeDx = swipeState?.msgId === msg.id ? swipeState.dx : 0;
          const isHighlighted = highlightedMsgId === msg.id;
          const swipeIconEl = swipeDx > 6 ? (
            <div
              className="pointer-events-none flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--bg-peach)] text-[var(--accent)] shadow-xs transition-transform"
              style={{
                opacity: Math.min(1, swipeDx / 44),
                transform: `scale(${swipeDx >= 52 ? 1.15 : 0.78 + (swipeDx / 52) * 0.28})`,
                marginRight: isMe ? 8 : 0,
                marginLeft: isMe ? 0 : 8,
              }}
              aria-hidden="true"
            >
              <Reply size={16} strokeWidth={2.5} />
            </div>
          ) : null;
          const replyQuoteEl = msg.replyTo ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                jumpToMessage(msg.replyTo!.id);
              }}
              className={`mb-1.5 flex w-full min-w-0 flex-col items-start rounded-xl border-l-[3px] border-[var(--accent)] px-2.5 py-1.5 text-left ${
                isMe ? 'bg-black/[0.06]' : 'bg-[var(--bg-card)]/90'
              }`}
            >
              <span className="max-w-full truncate text-[11px] font-extrabold text-[var(--accent)]">
                {msg.replyTo.senderName}
              </span>
              <span className="max-w-full truncate text-[12px] font-medium text-[var(--ink-secondary)]">
                {msg.replyTo.preview}
              </span>
            </button>
          ) : null;

          if (sticker) {
            return (
              <React.Fragment key={msg.id}>
                {showDivider && (
                  <div className="flex justify-center my-1">
                    <span className="rounded-full bg-[var(--bg-pill)] px-4 py-1 text-[12px] font-semibold text-[var(--ink-secondary)]">
                      {dayLabel}
                    </span>
                  </div>
                )}
                <div
                  id={`msg-row-${msg.id}`}
                  onClick={selectMode ? () => toggleSelectedId(msg.id) : undefined}
                  className={`relative flex items-center touch-pan-y ${isMe ? 'justify-end msg-out' : 'justify-start msg-in'} ${
                    selectMode ? 'cursor-pointer rounded-2xl px-1 py-0.5 ' + (isChecked ? 'bg-[var(--bg-peach)]/55' : '') : ''
                  } ${isHighlighted ? 'rounded-2xl bg-[var(--bg-peach)]/75 transition-colors' : ''}`}
                >
                  {selectMode && <div className="mr-auto">{checkboxEl}</div>}
                  {!isMe && swipeIconEl}
                  <div
                    {...makeHoldHandlers(msg)}
                    style={{
                      transform: swipeDx ? `translateX(${swipeDx}px)` : undefined,
                      transition: swipeDx ? 'none' : 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)',
                    }}
                    className={`flex flex-col items-end rounded-2xl p-1 select-none ${
                      isSelected ? 'ring-2 ring-[var(--accent)]' : ''
                    }`}
                  >
                    {replyQuoteEl}
                    <div
                      className="w-[120px] h-[120px] drop-shadow-sm"
                      aria-label={`Sticker: ${sticker.label}`}
                      dangerouslySetInnerHTML={{ __html: sticker.svg }}
                    />
                    <span className="mt-0.5 inline-flex items-center gap-1 rounded-full bg-[var(--bg-pill)]/85 px-2 py-0.5 text-[10.5px] font-medium text-[var(--ink-secondary)] tabular-nums">
                      {msg.time}
                      {tickEl}
                    </span>
                  </div>
                  {isMe && swipeIconEl}
                </div>
              </React.Fragment>
            );
          }

          return (
            <React.Fragment key={msg.id}>
              {showDivider && (
                <div className="flex justify-center my-1">
                  <span className="rounded-full bg-[var(--bg-pill)] px-4 py-1 text-[12px] font-semibold text-[var(--ink-secondary)]">
                    {dayLabel}
                  </span>
                </div>
              )}
              <div
                id={`msg-row-${msg.id}`}
                onClick={selectMode ? () => toggleSelectedId(msg.id) : undefined}
                className={`relative flex items-center touch-pan-y ${isMe ? 'justify-end msg-out' : 'justify-start msg-in'} ${
                  selectMode ? 'cursor-pointer rounded-2xl px-1 py-0.5 ' + (isChecked ? 'bg-[var(--bg-peach)]/55' : '') : ''
                } ${isHighlighted ? 'rounded-2xl bg-[var(--bg-peach)]/75 transition-colors' : ''}`}
              >
                {selectMode && <div className={isMe ? 'mr-auto' : ''}>{checkboxEl}</div>}
                {!isMe && swipeIconEl}
                <div
                  {...makeHoldHandlers(msg)}
                  style={{
                    transform: swipeDx ? `translateX(${swipeDx}px)` : undefined,
                    transition: swipeDx ? 'none' : 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)',
                  }}
                  className={`max-w-[84%] rounded-[20px] shadow-[var(--shadow-bubble)] transition-shadow select-none ${
                    isMe
                      ? 'bg-[var(--bg-bubble-out)] rounded-tr-[6px]'
                      : 'bg-[var(--bg-bubble-in)] rounded-tl-[6px]'
                  } ${isSelected ? 'ring-2 ring-[var(--accent)]' : ''} ${
                    msg.attachment ? 'p-3 min-w-[240px]' : 'px-3.5 py-2.5'
                  }`}
                >
                  {chat.isGroup && !isMe && msg.senderName && (
                    <div className="text-[12px] font-bold text-[var(--accent)] mb-0.5">
                      {msg.senderName}
                    </div>
                  )}

                  {replyQuoteEl}

                  {msg.attachment ? (
                    <div>
                      {msg.attachment.kind === 'image' && msg.attachment.url && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setViewerTarget({ attachment: msg.attachment! });
                          }}
                          className="relative mb-2 block w-full overflow-hidden rounded-xl focus:outline-none"
                          aria-label={`View photo ${msg.attachment.fileName}`}
                        >
                          <img
                            src={msg.attachment.url}
                            alt={msg.attachment.fileName}
                            className="max-h-[240px] w-full rounded-xl object-cover"
                          />
                        </button>
                      )}
                      {msg.attachment.kind === 'video' && msg.attachment.url && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setViewerTarget({ attachment: msg.attachment! });
                          }}
                          className="relative mb-2 block w-full overflow-hidden rounded-xl bg-black focus:outline-none"
                          aria-label={`Play video ${msg.attachment.fileName}`}
                        >
                          <video
                            src={msg.attachment.url}
                            preload="metadata"
                            muted
                            playsInline
                            className="max-h-[220px] w-full rounded-xl object-cover opacity-90"
                          />
                          <span className="absolute inset-0 flex items-center justify-center">
                            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-black/60 text-white shadow-lg ring-2 ring-white/50">
                              <Play size={22} className="ml-0.5" fill="currentColor" />
                            </span>
                          </span>
                        </button>
                      )}
                      {msg.attachment.kind === 'audio' && msg.attachment.url ? (
                        <VoiceMessagePlayer
                          msgId={msg.id}
                          src={msg.attachment.url}
                          durationLabel={msg.attachment.duration}
                          isMe={isMe}
                        />
                      ) : (
                        <div className="flex items-center gap-2.5">
                          <div className="flex h-12 w-10 shrink-0 flex-col items-center justify-center rounded-lg bg-[#E95B2A] text-white shadow-xs">
                            {msg.attachment.kind === 'txt' ? (
                              <FileCode2 size={14} strokeWidth={2.2} className="-mb-0.5 opacity-90" />
                            ) : (
                              <FileText size={14} strokeWidth={2.2} className="-mb-0.5 opacity-90" />
                            )}
                            <span className="text-[9px] font-extrabold uppercase tracking-wider">
                              {msg.attachment.kind === 'ppt'
                                ? 'PPT'
                                : msg.attachment.kind === 'pdf'
                                  ? 'PDF'
                                  : msg.attachment.kind === 'image'
                                    ? 'IMG'
                                    : msg.attachment.kind === 'video'
                                      ? 'VID'
                                      : msg.attachment.kind === 'txt'
                                        ? 'TXT'
                                        : msg.attachment.kind === 'audio'
                                          ? 'AUD'
                                          : 'FILE'}
                            </span>
                          </div>

                          <div
                            onClick={
                              msg.attachment.url &&
                              (msg.attachment.kind === 'image' ||
                                msg.attachment.kind === 'video' ||
                                msg.attachment.kind === 'txt')
                                ? (e) => {
                                    e.stopPropagation();
                                    setViewerTarget({ attachment: msg.attachment! });
                                  }
                                : undefined
                            }
                            className={`min-w-0 flex-1 ${
                              msg.attachment.url &&
                              (msg.attachment.kind === 'image' ||
                                msg.attachment.kind === 'video' ||
                                msg.attachment.kind === 'txt')
                                ? 'cursor-pointer'
                                : ''
                            }`}
                          >
                            <div className="text-[14px] font-bold text-[var(--ink-primary)] truncate">
                              {msg.attachment.fileName}
                            </div>
                            <div className="text-[12px] font-medium text-[var(--ink-secondary)] mt-0.5 tabular-nums">
                              {msg.attachment.fileSize}
                              {msg.attachment.kind === 'txt' ? ' · Tap to read' : ''}
                            </div>
                          </div>

                          {msg.attachment.url &&
                            (msg.attachment.kind === 'image' ||
                              msg.attachment.kind === 'video' ||
                              msg.attachment.kind === 'txt') && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setViewerTarget({ attachment: msg.attachment! });
                                }}
                                className="w-9 h-9 rounded-full bg-[var(--bg-surface)] text-[var(--ink-brand)] flex items-center justify-center shadow-xs hover:bg-[var(--bg-peach)] pressable shrink-0"
                                aria-label={`View ${msg.attachment.fileName}`}
                              >
                                <Eye size={16} strokeWidth={2.2} />
                              </button>
                            )}

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDownload(msg.id, msg.attachment!);
                            }}
                            className="w-9 h-9 rounded-full bg-[var(--bg-surface)] text-[var(--ink-primary)] flex items-center justify-center shadow-xs hover:bg-[var(--bg-peach)] pressable shrink-0"
                            aria-label={`Download ${msg.attachment.fileName}`}
                          >
                            {dlState === 'done' ? (
                              <Check size={16} className="text-[var(--online)]" strokeWidth={2.5} />
                            ) : dlState === 'loading' ? (
                              <span className="w-4 h-4 rounded-full border-2 border-[var(--accent)] border-t-transparent animate-spin" />
                            ) : (
                              <ArrowDown size={16} strokeWidth={2.2} />
                            )}
                          </button>
                        </div>
                      )}

                      <div className="mt-1.5 flex items-center justify-end gap-1">
                        <span className="text-[11px] font-medium text-[var(--ink-muted)] tabular-nums">
                          {msg.time}
                        </span>
                        {tickEl}
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-end gap-2 flex-wrap justify-end">
                      <p
                        className={`${textSizeClass} leading-[1.42] text-[var(--ink-primary)] whitespace-pre-wrap break-words flex-1 min-w-[40px]`}
                      >
                        {msg.text?.startsWith('My location: https://') ? (
                          <a
                            href={msg.text.replace('My location: ', '')}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(e) => e.stopPropagation()}
                            className="underline text-[var(--ink-brand)] font-semibold"
                          >
                            Shared location (open map)
                          </a>
                        ) : (
                          msg.text
                        )}
                      </p>
                      <span className="inline-flex items-center gap-1 shrink-0 translate-y-[2px]">
                        <span className="text-[11px] font-medium text-[var(--ink-muted)] tabular-nums">
                          {msg.time}
                        </span>
                        {tickEl}
                      </span>
                    </div>
                  )}
                </div>
                {isMe && swipeIconEl}
              </div>
            </React.Fragment>
          );
        })}

        <div ref={endRef} className="h-1" />
      </main>

      {/* Tap anywhere outside Emoji/Sticker picker or Attach tray to close it immediately */}
      {(pickerOpen || attachOpen) && (
        <div
          className="absolute inset-0 z-[25]"
          onClick={() => {
            setPickerOpen(false);
            setAttachOpen(false);
          }}
          aria-hidden="true"
        />
      )}

      {/* Composer + Trays wrapped above click-outside backdrop */}
      <div className="relative z-30 shrink-0">
      {/* Emoji / Stickers / Custom Emoji Packs Picker */}
      {pickerOpen && (
        <EmojiStickerPicker
          onInsertEmoji={(em) => handleDraftChange(draft + em)}
          onSendSticker={(id, label) => {
            const activeReply = replyTarget ?? undefined;
            setReplyTarget(null);
            void onSendSticker(chat.id, id, label, activeReply);
            setPickerOpen(false);
          }}
          onSendCustomImage={(file) => {
            const activeReply = replyTarget ?? undefined;
            setReplyTarget(null);
            void onSendFile(chat.id, file, undefined, activeReply);
            setPickerOpen(false);
          }}
          onToast={onToast}
        />
      )}

      {/* Attach Action Tray */}
      {attachOpen && (
        <div className="tray-rise relative z-20 mx-3 mb-2 grid grid-cols-4 gap-2 rounded-2xl bg-[var(--bg-surface)] p-3 shadow-[0_12px_32px_rgba(80,27,0,0.12)] ring-1 ring-[var(--border-subtle)]">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex flex-col items-center gap-1.5 rounded-xl py-2.5 hover:bg-[var(--bg-peach)] pressable"
          >
            <span className="w-10 h-10 rounded-xl bg-[var(--bg-peach)] text-[var(--ink-brand)] flex items-center justify-center">
              <FileText size={18} />
            </span>
            <span className="text-[11.5px] font-semibold text-[var(--ink-secondary)]">File</span>
          </button>

          <button
            type="button"
            onClick={() => imageInputRef.current?.click()}
            className="flex flex-col items-center gap-1.5 rounded-xl py-2.5 hover:bg-[var(--bg-peach)] pressable"
          >
            <span className="w-10 h-10 rounded-xl bg-[var(--bg-peach)] text-[var(--ink-brand)] flex items-center justify-center">
              <ImageIcon size={18} />
            </span>
            <span className="text-[11.5px] font-semibold text-[var(--ink-secondary)]">Media</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setAttachOpen(false);
              setPickerOpen(true);
            }}
            className="flex flex-col items-center gap-1.5 rounded-xl py-2.5 hover:bg-[var(--bg-peach)] pressable"
          >
            <span className="w-10 h-10 rounded-xl bg-[var(--bg-peach)] text-[var(--ink-brand)] flex items-center justify-center">
              <Sticker size={18} />
            </span>
            <span className="text-[11.5px] font-semibold text-[var(--ink-secondary)]">Sticker</span>
          </button>

          <button
            type="button"
            onClick={handleShareLocation}
            className="flex flex-col items-center gap-1.5 rounded-xl py-2.5 hover:bg-[var(--bg-peach)] pressable"
          >
            <span className="w-10 h-10 rounded-xl bg-[var(--bg-peach)] text-[var(--ink-brand)] flex items-center justify-center">
              <MapPin size={18} />
            </span>
            <span className="text-[11.5px] font-semibold text-[var(--ink-secondary)]">Location</span>
          </button>
        </div>
      )}

      <input
        ref={fileInputRef}
        type="file"
        onChange={handleFileChange}
        className="hidden"
        aria-hidden="true"
      />
      <input
        ref={imageInputRef}
        type="file"
        accept="image/*,video/*"
        onChange={handleFileChange}
        className="hidden"
        aria-hidden="true"
      />

      {/* Reply Mode Preview Bar (swipe or hold another message to change, tap X to remove) */}
      {replyTarget && !chat.peerDeleted && (
        <div className="relative z-20 flex items-center gap-2.5 border-t border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 px-3 py-2">
          <div className="min-w-0 flex-1 rounded-xl border-l-[3px] border-[var(--accent)] bg-[var(--bg-card)] px-3 py-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-[11.5px] font-extrabold text-[var(--accent)]">
                Replying to {replyTarget.senderName}
              </span>
              <span className="shrink-0 text-[10px] font-semibold text-[var(--ink-muted)]">
                Swipe another to change
              </span>
            </div>
            <div className="truncate text-[12.5px] font-medium text-[var(--ink-secondary)]">
              {replyTarget.preview}
            </div>
          </div>
          <button
            type="button"
            onPointerDown={(e) => e.preventDefault()}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => setReplyTarget(null)}
            aria-label="Remove reply"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--bg-peach)] text-[var(--ink-brand)] pressable"
          >
            <X size={16} strokeWidth={2.5} />
          </button>
        </div>
      )}

      {/* Bottom Composer Bar (or Deleted Account Notice) */}
      {chat.peerDeleted ? (
        <div className="relative z-20 safe-bottom px-4 pt-3 pb-3 bg-[var(--bg-danger-soft)] border-t border-[var(--border-subtle)] text-center shrink-0">
          <p className="text-[13px] font-bold text-[var(--danger)]">
            This account has been deleted. You can no longer send messages or calls.
          </p>
        </div>
      ) : (
      <form
        onSubmit={handleSubmit}
        className="relative z-20 safe-bottom w-full max-w-full min-w-0 overflow-hidden px-2 sm:px-3 pt-2 flex items-center gap-1.5 sm:gap-2 bg-[var(--bg-app)]/92 backdrop-blur-sm shrink-0"
      >
        <button
          type="button"
          onClick={() => {
            setAttachOpen((v) => !v);
            setPickerOpen(false);
          }}
          className="h-10 w-10 sm:h-11 sm:w-11 rounded-full bg-[var(--bg-peach)] text-[var(--accent)] flex items-center justify-center shrink-0 hover:bg-[var(--bg-peach-strong)] pressable"
          aria-label="Add attachment"
        >
          {attachOpen ? <X size={20} strokeWidth={2.4} /> : <Plus size={22} strokeWidth={2.4} />}
        </button>

        {/* Always keep textarea mounted so Android/iOS keyboard NEVER collapses on Send or Voice Note! */}
        <div
          className={`relative flex min-h-[42px] sm:min-h-[44px] min-w-0 flex-1 overflow-hidden items-end gap-1 rounded-[24px] bg-[var(--bg-surface)] pl-3.5 pr-1.5 py-[5px] sm:py-1.5 ring-1 shadow-[var(--shadow-soft)] ${
            recording ? 'ring-[var(--accent)]' : 'ring-[var(--border-input)] focus-within:ring-[var(--accent)]'
          }`}
        >
          <div
            className={`flex min-h-[32px] min-w-0 flex-1 items-center ${
              recording ? 'opacity-0 pointer-events-none' : ''
            }`}
          >
            <textarea
              ref={textareaRef}
              name="message"
              rows={1}
              inputMode="text"
              enterKeyHint="enter"
              autoCorrect="on"
              autoCapitalize="sentences"
              autoComplete="on"
              spellCheck={true}
              value={draft}
              onChange={(e) => handleDraftChange(e.target.value)}
              onKeyDown={(e) => {
                // Plain Enter inserts a new line; Ctrl/Cmd+Enter sends (desktop convenience)
                if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                  e.preventDefault();
                  handleSubmit();
                }
              }}
              onFocus={() => {
                setPickerOpen(false);
                setAttachOpen(false);
              }}
              onBlur={stopTypingNow}
              placeholder="Message…"
              className="block w-full min-w-0 resize-none bg-transparent text-[15px] leading-[22px] max-h-[116px] overflow-y-auto text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] outline-none py-0 m-0"
            />
          </div>

          {!recording && (
            <>
              <button
                type="button"
                onPointerDown={(e) => e.preventDefault()}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  setPickerOpen((v) => !v);
                  setAttachOpen(false);
                }}
                className="w-8 h-8 self-end rounded-full flex items-center justify-center text-[var(--ink-secondary)] hover:text-[var(--ink-brand)] hover:bg-[var(--bg-peach)] shrink-0 pressable"
                aria-label="Open emojis, stickers and packs"
              >
                <Smile size={20} strokeWidth={1.9} />
              </button>
              <button
                type="button"
                onPointerDown={(e) => e.preventDefault()}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => fileInputRef.current?.click()}
                className="w-8 h-8 self-end rounded-full flex items-center justify-center text-[var(--ink-secondary)] hover:text-[var(--ink-brand)] hover:bg-[var(--bg-peach)] shrink-0 pressable"
                aria-label="Attach a file"
              >
                <Paperclip size={19} strokeWidth={1.9} />
              </button>
            </>
          )}

          {recording && (
            <div className="absolute inset-0 flex items-center gap-2 bg-[var(--bg-surface)] px-3.5 rounded-[24px]">
              <span className="w-2.5 h-2.5 shrink-0 rounded-full bg-[var(--call-end)] animate-pulse" />
              <span className="text-[13px] sm:text-[14px] shrink-0 font-semibold text-[var(--ink-primary)] tabular-nums">
                0:{String(recordSec).padStart(2, '0')}
              </span>
              <div className="flex min-w-0 items-center gap-1 flex-1 justify-center overflow-hidden">
                {[0, 0.15, 0.3, 0.1, 0.25, 0.4, 0.2].map((d, i) => (
                  <span
                    key={i}
                    className="voice-bar w-[3px] h-4 rounded-full bg-[var(--accent)] shrink-0"
                    style={{ animationDelay: `${d}s` }}
                  />
                ))}
              </div>
              <button
                type="button"
                onPointerDown={(e) => e.preventDefault()}
                onMouseDown={(e) => e.preventDefault()}
                onClick={cancelVoiceRecording}
                className="text-[12.5px] shrink-0 font-bold text-[var(--danger)] px-1"
              >
                Cancel
              </button>
            </div>
          )}
        </div>

        {draft.trim() ? (
          <button
            key="send"
            type="submit"
            onPointerDown={(e) => e.preventDefault()}
            onMouseDown={(e) => e.preventDefault()}
            className="badge-pop h-10 w-10 sm:h-11 sm:w-11 rounded-full bg-[var(--accent)] text-white flex items-center justify-center shrink-0 shadow-[var(--shadow-fab)] hover:bg-[var(--accent-hover)] pressable"
            aria-label="Send message"
          >
            <SendHorizontal size={19} strokeWidth={2.2} />
          </button>
        ) : recording ? (
          <button
            key="rec-send"
            type="button"
            onPointerDown={(e) => e.preventDefault()}
            onMouseDown={(e) => e.preventDefault()}
            onClick={stopAndSendVoice}
            className="badge-pop h-10 w-10 sm:h-11 sm:w-11 rounded-full bg-[var(--accent)] text-white flex items-center justify-center shrink-0 shadow-[var(--shadow-fab)] hover:bg-[var(--accent-hover)] pressable"
            aria-label="Send voice note"
          >
            <SendHorizontal size={19} strokeWidth={2.2} />
          </button>
        ) : (
          <button
            key="mic"
            type="button"
            onPointerDown={(e) => e.preventDefault()}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => void startVoiceRecording()}
            className="badge-pop h-10 w-10 sm:h-11 sm:w-11 rounded-full bg-[var(--accent)] text-white flex items-center justify-center shrink-0 shadow-[var(--shadow-fab)] hover:bg-[var(--accent-hover)] pressable"
            aria-label="Record voice message"
          >
            <Mic size={20} strokeWidth={2.2} />
          </button>
        )}
      </form>
      )}
      </div>

      {/* WhatsApp-style Hold Message Action Sheet (Delete for me vs. Delete for everyone) */}
      {selectedMsg && (() => {
        const selectedIsMe = selectedMsg.senderId === myUid || selectedMsg.senderId === 'me';
        return (
        <div
          className="sheet-backdrop absolute inset-0 z-50 flex items-end justify-center bg-black/35 backdrop-blur-[2px]"
          onClick={() => setSelectedMsg(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="sheet-up w-full rounded-t-[28px] bg-[var(--bg-app)] p-5 shadow-2xl safe-bottom space-y-2.5"
          >
            <div className="rounded-2xl bg-[var(--bg-card)] px-4 py-3 text-[13.5px] text-[var(--ink-secondary)] line-clamp-2 whitespace-pre-wrap">
              {selectedMsg.text
                ? selectedMsg.text
                : selectedMsg.stickerId
                  ? 'Sticker message'
                  : selectedMsg.attachment?.kind === 'audio'
                    ? `Voice note (${selectedMsg.attachment.duration || selectedMsg.attachment.fileSize})`
                    : `Attachment: ${selectedMsg.attachment?.fileName || 'File'}`}
            </div>

            {!chat.peerDeleted && (
              <button
                type="button"
                onClick={() => {
                  const target = selectedMsg;
                  setSelectedMsg(null);
                  enterReplyMode(target);
                }}
                className="flex w-full items-center gap-3 rounded-2xl bg-[var(--bg-card)] px-4 py-3 text-[14.5px] font-semibold text-[var(--ink-primary)] hover:bg-[var(--bg-peach)] pressable"
              >
                <Reply size={18} className="text-[var(--ink-brand)]" />
                <span>{replyTarget ? 'Change reply to this message' : 'Reply'}</span>
              </button>
            )}

            {selectedMsg.text && (
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(selectedMsg.text ?? '').catch(() => {});
                  onToast('Message copied');
                  setSelectedMsg(null);
                }}
                className="flex w-full items-center gap-3 rounded-2xl bg-[var(--bg-card)] px-4 py-3 text-[14.5px] font-semibold text-[var(--ink-primary)] hover:bg-[var(--bg-peach)] pressable"
              >
                <Copy size={18} className="text-[var(--ink-brand)]" />
                <span>Copy text</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                const startId = selectedMsg.id;
                setSelectedMsg(null);
                setSelectMode(true);
                setSelectedIds([startId]);
              }}
              className="flex w-full items-center gap-3 rounded-2xl bg-[var(--bg-card)] px-4 py-3 text-[14.5px] font-semibold text-[var(--ink-primary)] hover:bg-[var(--bg-peach)] pressable"
            >
              <CheckSquare size={18} className="text-[var(--ink-brand)]" />
              <span>Select multiple messages</span>
            </button>

            <button
              type="button"
              onClick={() => {
                void onDeleteMessageForMe(chat.id, selectedMsg.id);
                setSelectedMsg(null);
              }}
              className="flex w-full items-center gap-3 rounded-2xl bg-[var(--bg-peach)] px-4 py-3 text-left text-[14.5px] font-bold text-[var(--ink-brand)] pressable"
            >
              <Trash2 size={18} />
              <div className="min-w-0">
                <div>Delete for me</div>
                <div className="text-[11.5px] font-medium text-[var(--ink-secondary)]">
                  Only removes this message on your device
                </div>
              </div>
            </button>

            {selectedIsMe && (
              <button
                type="button"
                onClick={() => {
                  void onDeleteMessage(chat.id, selectedMsg.id);
                  setSelectedMsg(null);
                }}
                className="flex w-full items-center gap-3 rounded-2xl bg-[var(--bg-danger-soft)] px-4 py-3 text-left text-[14.5px] font-bold text-[var(--danger)] pressable"
              >
                <Trash2 size={18} />
                <div className="min-w-0">
                  <div>Delete for everyone</div>
                  <div className="text-[11.5px] font-medium opacity-80">
                    Removes this message for both sides
                  </div>
                </div>
              </button>
            )}

            <button
              type="button"
              onClick={() => setSelectedMsg(null)}
              className="w-full rounded-2xl bg-[var(--bg-surface)] py-3 text-[14px] font-bold text-[var(--ink-secondary)] ring-1 ring-[var(--border-subtle)] pressable"
            >
              Cancel
            </button>
          </div>
        </div>
        );
      })()}

      {/* Bulk Multi-Select Delete Confirmation Sheet */}
      {confirmBulkDelete && selectedIds.length > 0 && (
        <div
          className="sheet-backdrop absolute inset-0 z-50 flex items-end justify-center bg-black/35 backdrop-blur-[2px]"
          onClick={() => setConfirmBulkDelete(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="sheet-up w-full rounded-t-[28px] bg-[var(--bg-app)] p-5 shadow-2xl safe-bottom space-y-2.5"
          >
            <h3 className="text-[18px] font-extrabold text-[var(--ink-brand)] text-center">
              Delete {selectedIds.length} message{selectedIds.length === 1 ? '' : 's'}?
            </h3>
            <button
              type="button"
              onClick={() => {
                const ids = [...selectedIds];
                exitSelectMode();
                if (onDeleteMessagesForMe) {
                  void onDeleteMessagesForMe(chat.id, ids);
                } else {
                  ids.forEach((id) => void onDeleteMessageForMe(chat.id, id));
                }
              }}
              className="flex w-full items-center gap-3 rounded-2xl bg-[var(--bg-peach)] px-4 py-3 text-left text-[14.5px] font-bold text-[var(--ink-brand)] pressable"
            >
              <Trash2 size={18} />
              <div className="min-w-0">
                <div>Delete for me</div>
                <div className="text-[11.5px] font-medium text-[var(--ink-secondary)]">
                  Removes selected messages only on your account
                </div>
              </div>
            </button>
            {allSelectedAreMine && (
              <button
                type="button"
                onClick={() => {
                  const ids = [...selectedIds];
                  exitSelectMode();
                  if (onDeleteMessages) {
                    void onDeleteMessages(chat.id, ids);
                  } else {
                    ids.forEach((id) => void onDeleteMessage(chat.id, id));
                  }
                }}
                className="flex w-full items-center gap-3 rounded-2xl bg-[var(--bg-danger-soft)] px-4 py-3 text-left text-[14.5px] font-bold text-[var(--danger)] pressable"
              >
                <Trash2 size={18} />
                <div className="min-w-0">
                  <div>Delete for everyone</div>
                  <div className="text-[11.5px] font-medium opacity-80">
                    Removes your selected messages for both sides
                  </div>
                </div>
              </button>
            )}
            <button
              type="button"
              onClick={() => setConfirmBulkDelete(false)}
              className="w-full rounded-2xl bg-[var(--bg-surface)] py-3 text-[14px] font-bold text-[var(--ink-secondary)] ring-1 ring-[var(--border-subtle)] pressable"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
      {/* Full-screen In-App Photo / Video / Text File Viewer */}
      <MediaViewerModal
        target={viewerTarget}
        onClose={() => setViewerTarget(null)}
        onSave={(att) => handleSaveAttachment(att)}
        onToast={onToast}
      />
    </div>
  );
};
