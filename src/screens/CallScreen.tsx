import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Lock,
  Mic,
  MicOff,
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
  onMinimize: () => void;
  onToggleSpeaker: () => void;
  onToggleMute: () => void;
  onToggleCamera: () => void;
  onAddParticipant: (name: string) => void;
  onEndCall: () => void;
  onToast: (msg: string) => void;
}

export const CallScreen: React.FC<CallScreenProps> = ({
  call,
  contacts,
  localStream,
  remoteStream,
  onMinimize,
  onToggleSpeaker,
  onToggleMute,
  onToggleCamera,
  onAddParticipant,
  onEndCall,
  onToast,
}) => {
  const [addOpen, setAddOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const remoteVideoRef = useRef<HTMLVideoElement>(null);
  const remoteAudioRef = useRef<HTMLAudioElement>(null);

  useEffect(() => {
    if (localVideoRef.current && localStream) {
      localVideoRef.current.srcObject = localStream;
    }
  }, [localStream, call.cameraOn]);

  useEffect(() => {
    if (remoteStream) {
      if (remoteVideoRef.current) {
        remoteVideoRef.current.srcObject = remoteStream;
        void remoteVideoRef.current.play().catch(() => {});
      }
      if (remoteAudioRef.current) {
        remoteAudioRef.current.srcObject = remoteStream;
        void remoteAudioRef.current.play().catch(() => {});
      }
    }
  }, [remoteStream]);

  const isVideoActive = call.type === 'video' && (Boolean(remoteStream) || Boolean(localStream));

  const availableContacts = contacts.filter(
    (c) =>
      !c.isGroup &&
      c.id !== call.contactId &&
      c.peerUid !== call.contactId &&
      !call.participants.includes(c.name)
  );

  return (
    <div className="absolute inset-0 z-40 flex flex-col bg-[var(--bg-app)] overflow-hidden select-none">
      {/* Hidden audio element for live WebRTC voice */}
      <audio ref={remoteAudioRef} autoPlay playsInline />

      {/* Fullscreen remote video if live video call */}
      {isVideoActive && (
        <video
          ref={remoteVideoRef}
          autoPlay
          playsInline
          className="absolute inset-0 w-full h-full object-cover z-0 bg-[#1a130f]"
        />
      )}

      {!isVideoActive && <CallWaves />}

      {/* Local PiP preview for Video Call */}
      {call.type === 'video' && localStream && call.cameraOn && (
        <div className="absolute right-4 top-24 z-30 w-24 h-36 rounded-2xl overflow-hidden ring-2 ring-white/80 shadow-xl bg-black">
          <video
            ref={localVideoRef}
            autoPlay
            playsInline
            muted
            className="w-full h-full object-cover scale-x-[-1]"
          />
        </div>
      )}

      {/* Top Bar */}
      <header
        className={`relative z-20 safe-top px-3 pb-2 flex items-center justify-between shrink-0 ${
          isVideoActive ? 'bg-gradient-to-b from-black/55 to-transparent text-white' : ''
        }`}
      >
        <button
          type="button"
          onClick={onMinimize}
          className={`w-11 h-11 rounded-full flex items-center justify-center pressable ${
            isVideoActive ? 'text-white hover:bg-white/20' : 'text-[var(--ink-primary)] hover:bg-[var(--bg-peach)]'
          }`}
          aria-label="Minimize call"
        >
          <ChevronDown size={26} strokeWidth={2.2} />
        </button>

        <div className="flex flex-col items-center">
          <div className="flex items-center gap-2">
            <TextifyLogo size={26} />
            <span
              className={`text-[19px] font-extrabold tracking-[-0.025em] ${
                isVideoActive ? 'text-white' : 'text-[var(--ink-brand)]'
              }`}
            >
              Textify
            </span>
          </div>
          <div
            className={`mt-0.5 flex items-center gap-1 text-[11.5px] font-medium ${
              isVideoActive ? 'text-white/85' : 'text-[var(--ink-secondary)]'
            }`}
          >
            <Lock size={11} strokeWidth={2.2} aria-hidden="true" />
            <span>
              {call.isLiveWebRtc ? 'End-to-end encrypted · WebRTC' : 'End-to-end encrypted'}
            </span>
          </div>
        </div>

        <div className="relative">
          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            className={`w-11 h-11 rounded-full flex items-center justify-center pressable ${
              isVideoActive ? 'text-white hover:bg-white/20' : 'text-[var(--ink-primary)] hover:bg-[var(--bg-peach)]'
            }`}
            aria-label="Call options"
            aria-expanded={menuOpen}
          >
            <MoreVertical size={20} strokeWidth={2} />
          </button>

          {menuOpen && (
            <>
              <div
                className="fixed inset-0 z-30"
                onClick={() => setMenuOpen(false)}
                aria-hidden="true"
              />
              <div
                role="menu"
                className="absolute right-0 top-12 z-40 w-48 rounded-2xl bg-[var(--bg-surface)] py-1.5 shadow-[0_12px_32px_rgba(80,27,0,0.14)] ring-1 ring-[var(--border-subtle)]"
              >
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    onToggleCamera();
                  }}
                  className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-[13.5px] font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-peach)]"
                >
                  {call.cameraOn ? <VideoOff size={15} /> : <Video size={15} />}
                  <span>{call.cameraOn ? 'Turn camera off' : 'Turn camera on'}</span>
                </button>
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    onToast(call.isLiveWebRtc ? 'Live WebRTC over Firestore' : 'Audio preview');
                  }}
                  className="flex w-full items-center gap-2.5 px-4 py-2.5 text-left text-[13.5px] font-medium text-[var(--ink-secondary)] hover:bg-[var(--bg-peach)]"
                >
                  <SignalHigh size={15} className="text-[var(--online)]" />
                  <span>{call.isLiveWebRtc ? 'P2P Direct Active' : 'Local preview'}</span>
                </button>
              </div>
            </>
          )}
        </div>
      </header>

      {/* Center Caller Identity */}
      <main className="relative z-10 flex flex-1 flex-col items-center justify-center px-6 -mt-4">
        {!isVideoActive && (
          <div className="relative flex items-center justify-center">
            <span
              aria-hidden="true"
              className="call-halo absolute inset-0 rounded-full bg-[var(--bg-peach-strong)]"
              style={{ margin: -12 }}
            />
            <div className="relative rounded-full p-2 bg-[var(--bg-surface)] ring-2 ring-[var(--bg-peach-strong)] shadow-md">
              <Avatar src={call.avatar} name={call.contactName} size={172} />
            </div>
          </div>
        )}

        <h1
          className={`text-[36px] leading-tight font-extrabold tracking-[-0.03em] text-center ${
            isVideoActive ? 'mt-auto text-white drop-shadow' : 'mt-7 text-[var(--ink-brand)]'
          }`}
        >
          {call.contactName}
        </h1>

        <p
          className={`mt-1 text-[17px] font-medium ${
            isVideoActive ? 'text-white/85 drop-shadow' : 'text-[var(--ink-secondary)]'
          }`}
        >
          {call.type === 'video' ? (call.cameraOn ? 'Video Call' : 'Video Call · Cam off') : 'Voice Call'}
        </p>

        {call.participants.length > 0 && (
          <div className="mt-2.5 flex flex-wrap justify-center gap-1.5">
            {call.participants.map((p) => (
              <span
                key={p}
                className="rounded-full bg-[var(--bg-peach)] px-3 py-0.5 text-[12px] font-semibold text-[var(--ink-brand)]"
              >
                + {p}
              </span>
            ))}
          </div>
        )}

        {/* Signal bars + live tabular timer pill */}
        <div className="mt-5 inline-flex items-center gap-2.5 rounded-full bg-[var(--bg-peach)]/95 px-5 py-2 shadow-xs">
          <SignalHigh
            size={20}
            strokeWidth={2.6}
            className={call.phase === 'ringing' ? 'text-[var(--accent)] animate-pulse' : 'text-[var(--online)]'}
            aria-hidden="true"
          />
          <span className="text-[19px] font-semibold tracking-[0.02em] text-[var(--ink-primary)] tabular-nums">
            {call.phase === 'ringing'
              ? 'Calling…'
              : formatDurationCallClock(call.elapsedSec)}
          </span>
        </div>

        {/* Action Tiles */}
        <div className="mt-10 grid grid-cols-3 gap-5 w-full max-w-[300px]">
          <button
            type="button"
            onClick={call.type === 'video' ? onToggleCamera : onToggleSpeaker}
            aria-pressed={call.type === 'video' ? !call.cameraOn : call.speaker}
            className="flex flex-col items-center gap-2 pressable"
          >
            <span
              className={`flex h-[68px] w-[68px] items-center justify-center rounded-[22px] transition-colors ${
                (call.type === 'video' ? !call.cameraOn : call.speaker)
                  ? 'bg-[var(--bg-peach-strong)] text-[var(--ink-brand)] shadow-xs'
                  : 'bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-[var(--shadow-soft)] ring-1 ring-[var(--border-subtle)]'
              }`}
            >
              {call.type === 'video' ? (
                call.cameraOn ? <Video size={26} strokeWidth={2} /> : <VideoOff size={26} strokeWidth={2} />
              ) : (
                <Volume2 size={26} strokeWidth={2} />
              )}
            </span>
            <span
              className={`text-[13.5px] font-semibold ${
                isVideoActive ? 'text-white drop-shadow' : 'text-[var(--ink-primary)]'
              }`}
            >
              {call.type === 'video' ? 'Camera' : 'Speaker'}
            </span>
          </button>

          <button
            type="button"
            onClick={onToggleMute}
            aria-pressed={call.muted}
            className="flex flex-col items-center gap-2 pressable"
          >
            <span
              className={`flex h-[68px] w-[68px] items-center justify-center rounded-[22px] transition-colors ${
                call.muted
                  ? 'bg-[var(--bg-peach-strong)] text-[var(--ink-brand)] shadow-xs'
                  : 'bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-[var(--shadow-soft)] ring-1 ring-[var(--border-subtle)]'
              }`}
            >
              {call.muted ? (
                <MicOff size={25} strokeWidth={2} />
              ) : (
                <Mic size={25} strokeWidth={2} />
              )}
            </span>
            <span
              className={`text-[13.5px] font-semibold ${
                isVideoActive ? 'text-white drop-shadow' : 'text-[var(--ink-primary)]'
              }`}
            >
              Mute
            </span>
          </button>

          <button
            type="button"
            onClick={() => setAddOpen(true)}
            className="flex flex-col items-center gap-2 pressable"
          >
            <span className="flex h-[68px] w-[68px] items-center justify-center rounded-[22px] bg-[var(--bg-surface)] text-[var(--ink-primary)] shadow-[var(--shadow-soft)] ring-1 ring-[var(--border-subtle)]">
              <UserPlus size={25} strokeWidth={2} />
            </span>
            <span
              className={`text-[13.5px] font-semibold ${
                isVideoActive ? 'text-white drop-shadow' : 'text-[var(--ink-primary)]'
              }`}
            >
              Add Call
            </span>
          </button>
        </div>
      </main>

      {/* Bottom End Call Button */}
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

      {/* Add Call Participant Sheet */}
      {addOpen && (
        <div className="absolute inset-0 z-50 flex items-end justify-center bg-black/30 backdrop-blur-[2px]">
          <div className="w-full rounded-t-3xl bg-[var(--bg-app)] p-5 shadow-2xl safe-bottom">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-[17px] font-bold text-[var(--ink-brand)]">
                Add to call
              </h2>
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
                        <div className="text-[12.5px] text-[var(--ink-muted)]">
                          {c.handle}
                        </div>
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
  );
};