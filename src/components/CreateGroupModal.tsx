import React, { useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  Loader2,
  ScanLine,
  Search,
  Users,
  X,
} from 'lucide-react';
import type { ChatThread, ParticipantProfile } from '../types';
import { Avatar } from './Avatar';
import { compressAvatarFile } from '../services/imageUtils';

interface CreateGroupModalProps {
  /** Existing 1-on-1 chats from which the user can pick group members */
  chats: ChatThread[];
  onCreateGroup: (input: {
    name: string;
    description: string;
    avatar: string;
    members: ParticipantProfile[];
  }) => Promise<void>;
  onOpenAddFriend: () => void;
  onClose: () => void;
}

export const CreateGroupModal: React.FC<CreateGroupModalProps> = ({
  chats,
  onCreateGroup,
  onOpenAddFriend,
  onClose,
}) => {
  const [groupName, setGroupName] = useState('');
  const [description, setDescription] = useState('');
  const [avatar, setAvatar] = useState('');
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const friends = useMemo<ParticipantProfile[]>(() => {
    const map = new Map<string, ParticipantProfile>();
    chats.forEach((c) => {
      if (c.isGroup || !c.peerUid || c.peerDeleted) return;
      if (!map.has(c.peerUid)) {
        map.set(c.peerUid, {
          uid: c.peerUid,
          name: c.name,
          handle: c.handle,
          avatar: c.avatar || '',
          online: c.online,
        });
      }
    });
    return Array.from(map.values());
  }, [chats]);

  const filteredFriends = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return friends;
    return friends.filter(
      (f) => f.name.toLowerCase().includes(q) || f.handle.toLowerCase().includes(q)
    );
  }, [friends, search]);

  const toggleMember = (uid: string) => {
    setSelectedIds((prev) =>
      prev.includes(uid) ? prev.filter((id) => id !== uid) : [...prev, uid]
    );
  };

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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = groupName.trim();
    if (!cleanName) {
      setErrorMsg('Please enter a group name.');
      return;
    }
    const members = friends.filter((f) => selectedIds.includes(f.uid));
    if (members.length === 0) {
      setErrorMsg('Select at least 1 friend to add to the group.');
      return;
    }
    setErrorMsg(null);
    setCreating(true);
    try {
      await onCreateGroup({
        name: cleanName,
        description: description.trim(),
        avatar,
        members,
      });
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not create group.');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div
      className="sheet-backdrop absolute inset-0 z-50 flex items-end justify-center bg-black/40 backdrop-blur-[2px]"
      onClick={() => {
        if (!creating) onClose();
      }}
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        onClick={(e) => e.stopPropagation()}
        className="sheet-up w-full max-h-[90dvh] flex flex-col rounded-t-[30px] bg-[var(--bg-app)] p-5 shadow-2xl safe-bottom"
      >
        <div className="flex items-center justify-between mb-3 shrink-0">
          <div className="flex items-center gap-2">
            <Users size={20} className="text-[var(--ink-brand)]" />
            <h2 className="text-[19px] font-extrabold text-[var(--ink-brand)]">
              New Group
            </h2>
          </div>
          <button
            type="button"
            disabled={creating}
            onClick={onClose}
            className="w-9 h-9 rounded-full flex items-center justify-center hover:bg-[var(--bg-peach)]"
            aria-label="Close new group dialog"
          >
            <X size={19} />
          </button>
        </div>

        <div className="textify-scroll space-y-4 pr-0.5">
          {/* Group Identity Row */}
          <div className="flex items-center gap-3.5">
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className="relative shrink-0 rounded-full pressable"
              aria-label="Choose group photo"
            >
              <Avatar src={avatar} name={groupName || 'G'} size={62} isGroup ring />
              <span className="absolute -right-0.5 -bottom-0.5 flex h-6 w-6 items-center justify-center rounded-full bg-[var(--accent)] text-white ring-2 ring-[var(--bg-app)]">
                <Camera size={12} />
              </span>
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              onChange={(e) => void handlePhotoPick(e)}
              className="hidden"
            />
            <div className="min-w-0 flex-1 space-y-2">
              <input
                type="text"
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
                maxLength={48}
                placeholder="Group name (e.g. College Squad)"
                className="w-full rounded-xl bg-[var(--bg-surface)] px-3.5 py-2.5 text-[14.5px] font-semibold text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] ring-1 ring-[var(--border-input)] focus:ring-[var(--accent)] outline-none"
              />
              <input
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                maxLength={120}
                placeholder="Short description (optional)"
                className="w-full rounded-xl bg-[var(--bg-surface)] px-3.5 py-2 text-[13px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] ring-1 ring-[var(--border-input)] focus:ring-[var(--accent)] outline-none"
              />
            </div>
          </div>

          {/* Member Picker */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[12.5px] font-bold text-[var(--ink-secondary)]">
                Add members
              </span>
              <span className="rounded-full bg-[var(--bg-peach)] px-2.5 py-0.5 text-[11.5px] font-bold text-[var(--ink-brand)] tabular-nums">
                {selectedIds.length} selected
              </span>
            </div>

            {friends.length > 0 && (
              <div className="flex items-center gap-2 rounded-full bg-[var(--bg-card)] px-3.5 py-2 ring-1 ring-[var(--border-subtle)] focus-within:ring-[var(--accent)]">
                <Search size={15} className="text-[var(--ink-muted)] shrink-0" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter friends…"
                  className="w-full bg-transparent text-[13.5px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] outline-none"
                />
              </div>
            )}

            {friends.length === 0 ? (
              <div className="rounded-2xl bg-[var(--bg-card)] p-4 text-center space-y-2.5">
                <p className="text-[13px] font-semibold text-[var(--ink-secondary)]">
                  No friends added yet
                </p>
                <p className="text-[12px] text-[var(--ink-muted)]">
                  Add friends via QR or @username first so you can include them in your group.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenAddFriend();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[var(--bg-peach)] px-4 py-2 text-[12.5px] font-bold text-[var(--ink-brand)] pressable"
                >
                  <ScanLine size={14} />
                  <span>Add friend</span>
                </button>
              </div>
            ) : filteredFriends.length === 0 ? (
              <p className="py-5 text-center text-[13px] text-[var(--ink-muted)]">
                No matching friends.
              </p>
            ) : (
              <ul className="divide-y divide-[var(--border-subtle)] rounded-2xl bg-[var(--bg-card)] px-2">
                {filteredFriends.map((f) => {
                  const checked = selectedIds.includes(f.uid);
                  return (
                    <li key={f.uid}>
                      <button
                        type="button"
                        onClick={() => toggleMember(f.uid)}
                        className="flex w-full items-center gap-3 py-2.5 px-1.5 text-left rounded-xl hover:bg-[var(--bg-peach)]/55 pressable"
                      >
                        <Avatar src={f.avatar} name={f.name} size={42} online={f.online} />
                        <div className="min-w-0 flex-1">
                          <div className="text-[14.5px] font-bold text-[var(--ink-primary)] truncate">
                            {f.name}
                          </div>
                          <div className="text-[12px] text-[var(--ink-secondary)] truncate">
                            {f.handle}
                          </div>
                        </div>
                        <span
                          className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full transition-colors ${
                            checked
                              ? 'bg-[var(--accent)] text-white'
                              : 'border-2 border-[var(--border-input)] bg-[var(--bg-surface)]'
                          }`}
                          aria-hidden="true"
                        >
                          {checked && <Check size={14} strokeWidth={3} />}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>

        {errorMsg && (
          <p
            role="alert"
            className="mt-3 rounded-xl bg-[var(--bg-danger-soft)] px-3.5 py-2 text-[12.5px] font-semibold text-[var(--danger)] shrink-0"
          >
            {errorMsg}
          </p>
        )}

        <button
          type="submit"
          disabled={creating || !groupName.trim() || selectedIds.length === 0}
          className="mt-4 flex w-full shrink-0 items-center justify-center gap-2 rounded-2xl bg-[var(--accent)] py-3 text-[15px] font-bold text-white shadow-[var(--shadow-fab)] hover:bg-[var(--accent-hover)] disabled:opacity-45 pressable"
        >
          {creating && <Loader2 size={16} className="animate-spin" />}
          <span>{creating ? 'Creating group…' : 'Create group'}</span>
        </button>
      </form>
    </div>
  );
};