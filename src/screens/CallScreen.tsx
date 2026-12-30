import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Lock,
  Mic,
  MicOff,
  MonitorOff,
  MonitorUp,
  MoreVertical,
  PhoneOff,
  SignalHigh,
  UserPlus,
  Video,
  VideoOff,
  Volume2,
  X,
} from 'lucide-react';
import type { ActiveCallSession, ChatThread } from '../types';
import { formatDurationCallClock } from '../services/storage';
import { Avatar } from '../components/Avatar';
import { CallWaves, TextifyLogo } from '../components/TextifyLogo';

interface CallScreenProps {
  call: ActiveCallSession;
  contacts: ChatThread[];
  localStream?: MediaStream | null;
  remoteStream?: MediaStream | null;
  remoteScreenFrame?: string | null;
  localScreenPreview?: string | null;
  peerScreenSharing?: boolean;
  onMinimize: () => void;
  onToggleSpeaker: () => void;
  onToggleMute: () => void;
  onToggleCamera: () => void;
  onToggleScreenShare: () => void;
  onAddParticipant: (name: string) => void;
  onEndCall: () => void;
  onToast: (msg: string) => void;
}

export const CallScreen: React.FC<CallScreenProps> = ({
  call,
  contacts,
  localStream,
  remoteStream,
  remoteScreenFrame = null,
  localScreenPreview = null,
  peerScreenSharing = false,
  onMinimize,
  onToggleSpeaker,
  onToggleMute,
  onToggleCamera,
  onToggleScreenShare,
  onAddParticipant,
  onEndCall,
  onToast,
}) => {
  const [addOpen, setAddOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const remoteAudioRef = useRef<HTMLAudioElement>(null);

  const hasRemoteVideo = Boolean(remoteStream?.getVideoTracks().some((t) => t.readyState === 'live'));
  const peerIsSharing = Boolean((peerScreenSharing || remoteScreenFrame) && !call.screenSharing);
  const isVideoLayout =
    call.type === 'video' ||
    hasRemoteVideo ||
    Boolean(remoteScreenFrame) ||
    peerIsSharing ||
    Boolean(call.screenSharing);

  useEffect(() => {
    if (localVideoRef.current && localStream) {
      localVideoRef.current.srcObject = localStream;
      void localVideoRef.current.play().catch(() => {});
    }
  }, [localStream, call.cameraOn, isVideoLayout]);

  useEffect(() => {
    if (!remoteStream) return;
    if (remoteVideoRef.current) {
      remoteVideoRef.current.muted = true;
      if (remoteVideoRef.current.srcObject !== remoteStream) {
        remoteVideoRef.current.srcObject = remoteStream;
      }
      void remoteVideoRef.current.play().catch(() => {});
    }
  }, [remoteStream, hasRemoteVideo, isVideoLayout]);

  useEffect(() => {
    const el = remoteAudioRef.current;
    if (!el || !remoteStream) return;
    const ensurePlay = () => {
      el.muted = false;
      el.volume = 1;
      if (el.srcObject !== remoteStream) {
        el.srcObject = remoteStream;
      }
      void el.play().catch(() => {});
    };
    ensurePlay();
    const audioTracks = remoteStream.getAudioTracks();
    audioTracks.forEach((t) => {
      t.addEventListener('unmute', ensurePlay);
    });
    remoteStream.addEventListener('addtrack', ensurePlay);
    const onGesture = () => ensurePlay();
    window.addEventListener('pointerdown', onGesture, { passive: true });
    return () => {
      audioTracks.forEach((t) => {
        t.removeEventListener('unmute', ensurePlay);
      });
      remoteStream.removeEventListener('addtrack', ensurePlay);
      window.removeEventListener('pointerdown', onGesture);
    };
  }, [remoteStream]);

  const availableContacts = contacts.filter(
    (c) =>
      !c.isGroup &&
      c.id !== call.contactId &&
      c.peerUid !== call.contactId &&
      !call.participants.includes(c.name)
  );

  // Clean unobstructed VIDEO / SCREEN-SHARE layout (tap video to hide/show controls!)
  // Single persistent <audio> stays mounted outside the layout branch so switching between
  // Voice and Screen-share/Video never unmounts or silences remote audio!
  return (
    <>
      <audio ref={remoteAudioRef} autoPlay playsInline />
      {isVideoLayout ? (
      <div
        className="absolute inset-0 z-40 flex flex-col bg-[#140F0C] overflow-hidden select-none"
        onClick={() => setControlsVisible((v) => !v)}
      >
        <video
          ref={remoteVideoRef}
          autoPlay
          playsInline
          muted
          className={`absolute inset-0 w-full h-full object-cover z-0 ${remoteScreenFrame ? 'opacity-0' : ''}`}
        />

        {/* Remote live screen share received over WebRTC DataChannel (native Android APK!) */}
        {remoteScreenFrame && (
          <img
            src={remoteScreenFrame}
            alt={`${call.contactName}'s shared screen`}
            className="absolute inset-0 w-full h-full object-contain bg-black z-10"
          />
        )}

        {/* Waiting state while peer just started sharing before first frame arrives */}
        {peerIsSharing && !remoteScreenFrame && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-[#18120E] px-6 text-center gap-3">
            <span className="inline-flex items-center gap-2 rounded-full bg-white/10 px-4 py-2 text-[13px] font-semibold text-white/90 ring-1 ring-white/15">
              <MonitorUp size={15} className="text-[var(--accent)] animate-pulse" />
              {call.contactName} is sharing their screen…
            </span>
          </div>
        )}

        {/* Local screen share status when sender is sharing (Voice or Video call) */}
        {call.screenSharing && !remoteScreenFrame && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-[#18120E] px-6 text-center gap-3">
            {localScreenPreview && (
              <img
                src={localScreenPreview}
                alt="Your shared screen preview"
                className="max-h-[54vh] w-auto rounded-2xl ring-2 ring-[var(--accent)] shadow-2xl object-contain bg-black"
              />
            )}
            <span className="inline-flex items-center gap-2 rounded-full bg-[var(--accent)]/20 px-4 py-1.5 text-[13px] font-bold text-[#FBC58E] ring-1 ring-[var(--accent)]/40">
              <MonitorUp size={15} />
              You&apos;re sharing your screen
            </span>
          </div>
        )}

        {/* Compact Local PiP tucked cleanly in corner */}
        {call.type === 'video' && localStream && call.cameraOn && (
          <div
            onClick={(e) => e.stopPropagation()}
            className="absolute right-3.5 top-20 z-20 w-[84px] h-[120px] rounded-2xl overflow-hidden ring-2 ring-white/75 shadow-xl bg-black"
          >
            <video
              ref={localVideoRef}
              autoPlay
              playsInline
              muted
              className="w-full h-full object-cover scale-x-[-1]"
            />
          </div>
        )}

        {/* Slim Top Overlay Bar (auto-toggles on tap) */}
        <header
          onClick={(e) => e.stopPropagation()}
          className={`relative z-30 safe-top px-3 pb-3 flex items-center justify-between bg-gradient-to-b from-black/60 to-transparent transition-opacity duration-200 ${
            controlsVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
        >
          <button
            type="button"
            onClick={onMinimize}
            className="w-10 h-10 rounded-full bg-black/35 text-white flex items-center justify-center backdrop-blur-sm pressable"
            aria-label="Minimize call"
          >
            <ChevronDown size={23} strokeWidth={2.2} />
          </button>

          <div className="flex flex-col items-center rounded-full bg-black/40 px-4 py-1.5 backdrop-blur-md">
            <span className="text-[14px] font-bold text-white leading-tight max-w-[180px] truncate">
              {call.contactName}
            </span>
            <span className="text-[11px] font-semibold text-white/85 tabular-nums flex items-center gap-1">
              <SignalHigh
                size={11}
                className={call.phase === 'ringing' ? 'text-[var(--accent)]' : 'text-[var(--online)]'}
              />
              {remoteScreenFrame
                ? `${call.contactName}'s screen`
                : call.screenSharing
                  ? 'Sharing screen'
                  : call.phase === 'ringing'
                    ? call.direction === 'incoming'
                      ? 'Connecting…'
                      : 'Calling…'
                    : formatDurationCallClock(call.elapsedSec)}
            </span>
          </div>

          <button
            type="button"
            onClick={() => setAddOpen(true)}
            className="w-10 h-10 rounded-full bg-black/35 text-white flex items-center justify-center backdrop-blur-sm pressable"
            aria-label="Add to call"
          >
            <UserPlus size={18} />
          </button>
        </header>

        {/* Spacer leaves entire center video completely clear */}
        <div className="flex-1" />

        {/* Sleek Single-Row Bottom Glass Control Dock */}
        <footer
          onClick={(e) => e.stopPropagation()}
          className={`relative z-30 safe-bottom pb-5 flex justify-center transition-opacity duration-200 ${
            controlsVisible ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
        >
          <div className="inline-flex items-center gap-3 rounded-full bg-black/55 px-4 py-2.5 backdrop-blur-md ring-1 ring-white/15 shadow-2xl">
            <button
              type="button"
              onClick={onToggleMute}
              aria-label={call.muted ? 'Unmute' : 'Mute'}
              className={`flex h-12 w-12 items-center justify-center rounded-full transition-colors pressable ${
                call.muted ? 'bg-white text-[#24160E]' : 'bg-white/20 text-white'
              }`}
            >
              {call.muted ? <MicOff size={20} /> : <Mic size={20} />}
            </button>

            <button
              type="button"
              onClick={onToggleCamera}
              aria-label={call.cameraOn ? 'Turn camera off' : 'Turn camera on'}
              className={`flex h-12 w-12 items-center justify-center rounded-full transition-colors pressable ${
                !call.cameraOn ? 'bg-white text-[#24160E]' : 'bg-white/20 text-white'
              }`}
            >
              {call.cameraOn ? <Video size={20} /> : <VideoOff size={20} />}
            </button>

            <button
              type="button"
              onClick={() => {
                if (peerIsSharing) {
                  onToast(`${call.contactName} is already sharing their screen.`);
                  return;
                }
                onToggleScreenShare();
              }}
              aria-disabled={peerIsSharing}
              aria-label={
                call.screenSharing
                  ? 'Stop screen share'
                  : peerIsSharing
                    ? `${call.contactName} is sharing`
                    : 'Share screen'
              }
              className={`flex h-12 w-12 items-center justify-center rounded-full transition-colors ${
                call.screenSharing
                  ? 'bg-[var(--accent)] text-white pressable'
                  : peerIsSharing
                    ? 'bg-white/10 text-white/40 opacity-60 cursor-not-allowed'
                    : 'bg-white/20 text-white pressable'
              }`}
            >
              {call.screenSharing ? <MonitorOff size={20} /> : <MonitorUp size={20} />}
            </button>

            <button
              type="button"
              onClick={onEndCall}
              aria-label="End call"
              className="flex h-12 w-12 items-center justify-center rounded-full bg-[var(--call-end)] text-white shadow-lg pressable"
            >
              <PhoneOff size={21} strokeWidth={2.3} />
            </button>
          </div>
        </footer>

        {addOpen && (
          <div
            onClick={(e) => {
              e.stopPropagation();
              setAddOpen(false);
            }}
            className="absolute inset-0 z-50 flex items-end justify-center bg-black/40 backdrop-blur-[2px]"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full rounded-t-3xl bg-[var(--bg-app)] p-5 shadow-2xl safe-bottom"
            >
              <div className="flex items-center justify-between mb-3">
                <h2 className="text-[17px] font-bold text-[var(--ink-brand)]">Add to call</h2>
                <button
                  type="button"
                  onClick={() => setAddOpen(false)}
                  className="w-9 h-9 rounded-full flex items-center justify-center hover:bg-[var(--bg-peach)]"
                  aria-label="Close participant picker"
                >
                  <X size={18} />
                </button>
              </div>
              {availableContacts.length === 0 ? (
                <p className="py-5 text-center text-[13.5px] text-[var(--ink-muted)]">
                  No additional friends available right now.
                </p>
              ) : (
                <ul className="divide-y divide-[var(--border-subtle)]">
                  {availableContacts.map((c) => (
                    <li key={c.id}>
                      <button
                        type="button"
                        onClick={() => {
                          onAddParticipant(c.name);
                          setAddOpen(false);
                          onToast(`${c.name} added to call`);
                        }}
                        className="flex w-full items-center gap-3 py-3 px-1 rounded-xl hover:bg-[var(--bg-card)] pressable"
                      >
                        <Avatar src={c.avatar} name={c.name} size={42} />
                        <div className="text-left flex-1 min-w-0">
                          <div className="text-[15px] font-bold text-[var(--ink-primary)] truncate">
                            {c.name}
                          </div>
                          <div className="text-[12.5px] text-[var(--ink-muted)]">{c.handle}</div>
                        </div>
                        <span className="rounded-full bg-[var(--bg-peach)] px-3 py-1 text-[12px] font-bold text-[var(--ink-brand)]">
                          Add
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        )}
      </div>
      ) : (
    <div className="absolute inset-0 z-40 flex flex-col bg-[var(--bg-app)] overflow-hidden select-none">
      <CallWaves />

      <header className="relative z-20 safe-top px-3 pb-2 flex items-center justify-between shrink-0">
        <button
          type="button"
          onClick={onMinimize}
          className="w-11 h-11 rounded-full flex items-center justify-center text-[var(--ink-primary)] hover:bg-[var(--bg-peach)] pressable"
          aria-label="Minimize call"
        >
          <ChevronDown size={26} strokeWidth={2.2} />
        </button>

        <div className="flex flex-col items-center">
          <div className="flex items-center gap-2">
            <TextifyLogo size={26} />
            <span className="text-[19px] font-extrabold tracking-[-0.025em] text-[var(--ink-brand)]">
              Textify
            </span>
          </div>
          <div className="mt-0.5 flex items-center gap-1 text-[11.5px] font-medium text-[var(--ink-secondary)]">
            <Lock size={11} strokeWidth={2.2} aria-hidden="true" />
            <span>End-to-end encrypted</span>
          </div>
        </div>

        <div className="relative">
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            className="w-11 h-11 rounded-full flex items-center justify-center text-[var(--ink-primary)] hover:bg-[var(--bg-peach)] pressable"
            aria-label="Call options"
            aria-expanded={menuOpen}
          >
            <MoreVertical size={20} strokeWidth={2} />
          </button>
        </div>
      </header>

      {/* Root-level backdrop & menu so outside taps anywhere on call screen close it */}
      {menuOpen && (
        <>
          <div
            className="absolute inset-0 z-[35]"
            onClick={() => setMenuOpen(false)}
            aria-hidden="true"
          />
          <div
            role="menu"
            style={{ top: 'calc(max(10px, env(safe-area-inset-top)) + 48px)' }}
            className="menu-pop absolute right-3 z-[40] w-48 rounded-2xl bg-[var(--bg-surface)] py-1.5 shadow-[0_12px_32px_rgba(80,27,0,0.16)] ring-1 ring-[var(--border-subtle)]"
          >
            <button
              type="button"
              role="menuitem"
              aria-disabled={peerIsSharing}
              onClick={() => {
                setMenuOpen(false);
                if (peerIsSharing) {
                  onToast(`${call.contactName} is already sharing their screen.`);
                  return;
                }
                onToggleScreenShare();
              }}
              className={`flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-[13.5px] font-medium ${
                peerIsSharing
                  ? 'text-[var(--ink-muted)] opacity-60'
                  : 'text-[var(--ink-primary)] hover:bg-[var(--bg-peach)]'
              }`}
            >
              <MonitorUp size={15} />
              <span>
                {call.screenSharing
                  ? 'Stop sharing'
                  : peerIsSharing
                    ? 'Screen in use'
                    : 'Share screen'}
              </span>
            </button>
          </div>
        </>
      )}

      <main className="relative z-10 flex flex-1 flex-col items-center justify-center px-6 -mt-4">
        <div className="relative flex items-center justify-center">
          <span
            aria-hidden="true"
            className="call-halo absolute inset-0 rounded-full bg-[var(--bg-peach-strong)]"
            style={{ margin: -12 }}
          />
          <div className="relative rounded-full p-2 bg-[var(--bg-surface)] ring-2 ring-[var(--bg-peach-strong)] shadow-md">
            <Avatar src={call.avatar} name={call.contactName} size={164} />
          </div>
        </div>

        <h1 className="mt-7 text-[34px] leading-tight font-extrabold tracking-[-0.03em] text-center text-[var(--ink-brand)]">
          {call.contactName}
        </h1>

        <p className="mt-1 text-[16px] font-medium text-[var(--ink-secondary)]">
          Voice Call
        </p>

        <div className="mt-4 inline-flex items-center gap-2.5 rounded-full bg-[var(--bg-peach)]/95 px-5 py-2 shadow-xs">
          <SignalHigh
            size={20}
            strokeWidth={2.6}
            className={call.phase === 'ringing' ? 'text-[var(--accent)] animate-pulse' : 'text-[var(--online)]'}
            aria-hidden="true"
          />
          <span className="text-[19px] font-semibold tracking-[0.02em] text-[var(--ink-primary)] tabular-nums">
            {call.phase === 'ringing'
              ? call.direction === 'incoming'
                ? 'Connecting…'
                : 'Calling…'
              : formatDurationCallClock(call.elapsedSec)}
          </span>
        </div>

        <div className="mt-9 grid grid-cols-4 gap-3 w-full max-w-[336px]">
          <button
            type="button"
            onClick={onToggleSpeaker}
            aria-pressed={call.speaker}
            className="flex flex-col items-center gap-1.5 pressable"
          >
            <span
              className={`flex h-[60px] w-[60px] items-center justify-center rounded-[20px] transition-colors ${
                call.speaker
                  ? 'bg-[var(--bg-peach-strong)] text-[var(--ink-brand)]'
                  : 'bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-[var(--shadow-soft)] ring-1 ring-[var(--border-subtle)]'
              }`}
            >
              <Volume2 size={23} strokeWidth={2} />
            </span>
            <span className="text-[12px] font-semibold text-[var(--ink-primary)]">Speaker</span>
          </button>

          <button
            type="button"
            onClick={onToggleMute}
            aria-pressed={call.muted}
            className="flex flex-col items-center gap-1.5 pressable"
          >
            <span
              className={`flex h-[60px] w-[60px] items-center justify-center rounded-[20px] transition-colors ${
                call.muted
                  ? 'bg-[var(--bg-peach-strong)] text-[var(--ink-brand)]'
                  : 'bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-[var(--shadow-soft)] ring-1 ring-[var(--border-subtle)]'
              }`}
            >
              {call.muted ? <MicOff size={23} strokeWidth={2} /> : <Mic size={23} strokeWidth={2} />}
            </span>
            <span className="text-[12px] font-semibold text-[var(--ink-primary)]">Mute</span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (peerIsSharing) {
                onToast(`${call.contactName} is already sharing their screen.`);
                return;
              }
              onToggleScreenShare();
            }}
            aria-disabled={peerIsSharing}
            aria-pressed={Boolean(call.screenSharing)}
            className={`flex flex-col items-center gap-1.5 ${peerIsSharing ? 'opacity-50' : 'pressable'}`}
          >
            <span
              className={`flex h-[60px] w-[60px] items-center justify-center rounded-[20px] transition-colors ${
                call.screenSharing
                  ? 'bg-[var(--accent)] text-white'
                  : 'bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-[var(--shadow-soft)] ring-1 ring-[var(--border-subtle)]'
              }`}
            >
              {call.screenSharing ? <MonitorOff size={22} /> : <MonitorUp size={22} />}
            </span>
            <span className="text-[12px] font-semibold text-[var(--ink-primary)]">
              {peerIsSharing ? 'In use' : 'Share'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setAddOpen(true)}
            className="flex flex-col items-center gap-1.5 pressable"
          >
            <span className="flex h-[60px] w-[60px] items-center justify-center rounded-[20px] bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-[var(--shadow-soft)] ring-1 ring-[var(--border-subtle)]">
              <UserPlus size={22} strokeWidth={2} />
            </span>
            <span className="text-[12px] font-semibold text-[var(--ink-primary)]">Add</span>
          </button>
        </div>
      </main>

      <footer className="relative z-10 safe-bottom pb-9 pt-4 flex flex-col items-center shrink-0">
        <button
          type="button"
          onClick={onEndCall}
          className="flex h-[72px] w-[72px] items-center justify-center rounded-full bg-[var(--call-end)] text-white ring-4 ring-[var(--bg-surface)]/80 shadow-[var(--shadow-end-call)] hover:bg-[var(--call-end-hover)] pressable"
          aria-label="End call"
        >
          <PhoneOff size={28} strokeWidth={2.3} />
        </button>
      </footer>

      {addOpen && (
        <div
          onClick={() => setAddOpen(false)}
          className="absolute inset-0 z-50 flex items-end justify-center bg-black/30 backdrop-blur-[2px]"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full rounded-t-3xl bg-[var(--bg-app)] p-5 shadow-2xl safe-bottom"
          >
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-[17px] font-bold text-[var(--ink-brand)]">Add to call</h2>
              <button
                type="button"
                onClick={() => setAddOpen(false)}
                className="w-9 h-9 rounded-full flex items-center justify-center hover:bg-[var(--bg-peach)]"
                aria-label="Close participant picker"
              >
                <X size={18} />
              </button>
            </div>
            {availableContacts.length === 0 ? (
              <p className="py-6 text-center text-[14px] text-[var(--ink-muted)]">
                No additional friends available right now.
              </p>
            ) : (
              <ul className="divide-y divide-[var(--border-subtle)]">
                {availableContacts.map((c) => (
                  <li key={c.id}>
                    <button
                      type="button"
                      onClick={() => {
                        onAddParticipant(c.name);
                        setAddOpen(false);
                        onToast(`${c.name} added to call`);
                      }}
                      className="flex w-full items-center gap-3 py-3 px-1 rounded-xl hover:bg-[var(--bg-card)] pressable"
                    >
                      <Avatar src={c.avatar} name={c.name} size={42} />
                      <div className="text-left flex-1 min-w-0">
                        <div className="text-[15px] font-bold text-[var(--ink-primary)] truncate">
                          {c.name}
                        </div>
                        <div className="text-[12.5px] text-[var(--ink-muted)]">{c.handle}</div>
                      </div>
                      <span className="rounded-full bg-[var(--bg-peach)] px-3 py-1 text-[12px] font-bold text-[var(--ink-brand)]">
                        Add
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
      )}
    </>
  );
};
