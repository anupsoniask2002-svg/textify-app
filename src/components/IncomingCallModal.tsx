import React from 'react';
import { Phone, PhoneOff, Video } from 'lucide-react';
import type { IncomingCallDoc } from '../types';
import { Avatar } from './Avatar';
import { CallWaves, TextifyLogo } from './TextifyLogo';

interface IncomingCallModalProps {
  incoming: IncomingCallDoc;
  onAccept: () => void;
  onDecline: () => void;
}

export const IncomingCallModal: React.FC<IncomingCallModalProps> = ({
  incoming,
  onAccept,
  onDecline,
}) => {
  return (
    <div className="sheet-backdrop absolute inset-0 z-50 flex flex-col items-center justify-between bg-[var(--bg-app)] overflow-hidden py-12 px-6 select-none">
      <CallWaves />

      <div className="relative z-10 flex items-center gap-2">
        <TextifyLogo size={28} />
        <span className="text-[20px] font-extrabold text-[var(--ink-brand)]">Textify</span>
      </div>

      <div className="relative z-10 flex flex-col items-center text-center">
        <div className="relative flex items-center justify-center">
          <span
            aria-hidden="true"
            className="call-halo absolute inset-0 rounded-full bg-[var(--bg-peach-strong)]"
            style={{ margin: -16 }}
          />
          <div className="relative rounded-full p-2 bg-[var(--bg-surface)] ring-2 ring-[var(--accent)] shadow-lg">
            <Avatar src={incoming.callerAvatar} name={incoming.callerName} size={156} />
          </div>
        </div>
        <h2 className="mt-7 text-[32px] font-extrabold tracking-[-0.025em] text-[var(--ink-brand)]">
          {incoming.callerName}
        </h2>
        <p className="mt-1.5 text-[16px] font-semibold text-[var(--ink-secondary)]">
          Incoming {incoming.type === 'video' ? 'Video' : 'Voice'} Call…
        </p>
      </div>

      <div className="relative z-10 flex items-center justify-center gap-16 pb-6">
        <div className="flex flex-col items-center gap-2">
          <button
            type="button"
            onClick={onDecline}
            className="flex h-[68px] w-[68px] items-center justify-center rounded-full bg-[var(--call-end)] text-white shadow-[var(--shadow-end-call)] pressable"
            aria-label="Decline call"
          >
            <PhoneOff size={27} strokeWidth={2.2} />
          </button>
          <span className="text-[13.5px] font-bold text-[var(--ink-primary)]">Decline</span>
        </div>

        <div className="flex flex-col items-center gap-2">
          <button
            type="button"
            onClick={onAccept}
            className="ring-pulse flex h-[68px] w-[68px] items-center justify-center rounded-full bg-[var(--online)] text-white shadow-lg pressable"
            aria-label="Accept call"
          >
            {incoming.type === 'video' ? (
              <Video size={27} strokeWidth={2.2} />
            ) : (
              <Phone size={27} strokeWidth={2.2} />
            )}
          </button>
          <span className="text-[13.5px] font-bold text-[var(--ink-primary)]">Answer</span>
        </div>
      </div>
    </div>
  );
};