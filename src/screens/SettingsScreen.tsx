import React, { useState } from 'react';
import {
  ArrowLeft,
  Bell,
  ChevronRight,
  Database,
  Globe,
  HelpCircle,
  Info,
  Lock,
  LogOut,
  MessageSquareText,
  MonitorSmartphone,
  Palette,
  Pencil,
  QrCode,
  ShieldCheck,
  Trash2,
  UserRound,
  X,
} from 'lucide-react';
import type { AppSettings, FontSizeMode, ThemeMode, UserProfile } from '../types';
import { APP_VERSION } from '../data/seed';
import { formatBytes, getLocalStorageUsageBytes } from '../services/storage';
import {
  isSystemNotificationsEnabled,
  requestSystemNotificationPermission,
  showSystemNotification,
} from '../services/notifications';
import { Avatar } from '../components/Avatar';
import { TextifyLogo } from '../components/TextifyLogo';

type SettingSheetId =
  | 'account'
  | 'privacy'
  | 'security'
  | 'chats'
  | 'notifications'
  | 'appearance'
  | 'storage'
  | 'devices'
  | 'language'
  | 'help'
  | 'about'
  | null;

interface SettingsScreenProps {
  profile: UserProfile;
  settings: AppSettings;
  blockedCount: number;
  onBack: () => void;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onEditProfile: () => void;
  onOpenQr: () => void;
  onClearAllChats: () => void;
  onResetApp: () => void;
  onDeleteAccount: () => Promise<void>;
  onSendPasswordReset: () => void;
  onToast: (msg: string) => void;
  hasMiniCallBar?: boolean;
}

const LANGUAGES = ['English', 'हिन्दी (Hindi)', 'Español', 'Français', 'Deutsch'];

