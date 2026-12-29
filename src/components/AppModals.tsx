import React, { useRef, useState } from 'react';
import { Camera, Copy, Loader2, Phone, Plus, ScanLine, Trash2, Video, X } from 'lucide-react';
import type { CallType, ChatThread, UserProfile } from '../types';
import { Avatar } from './Avatar';
import { QrCodeSvg } from './QrCodeSvg';
import { compressAvatarFile } from '../services/imageUtils';

interface QrModalProps {
  profile: UserProfile;
  onClose: () => void;
  onToast: (msg: string) => void;
}

export const QrModal: React.FC<QrModalProps> = ({ profile, onClose, onToast }) => {
  const [tab, setTab] = useState<'my' | 'scan'>('my');

  return (
    <div
      className="absolute inset-0 z-50 flex items-center justify-center bg-black/35 p-5 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[340px] rounded-[28px] bg-[var(--bg-app)] p-5 shadow-2xl ring-1 ring-[var(--border-subtle)]"
      >
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-[19px] font-extrabold text-[var(--ink-brand)]">
            QR Connect
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full flex items-center justify-center hover:bg-[var(--bg-peach)]"
            aria-label="Close QR modal"
          >
            <X size={19} />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-1.5 rounded-full bg-[var(--bg-card)] p-1 mb-5">
          <button
            type="button"
            onClick={() => setTab('my')}
            className={`rounded-full py-2 text-[13.5px] font-bold transition-colors ${
              tab === 'my'
                ? 'bg-[var(--bg-peach)] text-[var(--ink-brand)]'
                : 'text-[var(--ink-secondary)]'
            }`}
          >
            My code
          </button>
          <button
            type="button"
            onClick={() => setTab('scan')}
            className={`rounded-full py-2 text-[13.5px] font-bold transition-colors ${
              tab === 'scan'
                ? 'bg-[var(--bg-peach)] text-[var(--ink-brand)]'
                : 'text-[var(--ink-secondary)]'
            }`}
          >
            Scan code
          </button>
        </div>

        {tab === 'my' ? (
          <div className="flex flex-col items-center text-center">
            <QrCodeSvg value={`textify:${profile.username}`} size={168} />
            <div className="mt-4 text-[17px] font-extrabold text-[var(--ink-primary)]">
              {profile.name}
            </div>
            <div className="text-[13px] font-medium text-[var(--ink-secondary)]">
              {profile.username}
            </div>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(profile.username).catch(() => {});
                onToast('Username copied');
              }}
              className="mt-4 inline-flex items-center gap-2 rounded-full bg-[var(--bg-peach)] px-5 py-2.5 text-[13.5px] font-bold text-[var(--ink-brand)] pressable"
            >
              <Copy size={15} />
              <span>Copy handle</span>
            </button>
          </div>
        ) : (
          <div className="flex flex-col items-center text-center py-4">
            <div className="relative flex h-48 w-48 items-center justify-center rounded-3xl border-2 border-dashed border-[var(--accent)] bg-[var(--bg-card)]">
              <ScanLine size={56} className="text-[var(--accent)] opacity-80" strokeWidth={1.6} />
            </div>
            <p className="mt-4 text-[13px] text-[var(--ink-secondary)]">
              Camera scanning unlocks when connected to a live backend. Use your handle for now.
            </p>
          </div>
        )}
      </div>
    </div>
  );
};

interface ProfileEditModalProps {
  profile: UserProfile;
  onSave: (patch: {
    name: string;
    username: string;
    bio: string;
    avatar: string;
  }) => Promise<void>;
  onClose: () => void;
}

