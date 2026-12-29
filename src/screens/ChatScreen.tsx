import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  Check,
  CheckCheck,
  Clock,
  Copy,
  FileText,
  Image as ImageIcon,
  MapPin,
  Mic,
  MoreVertical,
  Paperclip,
  Phone,
  Plus,
  SendHorizontal,
  Smile,
  Sticker,
  Trash2,
  UserRound,
  Video,
  X,
} from 'lucide-react';
import type { CallType, ChatMessage, ChatThread, FontSizeMode } from '../types';
import { TEXTIFY_STICKERS, getStickerById } from '../data/stickers';
import { Avatar } from '../components/Avatar';
import { ChatWallpaperWaves } from '../components/TextifyLogo';
import { dataUrlToBlob } from '../services/imageUtils';
import { formatDateDivider, formatDuration } from '../services/storage';

const QUICK_EMOJIS = ['😊', '👍', '🙏', '🔥', '🎉', '❤️', '✅', '😂', '✨', '👀', '📁', '☕'];

interface ChatScreenProps {
  myUid: string;
  chat: ChatThread;
  wallpaperEnabled: boolean;
  fontSize: FontSizeMode;
  readReceipts: boolean;
  onBack: () => void;
  onSendMessage: (chatId: string, text: string) => void | Promise<void>;
  onSendSticker: (chatId: string, stickerId: string, label: string) => void | Promise<void>;
  onSendFile: (chatId: string, file: File, duration?: string) => void | Promise<void>;
  onDeleteMessage: (chatId: string, messageId: string) => void | Promise<void>;
  onClearChat: (chatId: string) => void | Promise<void>;
  onStartCall: (type: CallType) => void;
  onViewCallInfo: () => void;
  onViewProfile: () => void;
  onTypingChange?: (chatId: string, isTyping: boolean) => void;
  peerTyping?: boolean;
  onToast: (msg: string) => void;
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
  onClearChat,
  onStartCall,
  onViewCallInfo,
  onViewProfile,
  onTypingChange,
  peerTyping = false,
  onToast,
  hasMiniCallBar = false,
}) => {
  const [draft, setDraft] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const [attachOpen, setAttachOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerTab, setPickerTab] = useState<'stickers' | 'emoji'>('stickers');
  const [recording, setRecording] = useState(false);
  const [recordSec, setRecordSec] = useState(0);
  const [downloadedIds, setDownloadedIds] = useState<Record<string, 'loading' | 'done'>>({});
  const [selectedMsg, setSelectedMsg] = useState<ChatMessage | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);

  const endRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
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

  const handleSubmit = (e?: React.FormEvent) => {
    e?.preventDefault();
    const text = draft.trim();
    if (!text) return;
    stopTypingNow();
    void onSendMessage(chat.id, text);
    setDraft('');
    setPickerOpen(false);
  };

  const handleDownload = (msgId: string, fileName: string, url?: string) => {
    if (url) {
      try {
        let href = url;
        let revoke = false;
        if (url.startsWith('data:')) {
          href = URL.createObjectURL(dataUrlToBlob(url));
          revoke = true;
        }
        const a = document.createElement('a');
        a.href = href;
        a.download = fileName;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        document.body.appendChild(a);
        a.click();
        a.remove();
        if (revoke) window.setTimeout(() => URL.revokeObjectURL(href), 4000);
        setDownloadedIds((prev) => ({ ...prev, [msgId]: 'done' }));
        onToast(`Saved ${fileName}`);
      } catch {
        onToast(`Could not download ${fileName}`);
      }
      return;
    }
    if (downloadedIds[msgId]) return;
    setDownloadedIds((prev) => ({ ...prev, [msgId]: 'loading' }));
    window.setTimeout(() => {
      setDownloadedIds((prev) => ({ ...prev, [msgId]: 'done' }));
      onToast(`${fileName} saved locally`);
    }, 650);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setAttachOpen(false);
    void onSendFile(chat.id, file);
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
      void onSendFile(chat.id, file, formatDuration(secs));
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
    <div className="relative flex flex-1 flex-col bg-[var(--bg-app)] overflow-hidden">
      {wallpaperEnabled && <ChatWallpaperWaves />}

      {/* Chat Header */}
      <header
        className={`relative z-20 ${
          hasMiniCallBar ? 'pt-2.5' : 'safe-top'
        } flex items-center gap-2 px-2 pb-2.5 bg-[var(--bg-app)]/92 backdrop-blur-sm border-b border-[var(--border-subtle)]/70 shrink-0`}
      >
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
          onClick={() => onStartCall('voice')}
          className="w-10 h-10 rounded-full flex items-center justify-center text-[var(--ink-primary)] hover:bg-[var(--bg-peach)] disabled:opacity-35 pressable shrink-0"
          aria-label={`Voice call ${chat.name}`}
        >
          <Phone size={19} strokeWidth={2} />
        </button>

        <button
          type="button"
          disabled={Boolean(chat.peerDeleted)}
          onClick={() => onStartCall('video')}
          className="w-10 h-10 rounded-full flex items-center justify-center text-[var(--ink-primary)] hover:bg-[var(--bg-peach)] disabled:opacity-35 pressable shrink-0"
          aria-label={`Video call ${chat.name}`}
        >
          <Video size={20} strokeWidth={2} />
        </button>

        <div className="relative shrink-0">
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            className="w-9 h-10 rounded-full flex items-center justify-center text-[var(--ink-primary)] hover:bg-[var(--bg-peach)] pressable"
            aria-label="Chat options"
            aria-expanded={menuOpen}
          >
            <MoreVertical size={19} strokeWidth={2} />
          </button>

          {menuOpen && (
            <>
              <div
                className="fixed inset-0 z-30"
                onClick={() => setMenuOpen(false)}
                aria-hidden="true"
              />
              <div
                role="menu"
                className="absolute right-0 top-11 z-40 w-44 rounded-2xl bg-[var(--bg-surface)] py-1.5 shadow-[0_12px_32px_rgba(80,27,0,0.14)] ring-1 ring-[var(--border-subtle)]"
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
        </div>
      </header>

      {/* Clear Chat Confirmation Bar */}
      {confirmClear && (
        <div className="relative z-20 flex items-center justify-between gap-2 px-4 py-2.5 bg-[var(--bg-danger-soft)] border-b border-[var(--border-subtle)]">
          <span className="text-[12.5px] font-bold text-[var(--danger)]">
            Clear all messages in this chat?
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
      )}

      {/* Selected Message Action Strip */}
      {selectedMsg && (
        <div className="relative z-20 flex items-center justify-between px-4 py-2 bg-[var(--bg-peach)] border-b border-[var(--border-subtle)] text-[var(--ink-brand)]">
          <span className="text-[13px] font-semibold truncate">
            {selectedMsg.text
              ? `"${selectedMsg.text.slice(0, 26)}"`
              : selectedMsg.stickerId
                ? 'Sticker'
                : selectedMsg.attachment?.fileName}
          </span>
          <div className="flex items-center gap-1 shrink-0">
            {selectedMsg.text && (
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(selectedMsg.text ?? '').catch(() => {});
                  onToast('Message copied');
                  setSelectedMsg(null);
                }}
                className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-[var(--bg-peach-strong)]"
                aria-label="Copy message"
              >
                <Copy size={15} />
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                void onDeleteMessage(chat.id, selectedMsg.id);
                setSelectedMsg(null);
              }}
              className="w-8 h-8 rounded-full flex items-center justify-center text-[var(--danger)] hover:bg-[var(--bg-danger-soft)]"
              aria-label="Delete message"
            >
              <Trash2 size={15} />
            </button>
            <button
              type="button"
              onClick={() => setSelectedMsg(null)}
              className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-[var(--bg-peach-strong)]"
              aria-label="Close message actions"
            >
              <X size={15} />
            </button>
          </div>
        </div>
      )}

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
          const isSelected = selectedMsg?.id === msg.id;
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
                <div className={`flex ${isMe ? 'justify-end' : 'justify-start'}`}>
                  <div
                    onClick={() => setSelectedMsg(isSelected ? null : msg)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        setSelectedMsg(isSelected ? null : msg);
                      }
                    }}
                    className={`flex flex-col items-end rounded-2xl p-1 ${
                      isSelected ? 'ring-2 ring-[var(--accent)]' : ''
                    }`}
                  >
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
              <div className={`flex ${isMe ? 'justify-end' : 'justify-start'}`}>
                <div
                  onClick={() => setSelectedMsg(isSelected ? null : msg)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      setSelectedMsg(isSelected ? null : msg);
                    }
                  }}
                  className={`max-w-[84%] rounded-[20px] shadow-[var(--shadow-bubble)] transition-all ${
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

                  {msg.attachment ? (
                    <div>
                      {msg.attachment.kind === 'image' && msg.attachment.url && (
                        <img
                          src={msg.attachment.url}
                          alt={msg.attachment.fileName}
                          className="mb-2 max-h-[220px] w-full rounded-xl object-cover"
                        />
                      )}
                      {msg.attachment.kind === 'audio' && msg.attachment.url ? (
                        <div className="space-y-1.5">
                          <div className="flex items-center gap-2 text-[12.5px] font-bold text-[var(--ink-brand)]">
                            <Mic size={14} />
                            <span>Voice note{msg.attachment.duration ? ` · ${msg.attachment.duration}` : ''}</span>
                          </div>
                          <audio
                            controls
                            src={msg.attachment.url}
                            onClick={(e) => e.stopPropagation()}
                            className="w-full max-w-[230px] h-9"
                          />
                        </div>
                      ) : (
                        <div className="flex items-center gap-3">
                          <div className="flex h-12 w-10 shrink-0 flex-col items-center justify-center rounded-lg bg-[#E95B2A] text-white shadow-xs">
                            <FileText size={14} strokeWidth={2.2} className="-mb-0.5 opacity-90" />
                            <span className="text-[9px] font-extrabold uppercase tracking-wider">
                              {msg.attachment.kind === 'ppt'
                                ? 'PPT'
                                : msg.attachment.kind === 'pdf'
                                  ? 'PDF'
                                  : msg.attachment.kind === 'image'
                                    ? 'IMG'
                                    : msg.attachment.kind === 'audio'
                                      ? 'AUD'
                                      : 'FILE'}
                            </span>
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="text-[14px] font-bold text-[var(--ink-primary)] truncate">
                              {msg.attachment.fileName}
                            </div>
                            <div className="text-[12px] font-medium text-[var(--ink-secondary)] mt-0.5 tabular-nums">
                              {msg.attachment.fileSize}
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDownload(
                                msg.id,
                                msg.attachment!.fileName,
                                msg.attachment!.url
                              );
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
                        className={`${textSizeClass} leading-[1.4] text-[var(--ink-primary)] break-words flex-1 min-w-[40px]`}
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
              </div>
            </React.Fragment>
          );
        })}

        <div ref={endRef} className="h-1" />
      </main>

      {/* Stickers + Emoji Picker Popover */}
      {pickerOpen && (
        <div className="relative z-20 mx-3 mb-2 rounded-2xl bg-[var(--bg-surface)] p-3 shadow-[0_12px_32px_rgba(80,27,0,0.14)] ring-1 ring-[var(--border-subtle)]">
          <div className="grid grid-cols-2 gap-1.5 rounded-full bg-[var(--bg-card)] p-1 mb-2.5">
            <button
              type="button"
              onClick={() => setPickerTab('stickers')}
              className={`flex items-center justify-center gap-1.5 rounded-full py-1.5 text-[12.5px] font-bold ${
                pickerTab === 'stickers'
                  ? 'bg-[var(--bg-peach)] text-[var(--ink-brand)]'
                  : 'text-[var(--ink-secondary)]'
              }`}
            >
              <Sticker size={14} />
              <span>Stickers</span>
            </button>
            <button
              type="button"
              onClick={() => setPickerTab('emoji')}
              className={`flex items-center justify-center gap-1.5 rounded-full py-1.5 text-[12.5px] font-bold ${
                pickerTab === 'emoji'
                  ? 'bg-[var(--bg-peach)] text-[var(--ink-brand)]'
                  : 'text-[var(--ink-secondary)]'
              }`}
            >
              <Smile size={14} />
              <span>Emoji</span>
            </button>
          </div>

          {pickerTab === 'stickers' ? (
            <div className="grid grid-cols-4 gap-2 max-h-[196px] textify-scroll pr-0.5">
              {TEXTIFY_STICKERS.map((stk) => (
                <button
                  key={stk.id}
                  type="button"
                  onClick={() => {
                    void onSendSticker(chat.id, stk.id, stk.label);
                    setPickerOpen(false);
                  }}
                  className="flex flex-col items-center gap-1 rounded-xl p-1.5 hover:bg-[var(--bg-peach)] pressable"
                  aria-label={`Send ${stk.label} sticker`}
                >
                  <div
                    className="w-14 h-14"
                    dangerouslySetInnerHTML={{ __html: stk.svg }}
                  />
                  <span className="text-[10px] font-bold text-[var(--ink-secondary)] truncate w-full text-center">
                    {stk.label}
                  </span>
                </button>
              ))}
            </div>
          ) : (
            <div className="grid grid-cols-6 gap-1.5">
              {QUICK_EMOJIS.map((em) => (
                <button
                  key={em}
                  type="button"
                  onClick={() => setDraft((d) => d + em)}
                  className="h-10 rounded-xl text-[20px] hover:bg-[var(--bg-peach)] pressable"
                  aria-label={`Insert ${em}`}
                >
                  {em}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Attach Action Tray */}
      {attachOpen && (
        <div className="relative z-20 mx-3 mb-2 grid grid-cols-4 gap-2 rounded-2xl bg-[var(--bg-surface)] p-3 shadow-[0_12px_32px_rgba(80,27,0,0.12)] ring-1 ring-[var(--border-subtle)]">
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
            <span className="text-[11.5px] font-semibold text-[var(--ink-secondary)]">Photo</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setAttachOpen(false);
              setPickerTab('stickers');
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
        accept="image/*"
        onChange={handleFileChange}
        className="hidden"
        aria-hidden="true"
      />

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
        className="relative z-20 safe-bottom px-3 pt-2 flex items-center gap-2 bg-[var(--bg-app)]/92 backdrop-blur-sm shrink-0"
      >
        <button
          type="button"
          onClick={() => {
            setAttachOpen((v) => !v);
            setPickerOpen(false);
          }}
          className="h-11 w-11 rounded-full bg-[var(--bg-peach)] text-[var(--accent)] flex items-center justify-center shrink-0 hover:bg-[var(--bg-peach-strong)] pressable"
          aria-label="Add attachment"
        >
          {attachOpen ? <X size={20} strokeWidth={2.4} /> : <Plus size={22} strokeWidth={2.4} />}
        </button>

        {recording ? (
          <div className="flex h-11 flex-1 items-center gap-3 rounded-full bg-[var(--bg-surface)] px-4 ring-1 ring-[var(--accent)] shadow-[var(--shadow-soft)]">
            <span className="w-2.5 h-2.5 rounded-full bg-[var(--call-end)] animate-pulse" />
            <span className="text-[14px] font-semibold text-[var(--ink-primary)] tabular-nums">
              0:{String(recordSec).padStart(2, '0')}
            </span>
            <div className="flex items-center gap-1 flex-1 justify-center">
              {[0, 0.15, 0.3, 0.1, 0.25, 0.4, 0.2].map((d, i) => (
                <span
                  key={i}
                  className="voice-bar w-[3px] h-4 rounded-full bg-[var(--accent)]"
                  style={{ animationDelay: `${d}s` }}
                />
              ))}
            </div>
            <button
              type="button"
              onClick={cancelVoiceRecording}
              className="text-[12px] font-semibold text-[var(--danger)]"
            >
              Cancel
            </button>
          </div>
        ) : (
          <div className="flex h-11 flex-1 items-center gap-1.5 rounded-full bg-[var(--bg-surface)] pl-4 pr-2 ring-1 ring-[var(--border-input)] focus-within:ring-[var(--accent)] shadow-[var(--shadow-soft)]">
            <input
              type="text"
              value={draft}
              onChange={(e) => handleDraftChange(e.target.value)}
              onBlur={stopTypingNow}
              placeholder="Message..."
              className="min-w-0 flex-1 bg-transparent text-[15px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] outline-none"
            />
            <button
              type="button"
              onClick={() => {
                setPickerOpen((v) => !v);
                setAttachOpen(false);
              }}
              className="w-8 h-8 rounded-full flex items-center justify-center text-[var(--ink-secondary)] hover:text-[var(--ink-brand)] hover:bg-[var(--bg-peach)] pressable"
              aria-label="Open stickers and emojis"
            >
              <Smile size={20} strokeWidth={1.9} />
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="w-8 h-8 rounded-full flex items-center justify-center text-[var(--ink-secondary)] hover:text-[var(--ink-brand)] hover:bg-[var(--bg-peach)] pressable"
              aria-label="Attach a file"
            >
              <Paperclip size={19} strokeWidth={1.9} />
            </button>
          </div>
        )}

        {draft.trim() ? (
          <button
            type="submit"
            className="h-11 w-11 rounded-full bg-[var(--accent)] text-white flex items-center justify-center shrink-0 shadow-[var(--shadow-fab)] hover:bg-[var(--accent-hover)] pressable"
            aria-label="Send message"
          >
            <SendHorizontal size={19} strokeWidth={2.2} />
          </button>
        ) : recording ? (
          <button
            type="button"
            onClick={stopAndSendVoice}
            className="h-11 w-11 rounded-full bg-[var(--accent)] text-white flex items-center justify-center shrink-0 shadow-[var(--shadow-fab)] hover:bg-[var(--accent-hover)] pressable"
            aria-label="Send voice note"
          >
            <SendHorizontal size={19} strokeWidth={2.2} />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => void startVoiceRecording()}
            className="h-11 w-11 rounded-full bg-[var(--accent)] text-white flex items-center justify-center shrink-0 shadow-[var(--shadow-fab)] hover:bg-[var(--accent-hover)] pressable"
            aria-label="Record voice message"
          >
            <Mic size={20} strokeWidth={2.2} />
          </button>
        )}
      </form>
      )}
    </div>
  );
};