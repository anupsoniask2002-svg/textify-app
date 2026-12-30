import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Delete, Fingerprint, Lock, ShieldCheck, X } from 'lucide-react';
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
import {
  playPinBackspaceSound,
  playPinErrorSound,
  playPinKeySound,
  playPinSuccessSound,
  triggerHaptic,
} from '../services/imageUtils';

const DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'] as const;

const PinDots: React.FC<{ length: number; error?: boolean; success?: boolean; large?: boolean }> = ({
  length,
  error = false,
  success = false,
  large = false,
}) => (
  <div
    className={`flex items-center justify-center ${large ? 'gap-6 my-6' : 'gap-5 my-5'} ${
      error ? 'pin-shake' : ''
    }`}
    aria-label={`${length} of 4 digits entered`}
  >
    {[0, 1, 2, 3].map((i) => {
      const filled = i < length;
      return (
        <span
          key={i}
          className={`${large ? 'h-5 w-5' : 'h-[18px] w-[18px]'} rounded-full transition-colors duration-100 ${
            success
              ? 'bg-[var(--online)] pin-dot-pop shadow-[0_0_0_6px_rgba(36,180,82,0.18)]'
              : error
                ? 'bg-[var(--danger)] shadow-[0_0_0_5px_rgba(201,59,50,0.14)]'
                : filled
                  ? 'bg-[var(--accent)] pin-dot-pop shadow-[0_0_0_6px_var(--bg-peach)]'
                  : 'border-[2.5px] border-[var(--border-input)] bg-[var(--bg-card)]/60'
          }`}
        />
      );
    })}
  </div>
);

const Keypad: React.FC<{
  disabled?: boolean;
  large?: boolean;
  showBiometric?: boolean;
  onDigit: (d: string) => void;
  onBackspace: () => void;
  onBiometric?: () => void;
}> = ({
  disabled = false,
  large = false,
  showBiometric = false,
  onDigit,
  onBackspace,
  onBiometric,
}) => {
  const [pressedKey, setPressedKey] = useState<string | null>(null);
  const clearTimerRef = useRef<number | null>(null);
  const lastPressRef = useRef<{ key: string; at: number }>({ key: '', at: 0 });

  useEffect(() => {
    return () => {
      if (clearTimerRef.current !== null) {
        window.clearTimeout(clearTimerRef.current);
      }
    };
  }, []);

  const flashKey = (key: string) => {
    setPressedKey(key);
    if (clearTimerRef.current !== null) {
      window.clearTimeout(clearTimerRef.current);
    }
    clearTimerRef.current = window.setTimeout(() => {
      setPressedKey(null);
      clearTimerRef.current = null;
    }, 95);
  };

  // Use pointerdown exclusively for touch/mouse so Android WebView synthetic clicks
  // can NEVER double-press a key; only allow onClick for keyboard/TalkBack (detail === 0).
  const handleInstantPress = (key: string, action: () => void) => ({
    onPointerDown: (e: React.PointerEvent) => {
      if (disabled) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      const now = performance.now();
      if (lastPressRef.current.key === key && now - lastPressRef.current.at < 75) {
        return;
      }
      lastPressRef.current = { key, at: now };
      flashKey(key);
      action();
    },
    onClick: (e: React.MouseEvent) => {
      if (disabled || e.detail !== 0) return;
      flashKey(key);
      action();
    },
  });

  const btnHeight = large ? 'h-[74px] sm:h-[78px]' : 'h-[66px] sm:h-[70px]';
  const numText = large ? 'text-[31px]' : 'text-[28px]';
  const gridClass = large
    ? 'grid grid-cols-3 gap-3.5 sm:gap-4 w-full max-w-[348px] mx-auto select-none touch-manipulation'
    : 'grid grid-cols-3 gap-3 w-full max-w-[332px] mx-auto select-none touch-manipulation';

  const digitClass = (d: string) =>
    `${btnHeight} ${numText} rounded-[24px] font-extrabold tabular-nums transition-[transform,background-color,box-shadow] duration-75 will-change-transform disabled:opacity-40 ${
      pressedKey === d
        ? 'bg-[var(--bg-peach-strong)] text-[var(--ink-brand)] scale-[0.93] shadow-[0_0_0_3px_var(--bg-peach)]'
        : 'bg-[var(--bg-card)] text-[var(--ink-primary)] shadow-[0_2px_0_rgba(80,27,0,0.06)] ring-1 ring-[var(--border-subtle)] hover:bg-[var(--bg-peach)]/70'
    }`;

  return (
    <div className={gridClass}>
      {DIGITS.map((d) => (
        <button
          key={d}
          type="button"
          disabled={disabled}
          aria-label={`Digit ${d}`}
          {...handleInstantPress(d, () => onDigit(d))}
          className={digitClass(d)}
        >
          {d}
        </button>
      ))}
      {showBiometric && onBiometric ? (
        <button
          type="button"
          disabled={disabled}
          {...handleInstantPress('bio', onBiometric)}
          className={`${btnHeight} rounded-[24px] flex items-center justify-center transition-[transform,background-color] duration-75 disabled:opacity-40 ${
            pressedKey === 'bio'
              ? 'bg-[var(--accent)] text-white scale-[0.93]'
              : 'bg-[var(--bg-peach)] text-[var(--ink-brand)] ring-1 ring-[var(--bg-peach-strong)] hover:bg-[var(--bg-peach-strong)]'
          }`}
          aria-label="Unlock with phone fingerprint or screen lock"
        >
          <Fingerprint size={large ? 30 : 27} strokeWidth={2.1} />
        </button>
      ) : (
        <div aria-hidden="true" />
      )}
      <button
        type="button"
        disabled={disabled}
        aria-label="Digit 0"
        {...handleInstantPress('0', () => onDigit('0'))}
        className={digitClass('0')}
      >
        0
      </button>
      <button
        type="button"
        disabled={disabled}
        {...handleInstantPress('del', onBackspace)}
        className={`${btnHeight} rounded-[24px] flex items-center justify-center transition-[transform,background-color] duration-75 disabled:opacity-40 ${
          pressedKey === 'del'
            ? 'bg-[var(--bg-peach-strong)] text-[var(--ink-brand)] scale-[0.93]'
            : 'bg-[var(--bg-card)] text-[var(--ink-secondary)] ring-1 ring-[var(--border-subtle)] hover:bg-[var(--bg-peach)]/70'
        }`}
        aria-label="Delete last digit"
      >
        <Delete size={large ? 27 : 24} strokeWidth={2.2} />
      </button>
    </div>
  );
};