export const ProfileEditModal: React.FC<ProfileEditModalProps> = ({
  profile,
  onSave,
  onClose,
}) => {
  const [name, setName] = useState(profile.name);
  const [username, setUsername] = useState(profile.username.replace(/^@+/, ''));
  const [bio, setBio] = useState(profile.bio || '');
  const [avatar, setAvatar] = useState(profile.avatar || '');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const handlePhotoPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg(null);
    try {
      const compressed = await compressAvatarFile(file);
      setAvatar(compressed);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not load image.');
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setErrorMsg('Name cannot be empty.');
      return;
    }
    setErrorMsg(null);
    setSaving(true);
    try {
      await onSave({
        name: name.trim(),
        username: username.trim().toLowerCase().replace(/^@+/, ''),
        bio: bio.trim(),
        avatar,
      });
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not save profile.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="sheet-backdrop absolute inset-0 z-50 flex items-center justify-center bg-black/35 p-5 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <form
        onSubmit={(e) => void handleSave(e)}
        onClick={(e) => e.stopPropagation()}
        className="modal-pop w-full max-w-[356px] max-h-[90dvh] textify-scroll rounded-[28px] bg-[var(--bg-app)] p-5 shadow-2xl ring-1 ring-[var(--border-subtle)] space-y-3.5"
      >
        <div className="flex items-center justify-between">
          <h2 className="text-[19px] font-extrabold text-[var(--ink-brand)]">
            Edit Profile
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full flex items-center justify-center hover:bg-[var(--bg-peach)]"
            aria-label="Close profile editor"
          >
            <X size={19} />
          </button>
        </div>

        {/* Profile Picture Picker */}
        <div className="flex flex-col items-center gap-2">
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="relative rounded-full pressable"
            aria-label="Change profile picture"
          >
            <Avatar src={avatar} name={name || profile.name} size={84} ring />
            <span className="absolute right-0 bottom-0 flex h-8 w-8 items-center justify-center rounded-full bg-[var(--accent)] text-white shadow-sm ring-2 ring-[var(--bg-app)]">
              <Camera size={15} />
            </span>
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            onChange={(e) => void handlePhotoPick(e)}
            className="hidden"
          />
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="rounded-full bg-[var(--bg-peach)] px-3.5 py-1 text-[12px] font-bold text-[var(--ink-brand)] pressable"
            >
              {avatar ? 'Change photo' : 'Add photo'}
            </button>
            {avatar && (
              <button
                type="button"
                onClick={() => setAvatar('')}
                className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-danger-soft)] px-3 py-1 text-[12px] font-bold text-[var(--danger)] pressable"
              >
                <Trash2 size={12} />
                <span>Remove</span>
              </button>
            )}
          </div>
        </div>

        <label className="block space-y-1">
          <span className="text-[12.5px] font-bold text-[var(--ink-secondary)]">Name</span>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
            className="w-full rounded-xl bg-[var(--bg-surface)] px-3.5 py-2.5 text-[14.5px] text-[var(--ink-primary)] ring-1 ring-[var(--border-input)] focus:ring-[var(--accent)] outline-none"
          />
        </label>

        <label className="block space-y-1">
          <span className="text-[12.5px] font-bold text-[var(--ink-secondary)]">
            Username (unique)
          </span>
          <div className="flex items-center gap-1 rounded-xl bg-[var(--bg-surface)] px-3.5 py-2.5 ring-1 ring-[var(--border-input)] focus-within:ring-[var(--accent)]">
            <span className="text-[14.5px] font-bold text-[var(--ink-muted)]">@</span>
            <input
              type="text"
              value={username}
              onChange={(e) =>
                setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9._]/g, ''))
              }
              required
              minLength={3}
              maxLength={24}
              className="w-full bg-transparent text-[14.5px] text-[var(--ink-primary)] outline-none"
            />
          </div>
        </label>

        <label className="block space-y-1">
          <span className="text-[12.5px] font-bold text-[var(--ink-secondary)]">Bio</span>
          <input
            type="text"
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            maxLength={140}
            placeholder="Simple. Private. Fast."
            className="w-full rounded-xl bg-[var(--bg-surface)] px-3.5 py-2.5 text-[14.5px] text-[var(--ink-primary)] ring-1 ring-[var(--border-input)] focus:ring-[var(--accent)] outline-none"
          />
        </label>

        <div className="space-y-1">
          <span className="text-[12.5px] font-bold text-[var(--ink-secondary)]">
            Login email (read-only)
          </span>
          <div className="w-full rounded-xl bg-[var(--bg-card)] px-3.5 py-2.5 text-[13.5px] text-[var(--ink-secondary)] truncate">
            {profile.email}
          </div>
        </div>

        {errorMsg && (
          <p
            role="alert"
            className="rounded-xl bg-[var(--bg-danger-soft)] px-3 py-2 text-[12.5px] font-semibold text-[var(--danger)]"
          >
            {errorMsg}
          </p>
        )}

        <button
          type="submit"
          disabled={saving}
          className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[var(--accent)] py-3 text-[15px] font-bold text-white shadow-[var(--shadow-fab)] hover:bg-[var(--accent-hover)] disabled:opacity-60 pressable"
        >
          {saving && <Loader2 size={16} className="animate-spin" />}
          <span>{saving ? 'Saving…' : 'Save changes'}</span>
        </button>
      </form>
    </div>
  );
};