const ToggleRow: React.FC<{
  title: string;
  desc: string;
  value: boolean;
  onChange: (next: boolean) => void;
}> = ({ title, desc, value, onChange }) => (
  <button
    type="button"
    role="switch"
    aria-checked={value}
    onClick={() => onChange(!value)}
    className="flex w-full items-center justify-between gap-4 py-3 text-left"
  >
    <div className="min-w-0">
      <div className="text-[14.5px] font-semibold text-[var(--ink-primary)]">{title}</div>
      <div className="text-[12.5px] text-[var(--ink-secondary)] mt-0.5">{desc}</div>
    </div>
    <span
      className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full transition-colors ${
        value ? 'bg-[var(--accent)]' : 'bg-[var(--bg-pill)]'
      }`}
    >
      <span
        className={`inline-block h-5 w-5 rounded-full bg-white shadow-sm transition-transform ${
          value ? 'translate-x-6' : 'translate-x-1'
        }`}
      />
    </span>
  </button>
);

export const SettingsScreen: React.FC<SettingsScreenProps> = ({
  profile,
  settings,
  blockedCount,
  onBack,
  onUpdateSettings,
  onEditProfile,
  onOpenQr,
  onClearAllChats,
  onResetApp,
  onDeleteAccount,
  onSendPasswordReset,
  onToast,
  hasMiniCallBar = false,
}) => {
  const [sheet, setSheet] = useState<SettingSheetId>(null);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [confirmDeleteAcc, setConfirmDeleteAcc] = useState(false);
  const [deletingAcc, setDeletingAcc] = useState(false);
  const [deleteErr, setDeleteErr] = useState<string | null>(null);

  const items: {
    id: Exclude<SettingSheetId, null>;
    title: string;
    subtitle: string;
    Icon: React.FC<{ size?: number; strokeWidth?: number; className?: string }>;
  }[] = [
    {
      id: 'account',
      title: 'Account',
      subtitle: 'Email, username, password, account deletion',
      Icon: UserRound,
    },
    {
      id: 'privacy',
      title: 'Privacy',
      subtitle: 'Last seen, online visibility, blocked users',
      Icon: ShieldCheck,
    },
    {
      id: 'security',
      title: 'Security',
      subtitle: 'App lock, login sessions, two-step verification',
      Icon: Lock,
    },
    {
      id: 'chats',
      title: 'Chats',
      subtitle: 'Wallpaper, font size, chat history',
      Icon: MessageSquareText,
    },
    {
      id: 'notifications',
      title: 'Notifications',
      subtitle: 'Message sounds, vibration, call alerts',
      Icon: Bell,
    },
    {
      id: 'appearance',
      title: 'Appearance',
      subtitle: 'Light mode, dark mode, system theme',
      Icon: Palette,
    },
    {
      id: 'storage',
      title: 'Storage and data',
      subtitle: 'Media downloads, cache, data usage',
      Icon: Database,
    },
    {
      id: 'devices',
      title: 'Linked devices',
      subtitle: 'Manage connected devices',
      Icon: MonitorSmartphone,
    },
    {
      id: 'language',
      title: 'Language',
      subtitle: 'Change application language',
      Icon: Globe,
    },
    {
      id: 'help',
      title: 'Help and support',
      subtitle: 'Report bugs, FAQs, contact support',
      Icon: HelpCircle,
    },
    {
      id: 'about',
      title: 'About Textify',
      subtitle: 'App version, privacy policy, terms',
      Icon: Info,
    },
  ];

  const renderSheetBody = () => {
    switch (sheet) {
      case 'account':
        return (
          <div className="space-y-3">
            <div className="rounded-2xl bg-[var(--bg-card)] p-4 space-y-2 text-[14px]">
              <div className="flex justify-between">
                <span className="text-[var(--ink-secondary)]">Name</span>
                <span className="font-semibold text-[var(--ink-primary)]">{profile.name}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--ink-secondary)]">Email</span>
                <span className="font-semibold text-[var(--ink-primary)]">{profile.email}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--ink-secondary)]">Username</span>
                <span className="font-semibold text-[var(--ink-primary)]">{profile.username}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[var(--ink-secondary)]">Email status</span>
                <span
                  className={`font-bold ${
                    profile.emailVerified ? 'text-[var(--online)]' : 'text-[var(--danger)]'
                  }`}
                >
                  {profile.emailVerified ? 'Verified' : 'Unverified'}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                setSheet(null);
                onEditProfile();
              }}
              className="w-full rounded-2xl bg-[var(--bg-peach)] py-3 text-[14.5px] font-bold text-[var(--ink-brand)] pressable"
            >
              Edit profile &amp; photo
            </button>
            <button
              type="button"
              onClick={() => {
                onSendPasswordReset();
                setSheet(null);
              }}
              className="w-full rounded-2xl bg-[var(--bg-card)] py-3 text-[14px] font-semibold text-[var(--ink-primary)] pressable"
            >
              Send password reset email
            </button>
            <button
              type="button"
              onClick={() => {
                setDeleteErr(null);
                setSheet(null);
                setConfirmDeleteAcc(true);
              }}
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[var(--bg-danger-soft)] py-3 text-[14px] font-bold text-[var(--danger)] pressable"
            >
              <Trash2 size={16} />
              <span>Delete account</span>
            </button>
            <p className="text-[12.5px] text-[var(--ink-muted)] text-center">
              Synced with Firebase Auth &amp; Cloud Firestore (textify-9ba00).
            </p>
          </div>
        );
      case 'privacy':
        return (
          <div className="divide-y divide-[var(--border-subtle)]">
            <ToggleRow
              title="Read receipts"
              desc="Show orange double checkmarks when messages are read"
              value={settings.readReceipts}
              onChange={(v) => onUpdateSettings({ readReceipts: v })}
            />
            <ToggleRow
              title="Last seen & online"
              desc="Share your active presence with contacts"
              value={settings.lastSeenVisible}
              onChange={(v) => onUpdateSettings({ lastSeenVisible: v })}
            />
            <div className="flex items-center justify-between py-3">
              <div>
                <div className="text-[14.5px] font-semibold text-[var(--ink-primary)]">
                  Blocked users
                </div>
                <div className="text-[12.5px] text-[var(--ink-secondary)]">
                  Managed from Call info or Chat options
                </div>
              </div>
              <span className="rounded-full bg-[var(--bg-peach)] px-3 py-1 text-[12.5px] font-bold text-[var(--ink-brand)] tabular-nums">
                {blockedCount}
              </span>
            </div>
          </div>
        );
      case 'security':
        return (
          <div className="divide-y divide-[var(--border-subtle)]">
            <ToggleRow
              title="App lock"
              desc="Require device PIN/biometric when opening Textify"
              value={settings.appLock}
              onChange={(v) => onUpdateSettings({ appLock: v })}
            />
            <ToggleRow
              title="Two-step verification"
              desc="Extra PIN protection for account changes"
              value={settings.twoStep}
              onChange={(v) => onUpdateSettings({ twoStep: v })}
            />
          </div>
        );
      case 'chats':
        return (
          <div className="space-y-4">
            <ToggleRow
              title="Warm wave wallpaper"
              desc="Subtle peach ribbons behind chat bubbles"
              value={settings.chatWallpaper}
              onChange={(v) => onUpdateSettings({ chatWallpaper: v })}
            />
            <div>
              <div className="text-[13.5px] font-bold text-[var(--ink-primary)] mb-2">
                Message font size
              </div>
              <div className="grid grid-cols-3 gap-2">
                {(['small', 'medium', 'large'] as FontSizeMode[]).map((fs) => (
                  <button
                    key={fs}
                    type="button"
                    onClick={() => onUpdateSettings({ fontSize: fs })}
                    className={`rounded-xl py-2.5 text-[13.5px] font-semibold capitalize pressable ${
                      settings.fontSize === fs
                        ? 'bg-[var(--accent)] text-white'
                        : 'bg-[var(--bg-card)] text-[var(--ink-primary)]'
                    }`}
                  >
                    {fs}
                  </button>
                ))}
              </div>
            </div>
            <button
              type="button"
              onClick={() => {
                onClearAllChats();
                setSheet(null);
              }}
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[var(--bg-danger-soft)] py-3 text-[14px] font-bold text-[var(--danger)] pressable"
            >
              <Trash2 size={16} />
              <span>Clear all message history</span>
            </button>
          </div>
        );
      case 'notifications': {
        const sysEnabled = isSystemNotificationsEnabled();
        return (
          <div className="space-y-3">
            <div className="divide-y divide-[var(--border-subtle)]">
              <ToggleRow
                title="Message sounds"
                desc="Play chime for incoming messages"
                value={settings.messageSounds}
                onChange={(v) => onUpdateSettings({ messageSounds: v })}
              />
              <ToggleRow
                title="Vibration"
                desc="Haptic pulse for new chats and calls"
                value={settings.vibration}
                onChange={(v) => onUpdateSettings({ vibration: v })}
              />
              <ToggleRow
                title="Call alerts"
                desc="Incoming voice & video alert banner"
                value={settings.callAlerts}
                onChange={(v) => onUpdateSettings({ callAlerts: v })}
              />
            </div>

            <div className="rounded-2xl bg-[var(--bg-card)] p-3.5 flex items-center justify-between gap-3">
              <div>
                <div className="text-[13.5px] font-bold text-[var(--ink-primary)]">
                  System notifications
                </div>
                <div className="text-[12px] text-[var(--ink-secondary)]">
                  {sysEnabled ? 'Allowed on this device' : 'Blocked — tap Enable to allow'}
                </div>
              </div>
              {!sysEnabled ? (
                <button
                  type="button"
                  onClick={() => {
                    requestSystemNotificationPermission();
                    onToast('Grant notification permission if prompted');
                  }}
                  className="rounded-full bg-[var(--accent)] px-3.5 py-1.5 text-[12px] font-bold text-white pressable"
                >
                  Enable
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    showSystemNotification({
                      title: 'Textify test notification',
                      body: 'Message alerts are working!',
                    });
                    onToast('Test notification sent');
                  }}
                  className="rounded-full bg-[var(--bg-peach)] px-3.5 py-1.5 text-[12px] font-bold text-[var(--ink-brand)] pressable"
                >
                  Test
                </button>
              )}
            </div>

            <p className="text-[12px] text-[var(--ink-muted)] leading-snug">
              Alerts appear instantly while Textify is open or running in the background. Note: waking a fully force-closed app requires Firebase Blaze / FCM push server.
            </p>
          </div>
        );
      }
      case 'appearance':
        return (
          <div className="grid grid-cols-3 gap-2.5">
            {(['light', 'dark', 'system'] as ThemeMode[]).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => {
                  onUpdateSettings({ theme: mode });
                  onToast(`Theme switched to ${mode}`);
                }}
                className={`rounded-2xl py-4 text-[14px] font-bold capitalize ring-1 transition-colors pressable ${
                  settings.theme === mode
                    ? 'bg-[var(--bg-peach)] text-[var(--ink-brand)] ring-[var(--accent)]'
                    : 'bg-[var(--bg-card)] text-[var(--ink-primary)] ring-transparent hover:bg-[var(--bg-peach)]/50'
                }`}
              >
                {mode}
              </button>
            ))}
          </div>
        );
      case 'storage':
        return (
          <div className="space-y-4">
            <div className="rounded-2xl bg-[var(--bg-card)] p-4 flex items-center justify-between">
              <div>
                <div className="text-[13px] font-medium text-[var(--ink-secondary)]">
                  On-device localStorage used
                </div>
                <div className="text-[22px] font-extrabold text-[var(--ink-brand)] tabular-nums mt-0.5">
                  {formatBytes(getLocalStorageUsageBytes())}
                </div>
              </div>
              <Database size={26} className="text-[var(--accent)]" />
            </div>
            <ToggleRow
              title="Auto-download on Wi-Fi"
              desc="Keep mobile data usage near zero"
              value={settings.autoDownloadWifi}
              onChange={(v) => onUpdateSettings({ autoDownloadWifi: v })}
            />
            <button
              type="button"
              onClick={() => {
                onToast('Local cache refreshed');
                setSheet(null);
              }}
              className="w-full rounded-2xl bg-[var(--bg-peach)] py-3 text-[14px] font-bold text-[var(--ink-brand)] pressable"
            >
              Optimize local cache
            </button>
          </div>
        );
      case 'devices':
        return (
          <div className="space-y-3">
            <div className="rounded-2xl bg-[var(--bg-card)] p-4 flex items-center gap-3">
              <span className="w-10 h-10 rounded-xl bg-[var(--bg-peach)] text-[var(--ink-brand)] flex items-center justify-center">
                <MonitorSmartphone size={20} />
              </span>
              <div className="flex-1 min-w-0">
                <div className="text-[14.5px] font-bold text-[var(--ink-primary)]">
                  This device (Active)
                </div>
                <div className="text-[12.5px] text-[var(--ink-secondary)]">
                  Synced with Firebase Auth &amp; Cloud Firestore
                </div>
              </div>
            </div>
            <p className="text-[12.5px] text-[var(--ink-muted)] text-center">
              Synced across all signed-in devices via Cloud Firestore (Mumbai asia-south1).
            </p>
          </div>
        );
      case 'language':
        return (
          <div className="space-y-1.5">
            {LANGUAGES.map((lang) => (
              <button
                key={lang}
                type="button"
                onClick={() => {
                  onUpdateSettings({ language: lang });
                  onToast(`Language set to ${lang}`);
                  setSheet(null);
                }}
                className={`flex w-full items-center justify-between rounded-xl px-4 py-3 text-[14.5px] font-semibold pressable ${
                  settings.language === lang
                    ? 'bg-[var(--bg-peach)] text-[var(--ink-brand)]'
                    : 'bg-[var(--bg-card)] text-[var(--ink-primary)] hover:bg-[var(--bg-peach)]/50'
                }`}
              >
                <span>{lang}</span>
                {settings.language === lang && (
                  <span className="text-[12px] font-bold text-[var(--accent)]">Active</span>
                )}
              </button>
            ))}
          </div>
        );
      case 'help':
        return (
          <div className="space-y-3 text-[13.5px] text-[var(--ink-secondary)]">
            <div className="rounded-2xl bg-[var(--bg-card)] p-4">
              <div className="font-bold text-[var(--ink-primary)]">Is Firebase connected?</div>
              <p className="mt-1">
                Yes — connected to <code className="font-semibold text-[var(--ink-brand)]">textify-9ba00</code>{' '}
                (Mumbai <code className="font-semibold text-[var(--ink-brand)]">asia-south1</code>) with Auth, Firestore, WebRTC calling, QR friends, stickers, and inline file sending (≤ 700 KB free).
              </p>
            </div>
            <div className="rounded-2xl bg-[var(--bg-card)] p-4">
              <div className="font-bold text-[var(--ink-primary)]">How do calls work?</div>
              <p className="mt-1">
                Voice and video calls connect directly peer-to-peer via WebRTC with Firestore signaling (works on Wi-Fi &amp; mobile data).
              </p>
            </div>
          </div>
        );
      case 'about':
        return (
          <div className="flex flex-col items-center text-center space-y-3 py-2">
            <TextifyLogo size={54} />
            <div>
              <div className="text-[22px] font-extrabold text-[var(--ink-brand)]">Textify</div>
              <div className="text-[13.5px] text-[var(--ink-secondary)]">
                Simple. Private. Fast. · Version {APP_VERSION}
              </div>
            </div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-[var(--bg-peach)] px-3.5 py-1 text-[12px] font-bold text-[var(--ink-brand)]">
              Firebase Connected · textify-9ba00
            </div>
          </div>
        );
      default:
        return null;
    }
  };

  return (
    <div className="relative flex flex-1 flex-col bg-[var(--bg-app)] overflow-hidden">
      {/* Header */}
      <header
        className={`${
          hasMiniCallBar ? 'pt-3' : 'safe-top'
        } px-3 pb-3 flex items-center gap-2 bg-[var(--bg-app)] shrink-0`}
      >
        <button
          type="button"
          onClick={onBack}
          className="w-10 h-10 rounded-full flex items-center justify-center text-[var(--ink-primary)] hover:bg-[var(--bg-peach)] pressable"
          aria-label="Back"
        >
          <ArrowLeft size={21} strokeWidth={2.2} />
        </button>
        <h1 className="text-[22px] font-extrabold tracking-[-0.02em] text-[var(--ink-primary)]">
          Settings
        </h1>
      </header>

      <main className="textify-scroll flex-1 px-4 pb-8">
        {/* Profile Card matching Settings mockup */}
        <section className="flex items-center gap-3.5 rounded-[24px] bg-[var(--bg-card)] p-4 mb-3">
          <Avatar src={profile.avatar} name={profile.name} size={74} />

          <div className="min-w-0 flex-1">
            <h2 className="text-[19px] font-extrabold tracking-[-0.015em] text-[var(--ink-primary)] truncate leading-snug">
              {profile.name}
            </h2>
            <p className="text-[13.5px] text-[var(--ink-secondary)] truncate">
              {profile.email}
            </p>
            <button
              type="button"
              onClick={onEditProfile}
              className="mt-2.5 inline-flex items-center gap-1.5 rounded-full bg-[var(--bg-peach)] px-3.5 py-1.5 text-[13px] font-bold text-[var(--ink-brand)] hover:bg-[var(--bg-peach-strong)] pressable"
            >
              <Pencil size={13} strokeWidth={2.2} aria-hidden="true" />
              <span>Edit Profile</span>
            </button>
          </div>

          <div className="h-12 w-px bg-[var(--border-subtle)] shrink-0" aria-hidden="true" />

          <button
            type="button"
            onClick={onOpenQr}
            className="w-11 h-11 rounded-xl flex items-center justify-center text-[var(--ink-primary)] hover:bg-[var(--bg-peach)] shrink-0 pressable"
            aria-label="View your QR code"
          >
            <QrCode size={25} strokeWidth={1.9} />
          </button>
        </section>

        {/* All 11 Exact Settings Rows */}
        <ul className="divide-y divide-[var(--border-subtle)]">
          {items.map(({ id, title, subtitle, Icon }) => (
            <li key={id}>
              <button
                type="button"
                onClick={() => setSheet(id)}
                className="flex w-full items-center gap-3.5 py-3 text-left rounded-xl hover:bg-[var(--bg-card)]/70 px-1 -mx-1 pressable"
              >
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] bg-[var(--bg-peach)] text-[var(--ink-brand)]">
                  <Icon size={20} strokeWidth={2} />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-[15.5px] font-bold text-[var(--ink-primary)] leading-snug">
                    {title}
                  </div>
                  <div className="text-[12.5px] text-[var(--ink-secondary)] truncate mt-0.5">
                    {subtitle}
                  </div>
                </div>
                <ChevronRight size={18} className="text-[var(--ink-muted)] shrink-0" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>

        {/* Red-blush Log out Pill Button */}
        <button
          type="button"
          onClick={() => setConfirmLogout(true)}
          className="mt-5 flex w-full items-center gap-3 rounded-2xl bg-[var(--bg-danger-soft)] px-4 py-3.5 text-left text-[var(--danger)] hover:opacity-90 pressable"
        >
          <LogOut size={20} strokeWidth={2.2} aria-hidden="true" />
          <span className="text-[15.5px] font-bold">Log out</span>
        </button>

        <footer className="mt-5 text-center text-[12.5px] font-medium text-[var(--ink-muted)]">
          Textify · Version {APP_VERSION}
        </footer>
      </main>

      {/* Setting Detail Bottom Sheet */}
      {sheet && (
        <div
          className="absolute inset-0 z-40 flex items-end justify-center bg-black/30 backdrop-blur-[2px]"
          onClick={() => setSheet(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-h-[82%] flex flex-col rounded-t-[28px] bg-[var(--bg-app)] p-5 shadow-2xl safe-bottom"
          >
            <div className="flex items-center justify-between mb-4 shrink-0">
              <h2 className="text-[19px] font-extrabold text-[var(--ink-brand)] capitalize">
                {items.find((i) => i.id === sheet)?.title}
              </h2>
              <button
                type="button"
                onClick={() => setSheet(null)}
                className="w-9 h-9 rounded-full flex items-center justify-center text-[var(--ink-primary)] hover:bg-[var(--bg-peach)]"
                aria-label="Close panel"
              >
                <X size={19} />
              </button>
            </div>
            <div className="textify-scroll">{renderSheetBody()}</div>
          </div>
        </div>
      )}

      {/* Delete Account Confirmation */}
      {confirmDeleteAcc && (
        <div
          className="absolute inset-0 z-50 flex items-center justify-center bg-black/35 p-5 backdrop-blur-[2px]"
          onClick={() => {
            if (!deletingAcc) setConfirmDeleteAcc(false);
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[330px] rounded-3xl bg-[var(--bg-surface)] p-6 text-center shadow-2xl ring-1 ring-[var(--border-subtle)]"
          >
            <h2 className="text-[19px] font-extrabold text-[var(--danger)]">
              Delete account permanently?
            </h2>
            <p className="mt-2 text-[13.5px] text-[var(--ink-secondary)]">
              This removes your profile, frees your {profile.username} handle, and deletes your login so friends cannot send requests to it anymore.
            </p>
            {deleteErr && (
              <p className="mt-3 rounded-xl bg-[var(--bg-danger-soft)] px-3 py-2 text-[12px] font-semibold text-[var(--danger)]">
                {deleteErr}
              </p>
            )}
            <div className="mt-5 grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={deletingAcc}
                onClick={() => setConfirmDeleteAcc(false)}
                className="rounded-xl bg-[var(--bg-card)] py-2.5 text-[14px] font-bold text-[var(--ink-primary)] disabled:opacity-50 pressable"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deletingAcc}
                onClick={async () => {
                  setDeletingAcc(true);
                  setDeleteErr(null);
                  try {
                    await onDeleteAccount();
                    setConfirmDeleteAcc(false);
                  } catch (err) {
                    setDeleteErr(err instanceof Error ? err.message : 'Could not delete account.');
                  } finally {
                    setDeletingAcc(false);
                  }
                }}
                className="rounded-xl bg-[var(--danger)] py-2.5 text-[14px] font-bold text-white disabled:opacity-60 pressable"
              >
                {deletingAcc ? 'Deleting…' : 'Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Logout / Reset Demo Confirmation */}
      {confirmLogout && (
        <div
          className="absolute inset-0 z-50 flex items-center justify-center bg-black/35 p-5 backdrop-blur-[2px]"
          onClick={() => setConfirmLogout(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[330px] rounded-3xl bg-[var(--bg-surface)] p-6 text-center shadow-2xl ring-1 ring-[var(--border-subtle)]"
          >
            <h2 className="text-[19px] font-extrabold text-[var(--ink-brand)]">
              Log out of Textify?
            </h2>
            <p className="mt-2 text-[13.5px] text-[var(--ink-secondary)]">
              Your chats, friends, and call history stay safely saved in Firebase. Sign back in anytime.
            </p>
            <div className="mt-5 grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setConfirmLogout(false)}
                className="rounded-xl bg-[var(--bg-card)] py-2.5 text-[14px] font-bold text-[var(--ink-primary)] pressable"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirmLogout(false);
                  onResetApp();
                }}
                className="rounded-xl bg-[var(--danger)] py-2.5 text-[14px] font-bold text-white pressable"
              >
                Log out
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};