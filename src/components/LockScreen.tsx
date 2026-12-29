import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Delete, Fingerprint, Lock, ShieldCheck, X } from 'lucide-react';
import { TextifyLogo } from './TextifyLogo';
import {
  authenticateDeviceLock,
  canUseDeviceLock,
  hasAppPin,
  hasTwoStepPin,
  setAppDeviceLockEnabled,
  setAppPin,
  setTwoStepPin,
  verifyAppPin,
  verifyTwoStepPin,
} from '../services/lock';
import { triggerHaptic } from '../services/imageUtils';

const DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;

const PinDots: React.FC<{ length: number; error?: boolean }> = ({ length, error = false }) => (
  <div
    className={`flex items-center justify-center gap-4 my-5 ${error ? 'pin-shake' : ''}`}
    aria-label={`${length} of 4 digits entered`}
  >
    {[0, 1, 2, 3].map((i) => {
      const filled = i < length;
      return (
        <span
          key={i}
          className={`h-3.5 w-3.5 rounded-full transition-all duration-150 ${
            error
              ? 'bg-[var(--danger)] scale-110'
              : filled
                ? 'bg-[var(--accent)] scale-110 shadow-[0_0_0_4px_var(--bg-peach)]'
                : 'border-2 border-[var(--border-input)] bg-transparent'
          }`}
        />
      );
    })}
  </div>
);

const Keypad: React.FC<{
  disabled?: boolean;
  showBiometric?: boolean;
  onDigit: (d: string) => void;
  onBackspace: () => void;
  onBiometric?: () => void;
}> = ({ disabled = false, showBiometric = false, onDigit, onBackspace, onBiometric }) => (
  <div className="grid grid-cols-3 gap-3 w-full max-w-[264px] mx-auto select-none">
    {DIGITS.map((d) => (
      <button
        key={d}
        type="button"
        disabled={disabled}
        onClick={() => onDigit(d)}
        className="h-14 rounded-2xl bg-[var(--bg-card)] text-[22px] font-bold text-[var(--ink-primary)] hover:bg-[var(--bg-peach)] active:scale-95 disabled:opacity-40 transition-all tabular-nums"
      >
        {d}
      </button>
    ))}
    {showBiometric && onBiometric ? (
      <button
        type="button"
        disabled={disabled}
        onClick={onBiometric}
        className="h-14 rounded-2xl bg-[var(--bg-peach)] text-[var(--ink-brand)] flex items-center justify-center hover:bg-[var(--bg-peach-strong)] active:scale-95 disabled:opacity-40 transition-all"
        aria-label="Unlock with phone fingerprint or screen lock"
      >
        <Fingerprint size={24} strokeWidth={2} />
      </button>
    ) : (
      <div aria-hidden="true" />
    )}
    <button
      type="button"
      disabled={disabled}
      onClick={() => onDigit('0')}
      className="h-14 rounded-2xl bg-[var(--bg-card)] text-[22px] font-bold text-[var(--ink-primary)] hover:bg-[var(--bg-peach)] active:scale-95 disabled:opacity-40 transition-all tabular-nums"
    >
      0
    </button>
    <button
      type="button"
      disabled={disabled}
      onClick={onBackspace}
      className="h-14 rounded-2xl bg-[var(--bg-card)] text-[var(--ink-secondary)] flex items-center justify-center hover:bg-[var(--bg-peach)] active:scale-95 disabled:opacity-40 transition-all"
      aria-label="Delete last digit"
    >
      <Delete size={21} strokeWidth={2.1} />
    </button>
  </div>
);

interface LockScreenProps {
  uid: string;
  onUnlock: () => void;
  onSignOut?: () => void;
}