interface NewChatModalProps {
  chats: ChatThread[];
  mode: 'chats' | 'calls';
  onOpenChat: (chatId: string) => void;
  onStartCall: (chat: ChatThread, type: CallType) => void;
  onCreateContact: (name: string) => void;
  onClose: () => void;
}

export const NewChatModal: React.FC<NewChatModalProps> = ({
  chats,
  mode,
  onOpenChat,
  onStartCall,
  onCreateContact,
  onClose,
}) => {
  const [newName, setNewName] = useState('');

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    onCreateContact(newName.trim());
    setNewName('');
    onClose();
  };

  return (
    <div
      className="absolute inset-0 z-50 flex items-end justify-center bg-black/30 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-h-[82%] flex flex-col rounded-t-[28px] bg-[var(--bg-app)] p-5 shadow-2xl safe-bottom"
      >
        <div className="flex items-center justify-between mb-3 shrink-0">
          <h2 className="text-[19px] font-extrabold text-[var(--ink-brand)]">
            {mode === 'calls' ? 'New call' : 'New chat'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-full flex items-center justify-center hover:bg-[var(--bg-peach)]"
            aria-label="Close"
          >
            <X size={19} />
          </button>
        </div>

        {/* Add Local Contact Form */}
        <form onSubmit={handleCreate} className="flex items-center gap-2 mb-4 shrink-0">
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Add new local contact name…"
            className="flex-1 rounded-full bg-[var(--bg-surface)] px-4 py-2.5 text-[14px] text-[var(--ink-primary)] ring-1 ring-[var(--border-input)] focus:ring-[var(--accent)] outline-none"
          />
          <button
            type="submit"
            disabled={!newName.trim()}
            className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-[var(--accent)] text-white disabled:opacity-40 pressable"
            aria-label="Create contact"
          >
            <Plus size={19} strokeWidth={2.4} />
          </button>
        </form>

        <ul className="textify-scroll divide-y divide-[var(--border-subtle)]">
          {chats.map((chat) => (
            <li key={chat.id} className="flex items-center gap-3 py-2.5">
              <button
                type="button"
                onClick={() => {
                  if (mode === 'calls') {
                    onStartCall(chat, 'voice');
                  } else {
                    onOpenChat(chat.id);
                  }
                  onClose();
                }}
                className="flex flex-1 items-center gap-3 text-left min-w-0 pressable rounded-xl p-1 -m-1 hover:bg-[var(--bg-card)]"
              >
                <Avatar src={chat.avatar} name={chat.name} size={44} isGroup={chat.isGroup} />
                <div className="min-w-0">
                  <div className="text-[15px] font-bold text-[var(--ink-primary)] truncate">
                    {chat.name}
                  </div>
                  <div className="text-[12.5px] text-[var(--ink-secondary)]">
                    {chat.handle}
                  </div>
                </div>
              </button>
              {mode === 'calls' && (
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      onStartCall(chat, 'voice');
                      onClose();
                    }}
                    className="w-9 h-9 rounded-full bg-[var(--bg-peach)] text-[var(--ink-brand)] flex items-center justify-center pressable"
                    aria-label={`Voice call ${chat.name}`}
                  >
                    <Phone size={16} />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onStartCall(chat, 'video');
                      onClose();
                    }}
                    className="w-9 h-9 rounded-full bg-[var(--bg-peach)] text-[var(--ink-brand)] flex items-center justify-center pressable"
                    aria-label={`Video call ${chat.name}`}
                  >
                    <Video size={16} />
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
};