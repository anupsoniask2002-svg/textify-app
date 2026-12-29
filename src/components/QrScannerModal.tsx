import React, { useCallback, useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import {
  Camera,
  Copy,
  ImageUp,
  Loader2,
  MessageSquareText,
  RotateCcw,
  ScanLine,
  Search,
  UserPlus,
  X,
} from 'lucide-react';
import type { ParticipantProfile, UserProfile } from '../types';
import { QrCodeSvg } from './QrCodeSvg';
import { Avatar } from './Avatar';

interface QrModalProps {
  profile: UserProfile;
  existingFriendUids?: string[];
  onFindUser: (query: string) => Promise<ParticipantProfile | null>;
  onAddFriend: (friend: ParticipantProfile) => Promise<void>;
  onOpenExistingChat?: (peerUid: string) => void;
  onClose: () => void;
  onToast: (msg: string) => void;
}

type BarcodeDetectorLike = {
  detect: (source: HTMLVideoElement | HTMLCanvasElement) => Promise<Array<{ rawValue?: string }>>;
};

export const QrModal: React.FC<QrModalProps> = ({
  profile,
  existingFriendUids = [],
  onFindUser,
  onAddFriend,
  onOpenExistingChat,
  onClose,
  onToast,
}) => {
  const [tab, setTab] = useState<'my' | 'scan'>('my');
  const [manualQuery, setManualQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [adding, setAdding] = useState(false);
  const [foundUser, setFoundUser] = useState<ParticipantProfile | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanTimerRef = useRef<number | null>(null);
  const scanSessionRef = useRef(0);
  const imgInputRef = useRef<HTMLInputElement>(null);

  const qrPayload = `textify://add/${profile.uid}`;

  // Instant non-blocking camera shutdown: flip UI first, then release hardware tracks asynchronously
  const stopCamera = useCallback(() => {
    scanSessionRef.current += 1;
    if (scanTimerRef.current !== null) {
      window.clearTimeout(scanTimerRef.current);
      scanTimerRef.current = null;
    }
    const video = videoRef.current;
    if (video) {
      try {
        video.pause();
      } catch {
        // Ignore
      }
      video.srcObject = null;
    }
    const stream = streamRef.current;
    streamRef.current = null;
    setCameraStarting(false);
    setCameraActive(false);
    if (stream) {
      window.setTimeout(() => {
        stream.getTracks().forEach((t) => {
          try {
            t.stop();
          } catch {
            // Ignore
          }
        });
      }, 0);
    }
  }, []);

  useEffect(() => {
    return () => stopCamera();
  }, [stopCamera]);

  useEffect(() => {
    if (tab !== 'scan') stopCamera();
    setErrorMsg(null);
  }, [tab, stopCamera]);

  const handleLookup = useCallback(
    async (raw: string) => {
      const clean = raw.trim();
      if (!clean) return;
      setSearching(true);
      setErrorMsg(null);
      setFoundUser(null);
      try {
        const user = await onFindUser(clean);
        if (!user) {
          setErrorMsg('No Textify user found for that QR code or handle.');
        } else if (user.uid === profile.uid) {
          setErrorMsg("That's your own Textify account!");
        } else {
          setFoundUser(user);
        }
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Lookup failed. Check connection.');
      } finally {
        setSearching(false);
      }
    },
    [onFindUser, profile.uid]
  );

  const startCamera = async () => {
    if (cameraStarting || cameraActive) return;
    setCameraError(null);
    setErrorMsg(null);
    setFoundUser(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Camera API unavailable here. Upload a QR image or type a @username.');
      return;
    }

    const sessionId = ++scanSessionRef.current;
    setCameraStarting(true);

    try {
      // Lightweight resolution opens MUCH faster on Android WebView than default 1080p/4K
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 640 },
          height: { ideal: 480 },
          frameRate: { ideal: 15, max: 24 },
        },
        audio: false,
      });

      // If user pressed Stop / closed modal while camera was starting, release immediately
      if (scanSessionRef.current !== sessionId) {
        window.setTimeout(() => stream.getTracks().forEach((t) => t.stop()), 0);
        return;
      }

      streamRef.current = stream;
      setCameraStarting(false);
      setCameraActive(true);

      const video = videoRef.current;
      if (video) {
        video.srcObject = stream;
        void video.play().catch(() => {});
      }

      // Prefer hardware-accelerated native BarcodeDetector when available in Android WebView
      let detector: BarcodeDetectorLike | null = null;
      const BD = (
        window as unknown as {
          BarcodeDetector?: new (opts: { formats: string[] }) => BarcodeDetectorLike;
        }
      ).BarcodeDetector;
      if (BD) {
        try {
          detector = new BD({ formats: ['qr_code'] });
        } catch {
          detector = null;
        }
      }

      const scheduleNext = () => {
        if (scanSessionRef.current !== sessionId) return;
        scanTimerRef.current = window.setTimeout(() => void tick(), 140);
      };

      const tick = async () => {
        if (scanSessionRef.current !== sessionId) return;
        const v = videoRef.current;
        if (!v || v.readyState < 2 || !v.videoWidth || !v.videoHeight) {
          scheduleNext();
          return;
        }

        // Fast path: native BarcodeDetector
        if (detector) {
          try {
            const codes = await detector.detect(v);
            if (scanSessionRef.current !== sessionId) return;
            const raw = codes?.[0]?.rawValue;
            if (raw) {
              stopCamera();
              void handleLookup(raw);
              return;
            }
          } catch {
            detector = null;
          }
        }

        // Fallback: downscaled 320px canvas + throttled jsQR (~2–4ms per scan instead of 100ms+)
        const c = canvasRef.current;
        if (c) {
          const targetW = Math.min(320, v.videoWidth);
          const targetH = Math.max(1, Math.round((v.videoHeight / v.videoWidth) * targetW));
          if (c.width !== targetW || c.height !== targetH) {
            c.width = targetW;
            c.height = targetH;
          }
          const ctx = c.getContext('2d', { willReadFrequently: true });
          if (ctx) {
            ctx.drawImage(v, 0, 0, targetW, targetH);
            const imgData = ctx.getImageData(0, 0, targetW, targetH);
            const decoded = jsQR(imgData.data, imgData.width, imgData.height, {
              inversionAttempts: 'dontInvert',
            });
            if (decoded?.data) {
              stopCamera();
              void handleLookup(decoded.data);
              return;
            }
          }
        }
        scheduleNext();
      };

      scanTimerRef.current = window.setTimeout(() => void tick(), 180);
    } catch {
      if (scanSessionRef.current === sessionId) {
        setCameraError('Camera permission denied or busy. Pick a QR photo or type @username.');
        stopCamera();
      }
    }
  };

  const handleImageScan = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    stopCamera();
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxDim = 720;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.width * scale));
        c.height = Math.max(1, Math.round(img.height * scale));
        const ctx = c.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, c.width, c.height);
        const data = ctx.getImageData(0, 0, c.width, c.height);
        const code = jsQR(data.data, data.width, data.height);
        if (code?.data) {
          void handleLookup(code.data);
        } else {
          setErrorMsg('No QR code detected in that image.');
        }
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const alreadyFriend = foundUser ? existingFriendUids.includes(foundUser.uid) : false;

  return (
    <div
      className="sheet-backdrop absolute inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[2px]"
      onClick={() => {
        stopCamera();
        onClose();
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="modal-pop w-full max-w-[356px] max-h-[90dvh] textify-scroll rounded-[28px] bg-[var(--bg-app)] p-5 shadow-2xl ring-1 ring-[var(--border-subtle)]"
      >
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-[19px] font-extrabold text-[var(--ink-brand)]">
            Add Friend via QR
          </h2>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            className="w-9 h-9 rounded-full flex items-center justify-center text-[var(--ink-primary)] hover:bg-[var(--bg-peach)]"
            aria-label="Close QR modal"
          >
            <X size={19} />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-1.5 rounded-full bg-[var(--bg-card)] p-1 mb-4">
          <button
            type="button"
            onClick={() => setTab('my')}
            className={`rounded-full py-2 text-[13.5px] font-bold transition-colors ${
              tab === 'my'
                ? 'bg-[var(--bg-peach)] text-[var(--ink-brand)]'
                : 'text-[var(--ink-secondary)]'
            }`}
          >
            My QR Code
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
            Scan &amp; Add
          </button>
        </div>

        {tab === 'my' ? (
          <div className="flex flex-col items-center text-center">
            <QrCodeSvg value={qrPayload} size={172} />
            <div className="mt-4 text-[17px] font-extrabold text-[var(--ink-primary)]">
              {profile.name}
            </div>
            <div className="text-[13px] font-medium text-[var(--ink-secondary)]">
              {profile.username}
            </div>
            <p className="mt-2 text-[12px] text-[var(--ink-muted)] max-w-[260px]">
              Friends can scan this QR code from their Textify app to see your profile and add you.
            </p>
            <div className="mt-4 flex w-full gap-2">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(profile.username).catch(() => {});
                  onToast('Handle copied!');
                }}
                className="flex-1 inline-flex items-center justify-center gap-1.5 rounded-full bg-[var(--bg-peach)] py-2.5 text-[13px] font-bold text-[var(--ink-brand)] pressable"
              >
                <Copy size={14} />
                <span>Copy {profile.username}</span>
              </button>
            </div>
          </div>
        ) : foundUser ? (
          /* Full Friend Profile Preview BEFORE adding */
          <div className="flex flex-col items-center text-center rounded-3xl bg-[var(--bg-card)] p-5 ring-1 ring-[var(--border-subtle)] space-y-3">
            <Avatar
              src={foundUser.avatar}
              name={foundUser.name}
              size={88}
              online={Boolean(foundUser.online)}
              ring
            />
            <div>
              <h3 className="text-[20px] font-extrabold text-[var(--ink-primary)] leading-tight">
                {foundUser.name}
              </h3>
              <p className="text-[13.5px] font-semibold text-[var(--ink-secondary)] mt-0.5">
                {foundUser.handle}
              </p>
            </div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-[var(--bg-surface)] px-3 py-1 text-[12px] font-semibold text-[var(--ink-secondary)]">
              {foundUser.online && (
                <span className="h-2 w-2 rounded-full bg-[var(--online)]" aria-hidden="true" />
              )}
              <span>{foundUser.online ? 'Online now' : foundUser.lastSeen || 'Offline'}</span>
            </div>
            {foundUser.bio && (
              <p className="text-[13px] text-[var(--ink-secondary)] max-w-[260px] leading-snug">
                {foundUser.bio}
              </p>
            )}

            {errorMsg && (
              <p className="text-[12.5px] font-semibold text-[var(--danger)]">{errorMsg}</p>
            )}

            <div className="w-full space-y-2 pt-1">
              {alreadyFriend && onOpenExistingChat ? (
                <button
                  type="button"
                  onClick={() => {
                    onOpenExistingChat(foundUser.uid);
                    onClose();
                  }}
                  className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[var(--accent)] py-3 text-[14.5px] font-bold text-white shadow-[var(--shadow-fab)] pressable"
                >
                  <MessageSquareText size={17} />
                  <span>Already friends — Open chat</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={adding}
                  onClick={async () => {
                    setAdding(true);
                    setErrorMsg(null);
                    try {
                      await onAddFriend(foundUser);
                      onClose();
                    } catch (err) {
                      setErrorMsg(
                        err instanceof Error
                          ? err.message
                          : 'Could not add friend. Check connection and try again.'
                      );
                    } finally {
                      setAdding(false);
                    }
                  }}
                  className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[var(--accent)] py-3 text-[14.5px] font-bold text-white shadow-[var(--shadow-fab)] disabled:opacity-60 pressable"
                >
                  {adding ? (
                    <Loader2 size={16} className="animate-spin" />
                  ) : (
                    <UserPlus size={17} />
                  )}
                  <span>{adding ? 'Adding friend…' : 'Add friend'}</span>
                </button>
              )}

              <button
                type="button"
                disabled={adding}
                onClick={() => {
                  setFoundUser(null);
                  setErrorMsg(null);
                }}
                className="flex w-full items-center justify-center gap-1.5 rounded-2xl bg-[var(--bg-peach)] py-2.5 text-[13.5px] font-bold text-[var(--ink-brand)] pressable"
              >
                <RotateCcw size={14} />
                <span>Cancel / Scan another</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-3.5">
            {/* Live Camera Scanner Box */}
            <div className="relative overflow-hidden rounded-3xl bg-[var(--bg-card)] ring-1 ring-[var(--border-subtle)] aspect-square flex items-center justify-center">
              <video
                ref={videoRef}
                playsInline
                muted
                className={`w-full h-full object-cover ${cameraActive ? 'block' : 'hidden'}`}
              />
              <canvas ref={canvasRef} className="hidden" />

              {!cameraActive && !cameraStarting && (
                <div className="flex flex-col items-center text-center px-5 gap-3">
                  <div className="w-16 h-16 rounded-2xl bg-[var(--bg-peach)] text-[var(--accent)] flex items-center justify-center">
                    <ScanLine size={32} strokeWidth={1.8} />
                  </div>
                  <p className="text-[13px] text-[var(--ink-secondary)]">
                    Point your camera at a friend's QR code — you'll preview their profile before adding.
                  </p>
                  <div className="flex flex-wrap justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => void startCamera()}
                      className="inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 py-2 text-[13px] font-bold text-white shadow-[var(--shadow-fab)] pressable"
                    >
                      <Camera size={15} />
                      <span>Open camera</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => imgInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 rounded-full bg-[var(--bg-peach)] px-4 py-2 text-[13px] font-bold text-[var(--ink-brand)] pressable"
                    >
                      <ImageUp size={15} />
                      <span>From photo</span>
                    </button>
                  </div>
                </div>
              )}

              {cameraStarting && (
                <div className="flex flex-col items-center gap-2.5 px-5 text-center">
                  <Loader2 size={30} className="animate-spin text-[var(--accent)]" />
                  <p className="text-[13px] font-semibold text-[var(--ink-secondary)]">
                    Opening camera…
                  </p>
                  <button
                    type="button"
                    onClick={stopCamera}
                    className="mt-1 rounded-full bg-[var(--bg-peach)] px-4 py-1.5 text-[12px] font-bold text-[var(--ink-brand)]"
                  >
                    Cancel
                  </button>
                </div>
              )}

              {cameraActive && (
                <>
                  <div className="pointer-events-none absolute inset-6 rounded-2xl border-2 border-[var(--accent)] shadow-[0_0_0_999px_rgba(0,0,0,0.3)]" />
                  <button
                    type="button"
                    onClick={stopCamera}
                    className="absolute bottom-3 rounded-full bg-black/75 px-5 py-1.5 text-[12.5px] font-bold text-white pressable"
                  >
                    Stop camera
                  </button>
                </>
              )}
            </div>

            <input
              ref={imgInputRef}
              type="file"
              accept="image/*"
              onChange={handleImageScan}
              className="hidden"
            />

            {cameraError && (
              <p className="text-[12px] font-medium text-[var(--danger)] text-center">
                {cameraError}
              </p>
            )}

            {/* Manual @username / email / QR string lookup */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                stopCamera();
                void handleLookup(manualQuery);
              }}
              className="flex items-center gap-2"
            >
              <div className="flex flex-1 items-center gap-2 rounded-full bg-[var(--bg-surface)] px-3.5 py-2.5 ring-1 ring-[var(--border-input)] focus-within:ring-[var(--accent)]">
                <Search size={15} className="text-[var(--ink-muted)] shrink-0" />
                <input
                  type="text"
                  value={manualQuery}
                  onChange={(e) => setManualQuery(e.target.value)}
                  placeholder="Or type @username / email"
                  className="w-full bg-transparent text-[13.5px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={searching || !manualQuery.trim()}
                className="h-10 px-4 rounded-full bg-[var(--ink-brand)] text-[var(--bg-app)] text-[13px] font-bold disabled:opacity-40 pressable"
              >
                {searching ? <Loader2 size={15} className="animate-spin" /> : 'Find'}
              </button>
            </form>

            {searching && (
              <div className="flex items-center justify-center gap-2 py-2 text-[12.5px] font-semibold text-[var(--ink-secondary)]">
                <Loader2 size={14} className="animate-spin text-[var(--accent)]" />
                <span>Looking up profile…</span>
              </div>
            )}

            {errorMsg && (
              <p className="text-[12.5px] font-semibold text-[var(--danger)] text-center">
                {errorMsg}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
};