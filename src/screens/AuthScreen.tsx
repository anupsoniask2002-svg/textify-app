import React, { useEffect, useRef, useState } from 'react';
import {
  AtSign,
  Camera,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  LogOut,
  Mail,
  MailCheck,
  RefreshCw,
  UserRound,
} from 'lucide-react';
import { SplashWaves, TextifyLogo } from '../components/TextifyLogo';
import { Avatar } from '../components/Avatar';
import { compressAvatarFile, detectEmailTypo } from '../services/imageUtils';

interface AuthScreenProps {
  /** When non-null, user is signed in but has not clicked their verification link yet */
  verifyEmail?: string | null;
  onLogin: (email: string, password: string) => Promise<void>;
  onSignup: (input: {
    name: string;
    username: string;
    email: string;
    password: string;
    avatar?: string;
  }) => Promise<void>;
  onResetPassword: (email: string) => Promise<void>;
  onCheckVerified?: () => Promise<boolean>;
  onResendVerification?: () => Promise<void>;
  onSignOutUnverified?: () => Promise<void>;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  verifyEmail = null,
  onLogin,
  onSignup,
  onResetPassword,
  onCheckVerified,
  onResendVerification,
  onSignOutUnverified,
}) => {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [avatar, setAvatar] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [loading, setLoading] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const avatarInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (cooldown <= 0) return;
    const id = window.setInterval(() => setCooldown((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearInterval(id);
  }, [cooldown]);

  const typoSuggestion =
    email.trim().toLowerCase() === 'admin' ? null : detectEmailTypo(email);

  const friendlyError = (err: unknown): string => {
    const raw = err instanceof Error ? err.message : String(err);
    if (raw.includes('auth/email-already-in-use'))
      return 'That email is already registered. Try logging in or resetting your password.';
    if (raw.includes('auth/invalid-credential') || raw.includes('auth/wrong-password'))
      return 'Incorrect email or password. Double-check spelling (e.g. .com vs .cm) and capitalization.';
    if (raw.includes('auth/user-not-found')) return 'No account found with that email.';
    if (raw.includes('auth/weak-password')) return 'Password must be at least 6 characters.';
    if (raw.includes('auth/invalid-email')) return 'Please enter a valid email address.';
    if (raw.includes('auth/too-many-requests'))
      return 'Too many attempts. Please wait a minute and try again.';
    if (raw.includes('auth/network-request-failed'))
      return 'Network error. Check your internet connection and try again.';
    return raw.replace('Firebase: ', '');
  };

  const handleAvatarPick = async (e: React.ChangeEvent<HTMLInputElement>) => {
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
    setErrorMsg(null);
    setInfoMsg(null);
    const cleanEmail = email.trim().toLowerCase();
    setEmail(cleanEmail);
    setLoading(true);
    try {
      if (mode === 'login') {
        await onLogin(cleanEmail, password);
      } else {
        if (!name.trim()) throw new Error('Please enter your full name.');
        const handle = username.trim() || name.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
        await onSignup({
          name: name.trim(),
          username: handle,
          email: cleanEmail,
          password,
          avatar,
        });
        setCooldown(30);
      }
    } catch (err) {
      setErrorMsg(friendlyError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleForgot = async () => {
    setErrorMsg(null);
    setInfoMsg(null);
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail) {
      setErrorMsg('Enter your email above first, then tap Forgot password.');
      return;
    }
    setEmail(cleanEmail);
    setLoading(true);
    try {
      await onResetPassword(cleanEmail);
      setInfoMsg(
        `If ${cleanEmail} has a Textify account, a reset link is on the way. Check your Inbox and Spam/Junk folder.`
      );
    } catch (err) {
      setErrorMsg(friendlyError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleCheckVerifiedClick = async () => {
    if (!onCheckVerified) return;
    setErrorMsg(null);
    setInfoMsg(null);
    setLoading(true);
    try {
      const ok = await onCheckVerified();
      if (!ok) {
        setErrorMsg(
          'Your email is not verified yet. Open the link we sent (also check Spam/Junk), then tap again.'
        );
      }
    } catch (err) {
      setErrorMsg(friendlyError(err));
    } finally {
      setLoading(false);
    }
  };

  const handleResendClick = async () => {
    if (!onResendVerification || cooldown > 0) return;
    setErrorMsg(null);
    setInfoMsg(null);
    setLoading(true);
    try {
      await onResendVerification();
      setCooldown(30);
      setInfoMsg('Verification email resent! Check Inbox and Spam/Junk.');
    } catch (err) {
      setErrorMsg(friendlyError(err));
    } finally {
      setLoading(false);
    }
  };

  // Dedicated Email Verification Gate Screen
  if (verifyEmail) {
    return (
      <div className="relative flex flex-1 flex-col bg-[var(--bg-app)] overflow-hidden">
        <SplashWaves />
        <div className="textify-scroll relative z-10 flex flex-1 flex-col justify-center px-6 py-8 safe-top safe-bottom">
          <div className="rounded-[28px] bg-[var(--bg-surface)]/95 p-6 shadow-[var(--shadow-soft)] ring-1 ring-[var(--border-subtle)] text-center">
            <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-[var(--bg-peach)] text-[var(--accent)]">
              <MailCheck size={34} strokeWidth={2} />
            </div>
            <h1 className="text-[24px] font-extrabold tracking-[-0.02em] text-[var(--ink-brand)]">
              Verify your email
            </h1>
            <p className="mt-2 text-[13.5px] leading-relaxed text-[var(--ink-secondary)]">
              We sent a free verification link to:
            </p>
            <p className="mt-1.5 rounded-xl bg-[var(--bg-card)] px-3 py-2 text-[14px] font-bold text-[var(--ink-primary)] break-all">
              {verifyEmail}
            </p>
            {detectEmailTypo(verifyEmail) && (
              <p className="mt-2 rounded-xl bg-[var(--bg-danger-soft)] px-3 py-2 text-[12.5px] font-semibold text-[var(--danger)]">
                That looks like a typo! Did you mean {detectEmailTypo(verifyEmail)}? Sign out below to fix it.
              </p>
            )}
            <p className="mt-2.5 text-[12px] text-[var(--ink-muted)]">
              Tap the link in your email (also check <strong>Spam / Junk / Promotions</strong>), then press Continue below.
            </p>

            {errorMsg && (
              <p
                role="alert"
                className="mt-3 rounded-xl bg-[var(--bg-danger-soft)] px-3.5 py-2 text-[12.5px] font-semibold text-[var(--danger)] text-left"
              >
                {errorMsg}
              </p>
            )}
            {infoMsg && (
              <p
                role="status"
                className="mt-3 rounded-xl bg-[var(--bg-peach)] px-3.5 py-2 text-[12.5px] font-semibold text-[var(--ink-brand)] text-left"
              >
                {infoMsg}
              </p>
            )}

            <button
              type="button"
              onClick={() => void handleCheckVerifiedClick()}
              disabled={loading}
              className="mt-5 flex w-full items-center justify-center gap-2 rounded-2xl bg-[var(--accent)] py-3.5 text-[15px] font-bold text-white shadow-[var(--shadow-fab)] hover:bg-[var(--accent-hover)] disabled:opacity-60 pressable"
            >
              {loading ? <Loader2 size={18} className="animate-spin" /> : <CheckCircle2 size={18} />}
              <span>I've verified — Continue</span>
            </button>

            <button
              type="button"
              onClick={() => void handleResendClick()}
              disabled={loading || cooldown > 0}
              className="mt-2.5 flex w-full items-center justify-center gap-2 rounded-2xl bg-[var(--bg-peach)] py-3 text-[14px] font-bold text-[var(--ink-brand)] disabled:opacity-55 pressable"
            >
              <RefreshCw size={15} />
              <span>
                {cooldown > 0 ? `Resend email (${cooldown}s)` : 'Resend verification email'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => void onSignOutUnverified?.()}
              disabled={loading}
              className="mt-3 inline-flex items-center justify-center gap-1.5 text-[13px] font-semibold text-[var(--ink-secondary)] hover:text-[var(--danger)]"
            >
              <LogOut size={14} />
              <span>Wrong email? Sign out</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="relative flex flex-1 flex-col bg-[var(--bg-app)] overflow-hidden">
      <SplashWaves />

      <div className="textify-scroll relative z-10 flex flex-1 flex-col justify-center px-6 py-8 safe-top safe-bottom">
        {/* Brand Header */}
        <div className="flex flex-col items-center text-center mb-6">
          <TextifyLogo size={72} />
          <h1 className="mt-3 text-[34px] leading-none font-extrabold tracking-[-0.03em] text-[var(--ink-brand)]">
            Textify
          </h1>
          <p className="mt-1.5 text-[14.5px] font-medium text-[var(--ink-secondary)]">
            Simple. Private. Fast.
          </p>
        </div>

        {/* Auth Card */}
        <div className="rounded-[28px] bg-[var(--bg-surface)]/95 p-5 shadow-[var(--shadow-soft)] ring-1 ring-[var(--border-subtle)] backdrop-blur-xs">
          {/* Segmented Pill Toggle */}
          <div className="grid grid-cols-2 gap-1.5 rounded-full bg-[var(--bg-card)] p-1 mb-5">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setErrorMsg(null);
                setInfoMsg(null);
              }}
              className={`rounded-full py-2 text-[14px] font-bold transition-colors ${
                mode === 'login'
                  ? 'bg-[var(--bg-peach)] text-[var(--ink-brand)]'
                  : 'text-[var(--ink-secondary)]'
              }`}
            >
              Log in
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('signup');
                setErrorMsg(null);
                setInfoMsg(null);
              }}
              className={`rounded-full py-2 text-[14px] font-bold transition-colors ${
                mode === 'signup'
                  ? 'bg-[var(--bg-peach)] text-[var(--ink-brand)]'
                  : 'text-[var(--ink-secondary)]'
              }`}
            >
              Sign up
            </button>
          </div>

          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
            {mode === 'signup' && (
              <>
                {/* Optional Profile Picture Picker */}
                <div className="flex items-center justify-center pb-1">
                  <button
                    type="button"
                    onClick={() => avatarInputRef.current?.click()}
                    className="relative rounded-full pressable"
                    aria-label="Choose profile photo"
                  >
                    <Avatar src={avatar} name={name || 'You'} size={72} ring />
                    <span className="absolute right-0 bottom-0 flex h-7 w-7 items-center justify-center rounded-full bg-[var(--accent)] text-white shadow-sm ring-2 ring-[var(--bg-surface)]">
                      <Camera size={14} />
                    </span>
                  </button>
                  <input
                    ref={avatarInputRef}
                    type="file"
                    accept="image/*"
                    onChange={(e) => void handleAvatarPick(e)}
                    className="hidden"
                  />
                </div>

                <label className="flex items-center gap-2.5 rounded-2xl bg-[var(--bg-card)] px-3.5 py-3 ring-1 ring-[var(--border-input)] focus-within:ring-[var(--accent)]">
                  <UserRound size={18} className="text-[var(--ink-muted)] shrink-0" />
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Full name"
                    required
                    autoComplete="name"
                    className="w-full bg-transparent text-[14.5px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] outline-none"
                  />
                </label>

                <label className="flex items-center gap-2.5 rounded-2xl bg-[var(--bg-card)] px-3.5 py-3 ring-1 ring-[var(--border-input)] focus-within:ring-[var(--accent)]">
                  <AtSign size={18} className="text-[var(--ink-muted)] shrink-0" />
                  <input
                    type="text"
                    value={username}
                    onChange={(e) =>
                      setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9._]/g, ''))
                    }
                    placeholder="unique username (min 3 chars)"
                    required
                    minLength={3}
                    maxLength={24}
                    autoComplete="username"
                    className="w-full bg-transparent text-[14.5px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] outline-none"
                  />
                </label>
              </>
            )}

            <div>
              <label className="flex items-center gap-2.5 rounded-2xl bg-[var(--bg-card)] px-3.5 py-3 ring-1 ring-[var(--border-input)] focus-within:ring-[var(--accent)]">
                <Mail size={18} className="text-[var(--ink-muted)] shrink-0" />
                <input
                  type={mode === 'login' ? 'text' : 'email'}
                  inputMode="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Email address"
                  required
                  autoCapitalize="none"
                  autoCorrect="off"
                  autoComplete="email"
                  className="w-full bg-transparent text-[14.5px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] outline-none"
                />
              </label>
              {typoSuggestion && (
                <button
                  type="button"
                  onClick={() => setEmail(typoSuggestion)}
                  className="mt-1.5 w-full rounded-xl bg-[var(--bg-peach)] px-3 py-1.5 text-left text-[12px] font-semibold text-[var(--ink-brand)]"
                >
                  Did you mean <span className="underline">{typoSuggestion}</span>? Tap to fix.
                </button>
              )}
            </div>

            <label className="flex items-center gap-2.5 rounded-2xl bg-[var(--bg-card)] px-3.5 py-3 ring-1 ring-[var(--border-input)] focus-within:ring-[var(--accent)]">
              <Lock size={18} className="text-[var(--ink-muted)] shrink-0" />
              <input
                type={showPass ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder={mode === 'signup' ? 'Create password (6+ chars)' : 'Password'}
                required
                minLength={mode === 'signup' ? 6 : 1}
                autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                className="w-full bg-transparent text-[14.5px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPass((v) => !v)}
                className="text-[var(--ink-muted)] hover:text-[var(--ink-brand)]"
                aria-label={showPass ? 'Hide password' : 'Show password'}
              >
                {showPass ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </label>

            {errorMsg && (
              <p
                role="alert"
                className="rounded-xl bg-[var(--bg-danger-soft)] px-3.5 py-2 text-[12.5px] font-semibold text-[var(--danger)]"
              >
                {errorMsg}
              </p>
            )}

            {infoMsg && (
              <p
                role="status"
                className="rounded-xl bg-[var(--bg-peach)] px-3.5 py-2 text-[12.5px] font-semibold text-[var(--ink-brand)]"
              >
                {infoMsg}
              </p>
            )}

            <button
              type="submit"
              disabled={loading}
              className="mt-1 flex w-full items-center justify-center gap-2 rounded-2xl bg-[var(--accent)] py-3.5 text-[15.5px] font-bold text-white shadow-[var(--shadow-fab)] hover:bg-[var(--accent-hover)] disabled:opacity-60 pressable"
            >
              {loading && <Loader2 size={18} className="animate-spin" />}
              <span>{mode === 'login' ? 'Log in to Textify' : 'Create account'}</span>
            </button>
          </form>

          {mode === 'login' && (
            <button
              type="button"
              onClick={() => void handleForgot()}
              disabled={loading}
              className="mt-3 w-full text-center text-[13px] font-semibold text-[var(--ink-secondary)] hover:text-[var(--ink-brand)]"
            >
              Forgot password?
            </button>
          )}
        </div>

        <p className="mt-5 text-center text-[12px] text-[var(--ink-muted)]">
          Connected to Firebase · Free email verification &amp; WebRTC calls
        </p>
      </div>
    </div>
  );
};
