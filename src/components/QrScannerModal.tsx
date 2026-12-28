import React, { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import {
  Camera,
  Copy,
  ImageUp,
  Loader2,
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
  onFindUser: (query: string) => Promise<ParticipantProfile | null>;
  onAddFriend: (friend: ParticipantProfile) => Promise<void>;
  onClose: () => void;
  onToast: (msg: string) => void;
}

export const QrModal: React.FC<QrModalProps> = ({
  profile,
  onFindUser,
  onAddFriend,
  onClose,
  onToast,
}) => {
  const [tab, setTab] = useState<'my' | 'scan'>('my');
  const [manualQuery, setManualQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [adding, setAdding] = useState(false);
  const [foundUser, setFoundUser] = useState<ParticipantProfile | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const imgInputRef = useRef<HTMLInputElement>(null);

  const qrPayload = `textify://add/${profile.uid}`;

  const stopCamera = () => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    return () => stopCamera();
  }, []);

  useEffect(() => {
    if (tab !== 'scan') stopCamera();
    setErrorMsg(null);
  }, [tab]);

  const handleLookup = async (raw: string) => {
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
  };

  const startCamera = async () => {
    setCameraError(null);
    setErrorMsg(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Camera API unavailable here. Upload a QR image or type a @username.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
      const video = videoRef.current;
      if (video) {
        video.srcObject = stream;
        await video.play();
      }
      const scanLoop = () => {
        const v = videoRef.current;
        const c = canvasRef.current;
        if (v && c && v.readyState >= v.HAVE_ENOUGH_DATA) {
          c.width = v.videoWidth;
          c.height = v.videoHeight;
          const ctx = c.getContext('2d');
          if (ctx) {
            ctx.drawImage(v, 0, 0, c.width, c.height);
            const imgData = ctx.getImageData(0, 0, c.width, c.height);
            const decoded = jsQR(imgData.data, imgData.width, imgData.height);
            if (decoded?.data) {
              stopCamera();
              void handleLookup(decoded.data);
              return;
            }
          }
        }
        rafRef.current = requestAnimationFrame(scanLoop);
      };
      rafRef.current = requestAnimationFrame(scanLoop);
    } catch {
      setCameraError('Camera permission denied. Upload a QR screenshot or enter @username.');
      stopCamera();
    }
  };

  const handleImageScan = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const c = document.createElement('canvas');
        c.width = img.width;
        c.height = img.height;
        const ctx = c.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0);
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

  return (
    <div
      className="absolute inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[2px]"
      onClick={() => {
        stopCamera();
        onClose();
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-[356px] max-h-[90dvh] textify-scroll rounded-[28px] bg-[var(--bg-app)] p-5 shadow-2xl ring-1 ring-[var(--border-subtle)]"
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
            Scan & Add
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
              Friends can scan this QR code from their Textify app to add you instantly.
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
              {!cameraActive && (
                <div className="flex flex-col items-center text-center px-5 gap-3">
                  <div className="w-16 h-16 rounded-2xl bg-[var(--bg-peach)] text-[var(--accent)] flex items-center justify-center">
                    <ScanLine size={32} strokeWidth={1.8} />
                  </div>
                  <p className="text-[13px] text-[var(--ink-secondary)]">
                    Point your camera at a friend's Textify QR code or pick a screenshot.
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
              {cameraActive && (
                <div className="pointer-events-none absolute inset-6 rounded-2xl border-2 border-[var(--accent)] shadow-[0_0_0_999px_rgba(0,0,0,0.3)]" />
              )}
              {cameraActive && (
                <button
                  type="button"
                  onClick={stopCamera}
                  className="absolute bottom-3 rounded-full bg-black/70 px-4 py-1.5 text-[12px] font-bold text-white"
                >
                  Stop camera
                </button>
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

            {errorMsg && (
              <p className="text-[12.5px] font-semibold text-[var(--danger)] text-center">
                {errorMsg}
              </p>
            )}

            {foundUser && (
              <div className="flex items-center gap-3 rounded-2xl bg-[var(--bg-peach)] p-3">
                <Avatar src={foundUser.avatar} name={foundUser.name} size={46} />
                <div className="min-w-0 flex-1">
                  <div className="text-[15px] font-bold text-[var(--ink-brand)] truncate">
                    {foundUser.name}
                  </div>
                  <div className="text-[12.5px] text-[var(--ink-secondary)] truncate">
                    {foundUser.handle}
                  </div>
                </div>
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
                  className="inline-flex items-center gap-1 rounded-full bg-[var(--accent)] px-3.5 py-2 text-[12.5px] font-bold text-white shadow-sm disabled:opacity-60 pressable"
                >
                  {adding ? <Loader2 size={14} className="animate-spin" /> : <UserPlus size={14} />}
                  <span>{adding ? 'Adding…' : 'Add'}</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
