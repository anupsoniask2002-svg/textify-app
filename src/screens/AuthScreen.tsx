import React, { useState } from 'react';
import { AtSign, Eye, EyeOff, Loader2, Lock, Mail, UserRound } from 'lucide-react';
import { SplashWaves, TextifyLogo } from '../components/TextifyLogo';

interface AuthScreenProps {
  onLogin: (email: string, password: string) => Promise<void>;
  onSignup: (input: {
    name: string;
    username: string;
    email: string;
    password: string;
  }) => Promise<void>;
  onResetPassword: (email: string) => Promise<void>;
}

export const AuthScreen: React.FC<AuthScreenProps> = ({
  onLogin,
  onSignup,
  onResetPassword,
}) => {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);

  const friendlyError = (err: unknown): string => {
    const raw = err instanceof Error ? err.message : String(err);
    if (raw.includes('auth/email-already-in-use')) return 'That email is already registered.';
    if (raw.includes('auth/invalid-credential') || raw.includes('auth/wrong-password'))
      return 'Incorrect email or password.';
    if (raw.includes('auth/user-not-found')) return 'No account found with that email.';
    if (raw.includes('auth/weak-password')) return 'Password must be at least 6 characters.';
    if (raw.includes('auth/invalid-email')) return 'Please enter a valid email address.';
    return raw.replace('Firebase: ', '');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);
    setLoading(true);
    try {
      if (mode === 'login') {
        await onLogin(email.trim(), password);
      } else {
        if (!name.trim()) throw new Error('Please enter your full name.');
        await onSignup({
          name: name.trim(),
          username: username.trim() || name.trim().toLowerCase().replace(/[^a-z0-9]/g, ''),
          email: email.trim(),
          password,
        });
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
    if (!email.trim()) {
      setErrorMsg('Enter your email above first, then tap Forgot password.');
      return;
    }
    setLoading(true);
    try {
      await onResetPassword(email.trim());
      setInfoMsg('Password reset email sent! Check your inbox.');
    } catch (err) {
      setErrorMsg(friendlyError(err));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="relative flex flex-1 flex-col bg-[var(--bg-app)] overflow-hidden">
      <SplashWaves />
      <div className="textify-scroll relative z-10 flex flex-1 flex-col justify-center px-6 py-8 safe-top safe-bottom">
        <div className="flex flex-col items-center text-center mb-6">
          <TextifyLogo size={72} />
          <h1 className="mt-3 text-[34px] leading-none font-extrabold tracking-[-0.03em] text-[var(--ink-brand)]">
            Textify
          </h1>
          <p className="mt-1.5 text-[14.5px] font-medium text-[var(--ink-secondary)]">
            Simple. Private. Fast.
          </p>
        </div>

        <div className="rounded-[28px] bg-[var(--bg-surface)]/95 p-5 shadow-[var(--shadow-soft)] ring-1 ring-[var(--border-subtle)] backdrop-blur-xs">
          <div className="grid grid-cols-2 gap-1.5 rounded-full bg-[var(--bg-card)] p-1 mb-5">
            <button
              type="button"
              onClick={() => { setMode('login'); setErrorMsg(null); setInfoMsg(null); }}
              className={`rounded-full py-2 text-[14px] font-bold transition-colors ${mode === 'login' ? 'bg-[var(--bg-peach)] text-[var(--ink-brand)]' : 'text-[var(--ink-secondary)]'}`}
            >
              Log in
            </button>
            <button
              type="button"
              onClick={() => { setMode('signup'); setErrorMsg(null); setInfoMsg(null); }}
              className={`rounded-full py-2 text-[14px] font-bold transition-colors ${mode === 'signup' ? 'bg-[var(--bg-peach)] text-[var(--ink-brand)]' : 'text-[var(--ink-secondary)]'}`}
            >
              Sign up
            </button>
          </div>

          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
            {mode === 'signup' && (
              <>
                <label className="flex items-center gap-2.5 rounded-2xl bg-[var(--bg-card)] px-3.5 py-3 ring-1 ring-[var(--border-input)] focus-within:ring-[var(--accent)]">
                  <UserRound size={18} className="text-[var(--ink-muted)] shrink-0" />
                  <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="Full name" required autoComplete="name" className="w-full bg-transparent text-[14.5px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] outline-none" />
                </label>
                <label className="flex items-center gap-2.5 rounded-2xl bg-[var(--bg-card)] px-3.5 py-3 ring-1 ring-[var(--border-input)] focus-within:ring-[var(--accent)]">
                  <AtSign size={18} className="text-[var(--ink-muted)] shrink-0" />
                  <input type="text" value={username} onChange={(e) => setUsername(e.target.value.toLowerCase().replace(/[^a-z0-9._]/g, ''))} placeholder="username (for QR & friends)" required autoComplete="username" className="w-full bg-transparent text-[14.5px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] outline-none" />
                </label>
              </>
            )}
            <label className="flex items-center gap-2.5 rounded-2xl bg-[var(--bg-card)] px-3.5 py-3 ring-1 ring-[var(--border-input)] focus-within:ring-[var(--accent)]">
              <Mail size={18} className="text-[var(--ink-muted)] shrink-0" />
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Email address" required autoComplete="email" className="w-full bg-transparent text-[14.5px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] outline-none" />
            </label>
            <label className="flex items-center gap-2.5 rounded-2xl bg-[var(--bg-card)] px-3.5 py-3 ring-1 ring-[var(--border-input)] focus-within:ring-[var(--accent)]">
              <Lock size={18} className="text-[var(--ink-muted)] shrink-0" />
              <input type={showPass ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} placeholder={mode === 'signup' ? 'Create password (6+ chars)' : 'Password'} required minLength={6} autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} className="w-full bg-transparent text-[14.5px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] outline-none" />
              <button type="button" onClick={() => setShowPass((v) => !v)} className="text-[var(--ink-muted)] hover:text-[var(--ink-brand)]" aria-label={showPass ? 'Hide password' : 'Show password'}>
                {showPass ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </label>

            {errorMsg && <p role="alert" className="rounded-xl bg-[var(--bg-danger-soft)] px-3.5 py-2 text-[12.5px] font-semibold text-[var(--danger)]">{errorMsg}</p>}
            {infoMsg && <p role="status" className="rounded-xl bg-[var(--bg-peach)] px-3.5 py-2 text-[12.5px] font-semibold text-[var(--ink-brand)]">{infoMsg}</p>}

            <button type="submit" disabled={loading} className="mt-1 flex w-full items-center justify-center gap-2 rounded-2xl bg-[var(--accent)] py-3.5 text-[15.5px] font-bold text-white shadow-[var(--shadow-fab)] hover:bg-[var(--accent-hover)] disabled:opacity-60 pressable">
              {loading && <Loader2 size={18} className="animate-spin" />}
              <span>{mode === 'login' ? 'Log in to Textify' : 'Create account'}</span>
            </button>
          </form>

          {mode === 'login' && (
            <button type="button" onClick={() => void handleForgot()} disabled={loading} className="mt-3 w-full text-center text-[13px] font-semibold text-[var(--ink-secondary)] hover:text-[var(--ink-brand)]">
              Forgot password?
            </button>
          )}
        </div>
        <p className="mt-5 text-center text-[12px] text-[var(--ink-muted)]">
          Connected to Firebase · End-to-end WebRTC calling ready
        </p>
      </div>
    </div>
  );
};
