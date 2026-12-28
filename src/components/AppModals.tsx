import React, { useState } from 'react';
import { X } from 'lucide-react';
import type { UserProfile } from '../types';
import { Avatar } from './Avatar';

interface ProfileEditModalProps {
  profile: UserProfile;
  onSave: (next: UserProfile) => void;
  onClose: () => void;
}

export const ProfileEditModal: React.FC<ProfileEditModalProps> = ({
  profile,
  onSave,
  onClose,
}) => {
  const [name, setName] = useState(profile.name);
  const [email, setEmail] = useState(profile.email);
  const [username, setUsername] = useState(profile.username);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    onSave({
      ...profile,
      name: name.trim(),
      email: email.trim() || profile.email,
      username: username.trim().startsWith('@')
        ? username.trim()
        : `@${username.trim() || 'user'}`,
    });
    onClose();
  };

  return (
    <div
      className="absolute inset-0 z-50 flex items-center justify-center bg-black/35 p-5 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <form
        onSubmit={handleSave}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[350px] rounded-[28px] bg-[var(--bg-app)] p-5 shadow-2xl ring-1 ring-[var(--border-subtle)] space-y-4"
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

        <div className="flex justify-center">
          <Avatar src={profile.avatar} name={name || profile.name} size={76} ring />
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
          <span className="text-[12.5px] font-bold text-[var(--ink-secondary)]">Email</span>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full rounded-xl bg-[var(--bg-surface)] px-3.5 py-2.5 text-[14.5px] text-[var(--ink-primary)] ring-1 ring-[var(--border-input)] focus:ring-[var(--accent)] outline-none"
          />
        </label>

        <label className="block space-y-1">
          <span className="text-[12.5px] font-bold text-[var(--ink-secondary)]">Username</span>
          <input
            type="text"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            className="w-full rounded-xl bg-[var(--bg-surface)] px-3.5 py-2.5 text-[14.5px] text-[var(--ink-primary)] ring-1 ring-[var(--border-input)] focus:ring-[var(--accent)] outline-none"
          />
        </label>

        <button
          type="submit"
          className="w-full rounded-2xl bg-[var(--accent)] py-3 text-[15px] font-bold text-white shadow-[var(--shadow-fab)] hover:bg-[var(--accent-hover)] pressable"
        >
          Save changes
        </button>
      </form>
    </div>
  );
};