interface LockScreenProps {
  uid: string;
  soundEnabled?: boolean;
  vibrateEnabled?: boolean;
  onUnlock: () => void;
  onSignOut?: () => void;
}

export const LockScreen: React.FC<LockScreenProps> = ({
  uid,
  soundEnabled = true,
  vibrateEnabled = true,
  onUnlock,
  onSignOut,
}) => {
  const [pinExists, setPinExists] = useState<boolean>(() => hasAppPin(uid));
  const [deviceAuthAvailable, setDeviceAuthAvailable] = useState(false);
  const [digits, setDigits] = useState('');
  const [firstPin, setFirstPin] = useState('');
  const [setupStage, setSetupStage] = useState<'new' | 'confirm'>('new');
  const [error, setError] = useState<string | null>(null);
  const [shaking, setShaking] = useState(false);
  const [unlocked, setUnlocked] = useState(false);
  const [busy, setBusy] = useState(false);
  const autoPromptedRef = useRef(false);
  const digitsRef = useRef('');
  const busyRef = useRef(false);
  const lockedUntilRef = useRef(0);
  const unlockedRef = useRef(false);

  const syncDigits = useCallback((val: string) => {
    digitsRef.current = val;
    setDigits(val);
  }, []);

  useEffect(() => {
    setPinExists(hasAppPin(uid));
  }, [uid]);

  const finishUnlock = useCallback(() => {
    unlockedRef.current = true;
    setUnlocked(true);
    playPinSuccessSound(soundEnabled);
    triggerHaptic(vibrateEnabled, [18, 25, 22]);
    window.setTimeout(() => {
      onUnlock();
    }, 115);
  }, [onUnlock, soundEnabled, vibrateEnabled]);

  const tryDeviceAuth = useCallback(async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await authenticateDeviceLock(
        'Unlock Textify',
        'Use your fingerprint, face, or phone lock to open Textify'
      );
      if (res.ok) {
        finishUnlock();
      } else if (res.reason === 'not_enrolled') {
        setDeviceAuthAvailable(false);
        setError('No phone screen lock detected. Use your Textify PIN.');
      } else if (res.reason && res.reason !== 'cancelled' && res.reason !== 'unavailable') {
        setError('Could not verify phone lock. Enter your PIN.');
      }
    } finally {
      setBusy(false);
    }
  }, [finishUnlock]);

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

  const triggerError = useCallback(
    (msg: string) => {
      playPinErrorSound(soundEnabled);
      triggerHaptic(vibrateEnabled, [35, 35, 45]);
      lockedUntilRef.current = performance.now() + 280;
      syncDigits('');
      setError(msg);
      setShaking(true);
      window.setTimeout(() => setShaking(false), 320);
    },
    [soundEnabled, vibrateEnabled, syncDigits]
  );

  const handleDigit = useCallback(
    (d: string) => {
      if (
        busyRef.current ||
        unlockedRef.current ||
        performance.now() < lockedUntilRef.current ||
        digitsRef.current.length >= 4
      ) {
        return;
      }
      playPinKeySound(soundEnabled, d);
      triggerHaptic(vibrateEnabled, 10);
      setError(null);
      const next = digitsRef.current + d;
      syncDigits(next);
      if (next.length < 4) return;

      busyRef.current = true;
      setBusy(true);
      window.requestAnimationFrame(() => {
        void (async () => {
          try {
            if (!pinExists) {
              if (setupStage === 'new') {
                setFirstPin(next);
                setSetupStage('confirm');
                lockedUntilRef.current = performance.now() + 140;
                syncDigits('');
              } else if (next === firstPin) {
                await setAppPin(uid, next);
                setPinExists(true);
                finishUnlock();
              } else {
                setFirstPin('');
                setSetupStage('new');
                triggerError("PINs didn't match. Try again.");
              }
              return;
            }
            const ok = await verifyAppPin(uid, next);
            if (ok) {
              finishUnlock();
            } else {
              triggerError('Wrong PIN. Please try again.');
            }
          } finally {
            busyRef.current = false;
            setBusy(false);
          }
        })();
      });
    },
    [soundEnabled, vibrateEnabled, pinExists, setupStage, firstPin, uid, finishUnlock, triggerError, syncDigits]
  );

  const handleBackspace = useCallback(() => {
    if (
      busyRef.current ||
      unlockedRef.current ||
      performance.now() < lockedUntilRef.current ||
      digitsRef.current.length === 0
    ) {
      return;
    }
    playPinBackspaceSound(soundEnabled);
    triggerHaptic(vibrateEnabled, 8);
    setError(null);
    syncDigits(digitsRef.current.slice(0, -1));
  }, [soundEnabled, vibrateEnabled, syncDigits]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key >= '0' && e.key <= '9') {
        handleDigit(e.key);
      } else if (e.key === 'Backspace') {
        handleBackspace();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleDigit, handleBackspace]);

  const title = unlocked
    ? 'Unlocked!'
    : !pinExists
      ? setupStage === 'new'
        ? 'Set App Lock PIN'
        : 'Confirm your PIN'
      : 'Textify is locked';

  const subtitle = unlocked
    ? 'Opening your chats…'
    : !pinExists
      ? setupStage === 'new'
        ? 'Create a 4-digit PIN to protect your chats.'
        : 'Re-enter the same 4 digits to confirm.'
      : deviceAuthAvailable
        ? 'Tap your 4-digit PIN or use your phone lock.'
        : 'Tap your 4-digit PIN to continue.';

  return (
    <div
      className="sheet-backdrop absolute inset-0 z-[70] flex flex-col items-center justify-between bg-[var(--bg-app)] px-5 py-7 safe-top safe-bottom select-none overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Textify app lock"
    >
      <div className="flex items-center gap-2 shrink-0">
        <TextifyLogo size={32} />
        <span className="text-[21px] font-extrabold text-[var(--ink-brand)]">Textify</span>
      </div>

      <div className="flex w-full flex-col items-center text-center my-auto py-3">
        <span
          className={`flex h-16 w-16 items-center justify-center rounded-full shadow-sm transition-colors duration-150 ${
            unlocked
              ? 'bg-[var(--online)] text-white'
              : 'bg-[var(--bg-peach)] text-[var(--ink-brand)]'
          }`}
        >
          {unlocked ? <Check size={31} strokeWidth={2.8} /> : <Lock size={29} strokeWidth={2.2} />}
        </span>
        <h1 className="mt-4 text-[26px] font-extrabold tracking-[-0.025em] text-[var(--ink-brand)]">
          {title}
        </h1>
        <p className="mt-1.5 max-w-[290px] text-[14px] text-[var(--ink-secondary)] leading-snug">
          {subtitle}
        </p>

        <PinDots length={digits.length} error={shaking} success={unlocked} large />

        <p
          role="alert"
          className={`min-h-[22px] mb-4 text-[13px] font-bold ${
            error ? 'text-[var(--danger)]' : 'text-transparent'
          }`}
        >
          {error || '.'}
        </p>

        <Keypad
          disabled={busy || unlocked}
          large
          showBiometric={deviceAuthAvailable}
          onDigit={handleDigit}
          onBackspace={handleBackspace}
          onBiometric={() => void tryDeviceAuth()}
        />

        {deviceAuthAvailable && (
          <button
            type="button"
            disabled={busy || unlocked}
            onClick={() => void tryDeviceAuth()}
            className="mt-5 inline-flex items-center gap-2 rounded-full bg-[var(--bg-peach)] px-5 py-2.5 text-[13.5px] font-bold text-[var(--ink-brand)] hover:bg-[var(--bg-peach-strong)] pressable"
          >
            <Fingerprint size={18} />
            <span>Use phone PIN / fingerprint</span>
          </button>
        )}
      </div>

      <div className="h-9 flex items-center justify-center shrink-0">
        {onSignOut && (
          <button
            type="button"
            onClick={onSignOut}
            className="text-[13px] font-semibold text-[var(--ink-muted)] hover:text-[var(--danger)] px-3 py-1"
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
  soundEnabled?: boolean;
  vibrateEnabled?: boolean;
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
  soundEnabled = true,
  vibrateEnabled = true,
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
  const [succeeded, setSucceeded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [deviceAvailable, setDeviceAvailable] = useState(false);
  const digitsRef = useRef('');
  const busyRef = useRef(false);
  const lockedUntilRef = useRef(0);
  const succeededRef = useRef(false);

  const syncDigits = useCallback((val: string) => {
    digitsRef.current = val;
    setDigits(val);
  }, []);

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

  const finishSuccess = useCallback(
    (method: 'pin' | 'device') => {
      succeededRef.current = true;
      setSucceeded(true);
      playPinSuccessSound(soundEnabled);
      triggerHaptic(vibrateEnabled, [18, 22, 20]);
      window.setTimeout(() => {
        onSuccess(method);
      }, 115);
    },
    [onSuccess, soundEnabled, vibrateEnabled]
  );

  const verifyCurrent = useCallback(
    async (pin: string) => (isTwoStep ? verifyTwoStepPin(uid, pin) : verifyAppPin(uid, pin)),
    [isTwoStep, uid]
  );

  const saveNew = useCallback(
    async (pin: string) => {
      if (isTwoStep) {
        await setTwoStepPin(uid, pin);
      } else {
        await setAppPin(uid, pin);
      }
    },
    [isTwoStep, uid]
  );

  const triggerError = useCallback(
    (msg: string) => {
      playPinErrorSound(soundEnabled);
      triggerHaptic(vibrateEnabled, [35, 35, 45]);
      lockedUntilRef.current = performance.now() + 280;
      syncDigits('');
      setError(msg);
      setShaking(true);
      window.setTimeout(() => setShaking(false), 320);
    },
    [soundEnabled, vibrateEnabled, syncDigits]
  );

  const handleUsePhoneLock = useCallback(async () => {
    busyRef.current = true;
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
        finishSuccess('device');
      } else if (res.reason === 'not_enrolled') {
        setDeviceAvailable(false);
        setError('No phone screen lock found. Set a 4-digit Textify PIN instead.');
      }
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [finishSuccess, kind, mode, uid]);

  const handleDigit = useCallback(
    (d: string) => {
      if (
        busyRef.current ||
        succeededRef.current ||
        performance.now() < lockedUntilRef.current ||
        digitsRef.current.length >= 4
      ) {
        return;
      }
      playPinKeySound(soundEnabled, d);
      triggerHaptic(vibrateEnabled, 10);
      setError(null);
      const next = digitsRef.current + d;
      syncDigits(next);
      if (next.length < 4) return;

      busyRef.current = true;
      setBusy(true);
      window.requestAnimationFrame(() => {
        void (async () => {
          try {
            if (stage === 'current') {
              const exists = isTwoStep ? hasTwoStepPin(uid) : hasAppPin(uid);
              if (!exists) {
                finishSuccess('pin');
                return;
              }
              const ok = await verifyCurrent(next);
              if (!ok) {
                triggerError('Incorrect PIN. Try again.');
                return;
              }
              if (mode === 'verify') {
                finishSuccess('pin');
              } else {
                playPinSuccessSound(soundEnabled);
                lockedUntilRef.current = performance.now() + 140;
                syncDigits('');
                setStage('new');
              }
              return;
            }

            if (stage === 'new') {
              setFirstPin(next);
              lockedUntilRef.current = performance.now() + 140;
              syncDigits('');
              setStage('confirm');
              return;
            }

            if (next === firstPin) {
              await saveNew(next);
              finishSuccess('pin');
            } else {
              setFirstPin('');
              setStage('new');
              triggerError("PINs didn't match. Please start again.");
            }
          } finally {
            busyRef.current = false;
            setBusy(false);
          }
        })();
      });
    },
    [
      soundEnabled,
      vibrateEnabled,
      stage,
      isTwoStep,
      uid,
      verifyCurrent,
      mode,
      firstPin,
      saveNew,
      finishSuccess,
      triggerError,
      syncDigits,
    ]
  );

  const handleBackspace = useCallback(() => {
    if (
      busyRef.current ||
      succeededRef.current ||
      performance.now() < lockedUntilRef.current ||
      digitsRef.current.length === 0
    ) {
      return;
    }
    playPinBackspaceSound(soundEnabled);
    triggerHaptic(vibrateEnabled, 8);
    setError(null);
    syncDigits(digitsRef.current.slice(0, -1));
  }, [soundEnabled, vibrateEnabled, syncDigits]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key >= '0' && e.key <= '9') {
        handleDigit(e.key);
      } else if (e.key === 'Backspace') {
        handleBackspace();
      } else if (e.key === 'Escape' && !busy) {
        onCancel();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleDigit, handleBackspace, busy, onCancel]);

  const resolvedTitle = succeeded
    ? 'Verified!'
    : title ||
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

  const resolvedSubtitle = succeeded
    ? 'Done.'
    : subtitle ||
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
      className="sheet-backdrop absolute inset-0 z-[75] flex items-end sm:items-center justify-center bg-black/45 sm:p-4 backdrop-blur-[2px]"
      onClick={() => {
        if (!busy && !succeeded) onCancel();
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label={resolvedTitle}
        className="sheet-up sm:modal-pop w-full sm:max-w-[392px] rounded-t-[32px] sm:rounded-[30px] bg-[var(--bg-app)] px-5 pt-5 pb-6 safe-bottom shadow-2xl ring-1 ring-[var(--border-subtle)] text-center"
      >
        <div className="flex items-center justify-between mb-1">
          <span
            className={`inline-flex h-10 w-10 items-center justify-center rounded-full transition-colors ${
              succeeded
                ? 'bg-[var(--online)] text-white'
                : 'bg-[var(--bg-peach)] text-[var(--ink-brand)]'
            }`}
          >
            {succeeded ? (
              <Check size={20} strokeWidth={2.8} />
            ) : isTwoStep ? (
              <ShieldCheck size={20} />
            ) : (
              <Lock size={20} />
            )}
          </span>
          <button
            type="button"
            disabled={busy || succeeded}
            onClick={onCancel}
            className="w-10 h-10 rounded-full flex items-center justify-center text-[var(--ink-primary)] hover:bg-[var(--bg-peach)]"
            aria-label="Close PIN dialog"
          >
            <X size={21} />
          </button>
        </div>

        <h2 className="text-[23px] font-extrabold text-[var(--ink-brand)]">{resolvedTitle}</h2>
        <p className="mt-1 text-[13.5px] text-[var(--ink-secondary)] leading-snug px-2">
          {resolvedSubtitle}
        </p>

        {allowDeviceAuthOption && deviceAvailable && stage !== 'confirm' && !succeeded && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleUsePhoneLock()}
            className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-[var(--bg-peach)] px-4 py-2 text-[12.5px] font-bold text-[var(--ink-brand)] hover:bg-[var(--bg-peach-strong)] pressable"
          >
            <Fingerprint size={16} />
            <span>
              {mode === 'setup' ? 'Use phone lock only instead' : 'Verify with phone lock'}
            </span>
          </button>
        )}

        <PinDots length={digits.length} error={shaking} success={succeeded} />

        <p
          role="alert"
          className={`min-h-[20px] mb-3 text-[12.5px] font-bold ${
            error ? 'text-[var(--danger)]' : 'text-transparent'
          }`}
        >
          {error || '.'}
        </p>

        <Keypad
          disabled={busy || succeeded}
          showBiometric={allowDeviceAuthOption && deviceAvailable && stage === 'current'}
          onDigit={handleDigit}
          onBackspace={handleBackspace}
          onBiometric={() => void handleUsePhoneLock()}
        />
      </div>
    </div>
  );
};