export const LockScreen: React.FC<LockScreenProps> = ({ uid, onUnlock, onSignOut }) => {
  const [pinExists, setPinExists] = useState<boolean>(() => hasAppPin(uid));
  const [deviceAuthAvailable, setDeviceAuthAvailable] = useState(false);
  const [digits, setDigits] = useState('');
  const [firstPin, setFirstPin] = useState('');
  const [setupStage, setSetupStage] = useState<'new' | 'confirm'>('new');
  const [error, setError] = useState<string | null>(null);
  const [shaking, setShaking] = useState(false);
  const [busy, setBusy] = useState(false);
  const autoPromptedRef = useRef(false);

  useEffect(() => {
    setPinExists(hasAppPin(uid));
  }, [uid]);

  const tryDeviceAuth = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await authenticateDeviceLock(
        'Unlock Textify',
        'Use your fingerprint, face, or phone lock to open Textify'
      );
      if (res.ok) {
        triggerHaptic(true, 20);
        onUnlock();
      } else if (res.reason === 'not_enrolled') {
        setDeviceAuthAvailable(false);
        setError('No phone screen lock detected. Use your Textify PIN.');
      } else if (res.reason && res.reason !== 'cancelled' && res.reason !== 'unavailable') {
        setError('Could not verify phone lock. Enter your PIN.');
      }
    } finally {
      setBusy(false);
    }
  }, [onUnlock]);

  useEffect(() => {
    let active = true;
    void canUseDeviceLock().then((ok) => {
      if (!active) return;
      setDeviceAuthAvailable(ok);
      if (ok && !autoPromptedRef.current) {
        autoPromptedRef.current = true;
        void tryDeviceAuth();
      }
    });
    return () => {
      active = false;
    };
  }, [tryDeviceAuth]);

  const triggerError = (msg: string) => {
    triggerHaptic(true, [40, 40, 40]);
    setError(msg);
    setShaking(true);
    setDigits('');
    window.setTimeout(() => setShaking(false), 360);
  };

  const handleDigit = (d: string) => {
    if (busy || digits.length >= 4) return;
    setError(null);
    const next = digits + d;
    setDigits(next);
    if (next.length < 4) return;

    setBusy(true);
    window.setTimeout(async () => {
      try {
        if (!pinExists) {
          if (setupStage === 'new') {
            setFirstPin(next);
            setSetupStage('confirm');
            setDigits('');
          } else if (next === firstPin) {
            await setAppPin(uid, next);
            setPinExists(true);
            triggerHaptic(true, 25);
            onUnlock();
          } else {
            setFirstPin('');
            setSetupStage('new');
            triggerError("PINs didn't match. Create a 4-digit PIN.");
          }
          return;
        }
        const ok = await verifyAppPin(uid, next);
        if (ok) {
          triggerHaptic(true, 20);
          onUnlock();
        } else {
          triggerError('Wrong PIN. Please try again.');
        }
      } finally {
        setBusy(false);
      }
    }, 90);
  };

  const title = !pinExists
    ? setupStage === 'new'
      ? 'Set App Lock PIN'
      : 'Confirm your PIN'
    : 'Textify is locked';

  const subtitle = !pinExists
    ? setupStage === 'new'
      ? 'App lock is on — create a 4-digit PIN to protect your chats.'
      : 'Re-enter the 4-digit PIN to unlock Textify.'
    : deviceAuthAvailable
      ? 'Enter your 4-digit PIN or use your phone lock.'
      : 'Enter your 4-digit PIN to continue.';

  return (
    <div
      className="sheet-backdrop absolute inset-0 z-[70] flex flex-col items-center justify-between bg-[var(--bg-app)] px-6 py-10 safe-top safe-bottom select-none"
      role="dialog"
      aria-modal="true"
      aria-label="Textify app lock"
    >
      <div className="flex items-center gap-2">
        <TextifyLogo size={30} />
        <span className="text-[20px] font-extrabold text-[var(--ink-brand)]">Textify</span>
      </div>

      <div className="flex w-full flex-col items-center text-center">
        <span className="flex h-16 w-16 items-center justify-center rounded-full bg-[var(--bg-peach)] text-[var(--ink-brand)] shadow-sm">
          <Lock size={28} strokeWidth={2.1} />
        </span>
        <h1 className="mt-4 text-[24px] font-extrabold tracking-[-0.02em] text-[var(--ink-brand)]">
          {title}
        </h1>
        <p className="mt-1.5 max-w-[270px] text-[13.5px] text-[var(--ink-secondary)] leading-snug">
          {subtitle}
        </p>

        <PinDots length={digits.length} error={shaking} />

        <p
          role="alert"
          className={`min-h-[20px] mb-3 text-[12.5px] font-semibold ${
            error ? 'text-[var(--danger)]' : 'text-transparent'
          }`}
        >
          {error || '.'}
        </p>

        <Keypad
          disabled={busy}
          showBiometric={deviceAuthAvailable}
          onDigit={handleDigit}
          onBackspace={() => {
            setError(null);
            setDigits((prev) => prev.slice(0, -1));
          }}
          onBiometric={() => void tryDeviceAuth()}
        />

        {deviceAuthAvailable && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void tryDeviceAuth()}
            className="mt-4 inline-flex items-center gap-2 rounded-full bg-[var(--bg-peach)] px-4 py-2 text-[13px] font-bold text-[var(--ink-brand)] hover:bg-[var(--bg-peach-strong)] pressable"
          >
            <Fingerprint size={16} />
            <span>Use phone PIN / fingerprint</span>
          </button>
        )}
      </div>

      <div className="h-8 flex items-center justify-center">
        {onSignOut && (
          <button
            type="button"
            onClick={onSignOut}
            className="text-[12.5px] font-semibold text-[var(--ink-muted)] hover:text-[var(--danger)]"
          >
            Switch account
          </button>
        )}
      </div>
    </div>
  );
};

