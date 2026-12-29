import React, { useEffect, useState } from 'react';
import {
  Ban,
  Check,
  Copy,
  Loader2,
  MessageSquareText,
  Phone,
  ShieldCheck,
  Trash2,
  UserMinus,
  Video,
  X,
} from 'lucide-react';
import type { CallType, ChatThread } from '../types';
import { subscribeUserPresence } from '../services/firebaseService';
import { Avatar } from './Avatar';

interface FriendProfileModalProps {
  chat: ChatThread;
  isBlocked: boolean;
  onClose: () => void;
  onMessage: () => void;
  onCall: (type: CallType) => void;
  onToggleBlock: () => void;
  onClearChat: () => Promise<void>;
  onRemoveFriend: () => Promise<void>;
  onToast: (msg: string) => void;
}

export const FriendProfileModal: React.FC<FriendProfileModalProps> = ({
  chat,
  isBlocked,
  onClose,
  onMessage,
  onCall,
  onToggleBlock,
  onClearChat,
  onRemoveFriend,
  onToast,
}) => {
  const [live, setLive] = useState<{
    name?: string;
    handle?: string;
    bio?: string;
    avatar?: string;
    online: boolean;
    lastSeen: string;
    deleted?: boolean;
  }>({
    name: chat.name,
    handle: chat.handle,
    bio: '',
    avatar: chat.avatar,
    online: chat.online,
    lastSeen: chat.lastSeen,
    deleted: chat.peerDeleted,
  });

  const [copied, setCopied] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [busy, setBusy] = useState<'clear' | 'remove' | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!chat.peerUid || chat.isGroup) return;
    const unsub = subscribeUserPresence(chat.peerUid, (info) => {
      setLive({
        name: info.deleted ? 'Deleted Account' : info.name || chat.name,
        handle: info.deleted ? '' : info.handle || chat.handle,
        bio: info.deleted ? '' : info.bio || '',
        avatar: info.deleted ? '' : info.avatar ?? chat.avatar,
        online: !info.deleted && info.online,
        lastSeen: info.lastSeen,
        deleted: Boolean(info.deleted),
      });
    });
    return () => unsub();
  }, [chat.peerUid, chat.isGroup, chat.name, chat.handle, chat.avatar]);

  const displayName = live.name || chat.name;
  const displayHandle = live.deleted ? 'Account deleted' : live.handle || chat.handle;
  const displayBio = live.bio || (live.deleted ? '' : 'Simple. Private. Fast.');
  const disabledActions = Boolean(live.deleted);

  const handleCopy = () => {
    if (!live.handle && !chat.handle) return;
    navigator.clipboard?.writeText(live.handle || chat.handle).catch(() => {});
    setCopied(true);
    onToast('Username copied!');
    window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div
      className="absolute inset-0 z-50 flex items-end justify-center bg-black/40 backdrop-blur-[2px]"
      onClick={() => {
        if (!busy) onClose();
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-h-[88dvh] flex flex-col rounded-t-[30px] bg-[var(--bg-app)] p-5 shadow-2xl safe-bottom"
      >
        {/* Top bar */}
        <div className="flex items-center justify-between mb-2 shrink-0">
          <h2 className="text-[18px] font-extrabold text-[var(--ink-brand)]">
            {chat.isGroup ? 'Group info' : 'Friend profile'}
          </h2>
          <button
            type="button"
            disabled={Boolean(busy)}
            onClick={onClose}
            className="w-9 h-9 rounded-full flex items-center justify-center text-[var(--ink-primary)] hover:bg-[var(--bg-peach)]"
            aria-label="Close friend profile"
          >
            <X size={19} />
          </button>
        </div>

        <div className="textify-scroll space-y-4 pb-1">
          {/* Identity Card */}
          <div className="flex flex-col items-center text-center pt-2 pb-1">
            <Avatar
              src={live.avatar}
              name={displayName}
              size={92}
              isGroup={chat.isGroup}
              online={live.online && !chat.isGroup}
              ring
            />
            <h3 className="mt-3 text-[22px] font-extrabold tracking-[-0.02em] text-[var(--ink-primary)]">
              {displayName}
            </h3>

            <div className="mt-1 flex items-center gap-1.5">
              <span
                className={`text-[13.5px] font-semibold ${
                  live.deleted ? 'text-[var(--danger)]' : 'text-[var(--ink-secondary)]'
                }`}
              >
                {displayHandle}
              </span>
              {!live.deleted && !chat.isGroup && (
                <button
                  type="button"
                  onClick={handleCopy}
                  className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-[var(--bg-peach)] text-[var(--ink-brand)] pressable"
                  aria-label="Copy username"
                >
                  {copied ? <Check size={12} /> : <Copy size={12} />}
                </button>
              )}
            </div>

            <div className="mt-1.5 inline-flex items-center gap-1.5 rounded-full bg-[var(--bg-card)] px-3 py-1 text-[12px] font-semibold text-[var(--ink-secondary)]">
              {live.online && !chat.isGroup && (
                <span className="h-2 w-2 rounded-full bg-[var(--online)]" aria-hidden="true" />
              )}
              <span>{live.deleted ? 'No longer on Textify' : live.online ? 'Online now' : live.lastSeen}</span>
            </div>

            {displayBio && (
              <p className="mt-2.5 max-w-[290px] text-[13.5px] text-[var(--ink-secondary)] leading-relaxed">
                {displayBio}
              </p>
            )}
          </div>

          {/* Quick Actions */}
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={onMessage}
              className="flex flex-col items-center gap-1.5 rounded-2xl bg-[var(--bg-card)] py-3 text-[var(--ink-brand)] hover:bg-[var(--bg-peach)] pressable"
            >
              <MessageSquareText size={20} strokeWidth={2} />
              <span className="text-[12px] font-bold">Message</span>
            </button>

            <button
              type="button"
              disabled={disabledActions || isBlocked}
              onClick={() => onCall('voice')}
              className="flex flex-col items-center gap-1.5 rounded-2xl bg-[var(--bg-card)] py-3 text-[var(--ink-brand)] hover:bg-[var(--bg-peach)] disabled:opacity-40 pressable"
            >
              <Phone size={20} strokeWidth={2} />
              <span className="text-[12px] font-bold">Voice</span>
            </button>

            <button
              type="button"
              disabled={disabledActions || isBlocked}
              onClick={() => onCall('video')}
              className="flex flex-col items-center gap-1.5 rounded-2xl bg-[var(--bg-card)] py-3 text-[var(--ink-brand)] hover:bg-[var(--bg-peach)] disabled:opacity-40 pressable"
            >
              <Video size={20} strokeWidth={2} />
              <span className="text-[12px] font-bold">Video</span>
            </button>
          </div>

          {errorMsg && (
            <p
              role="alert"
              className="rounded-xl bg-[var(--bg-danger-soft)] px-3.5 py-2 text-[12.5px] font-semibold text-[var(--danger)]"
            >
              {errorMsg}
            </p>
          )}

          {/* Management Actions */}
          <div className="space-y-2">
            {!chat.isGroup && chat.peerUid && !live.deleted && (
              <button
                type="button"
                disabled={Boolean(busy)}
                onClick={onToggleBlock}
                className="flex w-full items-center gap-3 rounded-2xl bg-[var(--bg-card)] px-4 py-3 text-left text-[14.5px] font-semibold text-[var(--ink-primary)] hover:bg-[var(--bg-peach)] pressable"
              >
                {isBlocked ? (
                  <ShieldCheck size={19} className="text-[var(--online)] shrink-0" />
                ) : (
                  <Ban size={19} className="text-[var(--ink-brand)] shrink-0" />
                )}
                <span>{isBlocked ? 'Unblock user' : 'Block user'}</span>
              </button>
            )}

            {!confirmClear ? (
              <button
                type="button"
                disabled={Boolean(busy)}
                onClick={() => {
                  setConfirmClear(true);
                  setConfirmRemove(false);
                }}
                className="flex w-full items-center gap-3 rounded-2xl bg-[var(--bg-card)] px-4 py-3 text-left text-[14.5px] font-semibold text-[var(--ink-primary)] hover:bg-[var(--bg-peach)] pressable"
              >
                <Trash2 size={19} className="text-[var(--ink-brand)] shrink-0" />
                <span>Clear chat messages</span>
              </button>
            ) : (
              <div className="rounded-2xl bg-[var(--bg-peach)] p-3.5 space-y-2.5">
                <p className="text-[13px] font-bold text-[var(--ink-brand)]">
                  Delete all messages in this chat?
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={Boolean(busy)}
                    onClick={() => setConfirmClear(false)}
                    className="rounded-xl bg-[var(--bg-surface)] py-2 text-[13px] font-bold text-[var(--ink-primary)]"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(busy)}
                    onClick={async () => {
                      setBusy('clear');
                      setErrorMsg(null);
                      try {
                        await onClearChat();
                        setConfirmClear(false);
                      } catch (err) {
                        setErrorMsg(err instanceof Error ? err.message : 'Could not clear chat.');
                      } finally {
                        setBusy(null);
                      }
                    }}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[var(--ink-brand)] py-2 text-[13px] font-bold text-[var(--bg-app)] disabled:opacity-60"
                  >
                    {busy === 'clear' && <Loader2 size={14} className="animate-spin" />}
                    <span>Clear</span>
                  </button>
                </div>
              </div>
            )}

            {!confirmRemove ? (
              <button
                type="button"
                disabled={Boolean(busy)}
                onClick={() => {
                  setConfirmRemove(true);
                  setConfirmClear(false);
                }}
                className="flex w-full items-center gap-3 rounded-2xl bg-[var(--bg-danger-soft)] px-4 py-3 text-left text-[14.5px] font-bold text-[var(--danger)] hover:opacity-90 pressable"
              >
                <UserMinus size={19} className="shrink-0" />
                <span>{chat.isGroup ? 'Delete group chat' : 'Remove friend & delete chat'}</span>
              </button>
            ) : (
              <div className="rounded-2xl bg-[var(--bg-danger-soft)] p-3.5 space-y-2.5">
                <p className="text-[13px] font-bold text-[var(--danger)]">
                  Remove {displayName} from your friends list and permanently delete this chat?
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={Boolean(busy)}
                    onClick={() => setConfirmRemove(false)}
                    className="rounded-xl bg-[var(--bg-surface)] py-2 text-[13px] font-bold text-[var(--ink-primary)]"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(busy)}
                    onClick={async () => {
                      setBusy('remove');
                      setErrorMsg(null);
                      try {
                        await onRemoveFriend();
                        onClose();
                      } catch (err) {
                        setErrorMsg(
                          err instanceof Error ? err.message : 'Could not remove friend.'
                        );
                      } finally {
                        setBusy(null);
                      }
                    }}
                    className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[var(--danger)] py-2 text-[13px] font-bold text-white disabled:opacity-60"
                  >
                    {busy === 'remove' && <Loader2 size={14} className="animate-spin" />}
                    <span>Remove</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
