import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Loader2,
  LogOut,
  RefreshCw,
  Search,
  ShieldCheck,
  ShieldOff,
  Trash2,
  UserRound,
  X,
} from 'lucide-react';
import {
  adminDeleteUser,
  adminListUsers,
  type AdminUserRow,
} from '../services/adminService';

interface AdminPanelProps {
  token: string;
  onLogout: () => void;
  onToast: (msg: string) => void;
}

export const AdminPanel: React.FC<AdminPanelProps> = ({ token, onLogout, onToast }) => {
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [confirmUser, setConfirmUser] = useState<AdminUserRow | null>(null);
  const [deletingUid, setDeletingUid] = useState<string | null>(null);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const list = await adminListUsers(token);
      setUsers(list);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load users';
      setErrorMsg(msg);
      if (msg.toLowerCase().includes('expired') || msg.toLowerCase().includes('invalid admin')) {
        onToast('Admin session expired. Please sign in again.');
        onLogout();
      }
    } finally {
      setLoading(false);
    }
  }, [token, onLogout, onToast]);

  useEffect(() => {
    void loadUsers();
  }, [loadUsers]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return users;
    return users.filter(
      (u) =>
        u.name.toLowerCase().includes(q) ||
        u.username.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.uid.toLowerCase().includes(q)
    );
  }, [users, query]);

  const activeCount = useMemo(() => users.filter((u) => !u.deleted).length, [users]);
  const deletedCount = users.length - activeCount;

  const handleConfirmDelete = async () => {
    if (!confirmUser) return;
    const target = confirmUser;
    setDeletingUid(target.uid);
    try {
      const res = await adminDeleteUser(token, target.uid);
      setUsers((prev) =>
        prev.map((u) =>
          u.uid === target.uid
            ? {
                ...u,
                deleted: true,
                online: false,
                name: 'Deleted Account',
                username: '',
                email: '',
              }
            : u
        )
      );
      setConfirmUser(null);
      onToast(
        `Deleted ${target.name} (Auth: ${res.authDeleted ? 'yes' : 'partial'}, devices cleared: ${res.devicesRemoved})`
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Delete failed');
    } finally {
      setDeletingUid(null);
    }
  };

  return (
    <div className="screen-enter relative flex flex-1 flex-col bg-[var(--bg-app)] overflow-hidden">
      {/* Header */}
      <header className="safe-top shrink-0 border-b border-[var(--border-subtle)] bg-[var(--bg-surface)]/95 px-4 pb-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[var(--bg-peach)] text-[var(--accent)]">
              <ShieldCheck size={22} strokeWidth={2.2} />
            </div>
            <div className="min-w-0">
              <h1 className="text-[19px] font-extrabold tracking-[-0.02em] text-[var(--ink-brand)] leading-tight truncate">
                Admin Panel
              </h1>
              <p className="text-[11.5px] font-semibold text-[var(--ink-secondary)] truncate">
                Users only · {activeCount} active · {deletedCount} deleted
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => void loadUsers()}
              disabled={loading}
              aria-label="Refresh user list"
              className="flex h-10 w-10 items-center justify-center rounded-full text-[var(--ink-primary)] hover:bg-[var(--bg-peach)] disabled:opacity-45 pressable"
            >
              <RefreshCw size={18} className={loading ? 'animate-spin' : ''} />
            </button>
            <button
              type="button"
              onClick={onLogout}
              aria-label="Exit admin panel"
              className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[var(--bg-peach)] px-3 text-[12.5px] font-bold text-[var(--ink-brand)] pressable"
            >
              <LogOut size={14} />
              <span>Exit</span>
            </button>
          </div>
        </div>

        {/* Privacy Notice */}
        <div className="mt-2.5 flex items-center gap-2 rounded-xl bg-[var(--bg-card)] px-3 py-2 text-[11.5px] font-semibold text-[var(--ink-secondary)] ring-1 ring-[var(--border-subtle)]">
          <ShieldOff size={14} className="shrink-0 text-[var(--accent)]" />
          <span>Privacy enforced on server: Admin cannot view chats, media, or messages.</span>
        </div>

        {/* Search */}
        <div className="mt-2.5 flex items-center gap-2 rounded-2xl bg-[var(--bg-app)] px-3.5 py-2 ring-1 ring-[var(--border-input)] focus-within:ring-[var(--accent)]">
          <Search size={16} className="shrink-0 text-[var(--ink-muted)]" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search name, @username, email, or UID…"
            className="w-full min-w-0 bg-transparent text-[13.5px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="text-[var(--ink-muted)] hover:text-[var(--ink-primary)]"
            >
              <X size={15} />
            </button>
          )}
        </div>
      </header>

      {/* List */}
      <main className="textify-scroll flex-1 px-4 py-3 space-y-2 safe-bottom">
        {loading && users.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-16 gap-2 text-[var(--ink-secondary)]">
            <Loader2 size={24} className="animate-spin text-[var(--accent)]" />
            <span className="text-[13.5px] font-semibold">Loading users…</span>
          </div>
        ) : errorMsg ? (
          <div className="rounded-2xl bg-[var(--bg-danger-soft)] p-4 text-center">
            <p className="text-[13.5px] font-bold text-[var(--danger)]">{errorMsg}</p>
            <button
              type="button"
              onClick={() => void loadUsers()}
              className="mt-3 rounded-full bg-[var(--accent)] px-4 py-1.5 text-[12.5px] font-bold text-white pressable"
            >
              Retry
            </button>
          </div>
        ) : filtered.length === 0 ? (
          <div className="py-16 text-center text-[13.5px] font-semibold text-[var(--ink-muted)]">
            No matching users found.
          </div>
        ) : (
          filtered.map((user) => (
            <div
              key={user.uid}
              className={`flex items-center gap-3 rounded-2xl p-3 ring-1 ${
                user.deleted
                  ? 'bg-[var(--bg-card)]/65 ring-[var(--border-subtle)] opacity-70'
                  : 'bg-[var(--bg-surface)] ring-[var(--border-subtle)] shadow-[var(--shadow-soft)]'
              }`}
            >
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--bg-peach)] text-[var(--ink-brand)]">
                <UserRound size={20} />
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <span className="text-[14.5px] font-bold text-[var(--ink-primary)] truncate">
                    {user.name}
                  </span>
                  {user.deleted ? (
                    <span className="shrink-0 rounded-full bg-[var(--bg-danger-soft)] px-2 py-0.5 text-[10px] font-extrabold text-[var(--danger)]">
                      Deleted
                    </span>
                  ) : user.online ? (
                    <span
                      className="inline-block h-2 w-2 shrink-0 rounded-full bg-[var(--online)]"
                      title="Online"
                    />
                  ) : null}
                </div>
                {!user.deleted && (
                  <div className="text-[12px] font-medium text-[var(--ink-secondary)] truncate">
                    {user.username || 'No handle'}
                    {user.email ? ` · ${user.email}` : ''}
                  </div>
                )}
                <div className="text-[10.5px] font-mono text-[var(--ink-muted)] truncate mt-0.5">
                  UID: {user.uid}
                </div>
              </div>

              {!user.deleted && (
                <button
                  type="button"
                  disabled={deletingUid === user.uid}
                  onClick={() => setConfirmUser(user)}
                  className="inline-flex h-9 shrink-0 items-center gap-1 rounded-full bg-[var(--bg-danger-soft)] px-3 text-[12px] font-bold text-[var(--danger)] disabled:opacity-45 pressable"
                >
                  <Trash2 size={14} />
                  <span>Delete</span>
                </button>
              )}
            </div>
          ))
        )}
      </main>

      {/* Delete Confirmation Sheet */}
      {confirmUser && (
        <div
          className="sheet-backdrop absolute inset-0 z-50 flex items-end justify-center bg-black/40 backdrop-blur-[2px]"
          onClick={() => !deletingUid && setConfirmUser(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="sheet-up w-full rounded-t-[28px] bg-[var(--bg-app)] p-5 shadow-2xl safe-bottom space-y-3"
          >
            <h2 className="text-[18px] font-extrabold text-[var(--ink-brand)] text-center">
              Delete {confirmUser.name}?
            </h2>
            <p className="text-[13px] text-[var(--ink-secondary)] text-center leading-relaxed">
              This permanently removes their Firebase Auth login, releases{' '}
              <strong>{confirmUser.username || 'their handle'}</strong>, marks their profile as
              Deleted Account, and clears their push device tokens. No chats or messages are read
              or accessed.
            </p>
            <div className="rounded-xl bg-[var(--bg-card)] px-3 py-2 text-[11.5px] font-mono text-[var(--ink-muted)] text-center break-all">
              {confirmUser.email || confirmUser.uid}
            </div>
            <button
              type="button"
              disabled={Boolean(deletingUid)}
              onClick={() => void handleConfirmDelete()}
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[var(--danger)] py-3.5 text-[14.5px] font-bold text-white disabled:opacity-60 pressable"
            >
              {deletingUid ? (
                <Loader2 size={17} className="animate-spin" />
              ) : (
                <Trash2 size={17} />
              )}
              <span>{deletingUid ? 'Deleting user…' : 'Permanently delete user'}</span>
            </button>
            <button
              type="button"
              disabled={Boolean(deletingUid)}
              onClick={() => setConfirmUser(null)}
              className="w-full rounded-2xl bg-[var(--bg-surface)] py-3 text-[14px] font-bold text-[var(--ink-secondary)] ring-1 ring-[var(--border-subtle)] pressable"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