export interface PinModalProps {
  uid: string;
  kind: 'app' | 'twostep';
  mode: 'setup' | 'verify' | 'change';
  title?: string;
  subtitle?: string;
  allowDeviceAuthOption?: boolean;
  onSuccess: (method: 'pin' | 'device') => void;
  onCancel: () => void;
}

export const PinModal: React.FC<PinModalProps> = ({
  uid,
  kind,
  mode,
  title,
  subtitle,
  allowDeviceAuthOption = false,
  onSuccess,
  onCancel,
}) => {
  const isTwoStep = kind === 'twostep';
  const needsCurrent = mode === 'verify' || mode === 'change';
  const [stage, setStage] = useState<'current' | 'new' | 'confirm'>(needsCurrent ? 'current' : 'new');
  const [digits, setDigits] = useState('');
  const [firstPin, setFirstPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [shaking, setShaking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [deviceAvailable, setDeviceAvailable] = useState(false);

  useEffect(() => {
    if (!allowDeviceAuthOption) return;
    let alive = true;
    void canUseDeviceLock().then((ok) => {
      if (alive) setDeviceAvailable(ok);
    });
    return () => {
      alive = false;
    };
  }, [allowDeviceAuthOption]);

  const verifyCurrent = async (pin: string) =>
    isTwoStep ? verifyTwoStepPin(uid, pin) : verifyAppPin(uid, pin);

  const saveNew = async (pin: string) => {
    if (isTwoStep) {
      await setTwoStepPin(uid, pin);
    } else {
      await setAppPin(uid, pin);
    }
  };

  const triggerError = (msg: string) => {
    triggerHaptic(true, [40, 40, 40]);
    setError(msg);
    setShaking(true);
    setDigits('');
    window.setTimeout(() => setShaking(false), 360);
  };

  const handleUsePhoneLock = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await authenticateDeviceLock(
        mode === 'setup' ? 'Enable Textify App Lock' : 'Confirm phone lock',
        'Verify with your phone fingerprint, face, or screen lock'
      );
      if (res.ok) {
        if (kind === 'app' && mode === 'setup') {
          setAppDeviceLockEnabled(uid, true);
        }
        onSuccess('device');
      } else if (res.reason === 'not_enrolled') {
        setDeviceAvailable(false);
        setError('No phone screen lock found. Set a 4-digit Textify PIN instead.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleDigit = (d: string) => {
    if (busy || digits.length >= 4) return;
    setError(null);
    const next = digits + d;
    setDigits(next);
    if (next.length < 4) return;

    setBusy(true);
    window.setTimeout(async () => {
      try {
        if (stage === 'current') {
          const exists = isTwoStep ? hasTwoStepPin(uid) : hasAppPin(uid);
          if (!exists) {
            onSuccess('pin');
            return;
          }
          const ok = await verifyCurrent(next);
          if (!ok) {
            triggerError('Incorrect PIN. Try again.');
            return;
          }
          if (mode === 'verify') {
            triggerHaptic(true, 20);
            onSuccess('pin');
          } else {
            setDigits('');
            setStage('new');
          }
          return;
        }

        if (stage === 'new') {
          setFirstPin(next);
          setDigits('');
          setStage('confirm');
          return;
        }

        if (next === firstPin) {
          await saveNew(next);
          triggerHaptic(true, 25);
          onSuccess('pin');
        } else {
          setFirstPin('');
          setStage('new');
          triggerError("PINs didn't match. Please start again.");
        }
      } finally {
        setBusy(false);
      }
    }, 90);
  };

  const resolvedTitle =
    title ||
    (stage === 'current'
      ? isTwoStep
        ? 'Enter 2FA PIN'
        : 'Enter App Lock PIN'
      : stage === 'new'
        ? mode === 'change'
          ? 'New 4-digit PIN'
          : isTwoStep
            ? 'Set Two-Step PIN'
            : 'Set App Lock PIN'
        : 'Confirm your PIN');

  const resolvedSubtitle =
    subtitle ||
    (stage === 'current'
      ? isTwoStep
        ? 'Verify your 4-digit two-step PIN to continue.'
        : 'Verify your 4-digit App Lock PIN.'
      : stage === 'new'
        ? isTwoStep
          ? 'Required for sensitive account changes like deleting your account.'
          : 'Used whenever you open Textify or return after leaving.'
        : 'Re-enter the exact same 4 digits to confirm.');

  return (
    <div
      className="sheet-backdrop absolute inset-0 z-[75] flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px]"
      onClick={() => {
        if (!busy) onCancel();
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={resolvedTitle}
        className="modal-pop w-full max-w-[348px] rounded-[28px] bg-[var(--bg-app)] p-5 shadow-2xl ring-1 ring-[var(--border-subtle)] text-center"
      >
        <div className="flex items-center justify-between mb-1">
          <span className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-[var(--bg-peach)] text-[var(--ink-brand)]">
            {isTwoStep ? <ShieldCheck size={18} /> : <Lock size={18} />}
          </span>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="w-9 h-9 rounded-full flex items-center justify-center text-[var(--ink-primary)] hover:bg-[var(--bg-peach)]"
            aria-label="Close PIN dialog"
          >
            <X size={19} />
          </button>
        </div>

        <h2 className="text-[20px] font-extrabold text-[var(--ink-brand)]">{resolvedTitle}</h2>
        <p className="mt-1 text-[12.5px] text-[var(--ink-secondary)] leading-snug px-2">
          {resolvedSubtitle}
        </p>

        {allowDeviceAuthOption && deviceAvailable && stage !== 'confirm' && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleUsePhoneLock()}
            className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-[var(--bg-peach)] px-3.5 py-1.5 text-[12px] font-bold text-[var(--ink-brand)] hover:bg-[var(--bg-peach-strong)] pressable"
          >
            <Fingerprint size={14} />
            <span>
              {mode === 'setup' ? 'Use phone lock only instead' : 'Verify with phone lock'}
            </span>
          </button>
        )}

        <PinDots length={digits.length} error={shaking} />

        <p
          role="alert"
          className={`min-h-[18px] mb-2 text-[12px] font-semibold ${
            error ? 'text-[var(--danger)]' : 'text-transparent'
          }`}
        >
          {error || '.'}
        </p>

        <Keypad
          disabled={busy}
          showBiometric={allowDeviceAuthOption && deviceAvailable && stage === 'current'}
          onDigit={handleDigit}
          onBackspace={() => {
            setError(null);
            setDigits((prev) => prev.slice(0, -1));
          }}
          onBiometric={() => void handleUsePhoneLock()}
        />
      </div>
    </div>
  );
};
