import React from 'react';
import { PhoneOff, SignalHigh } from 'lucide-react';
import type { ActiveCallSession } from '../types';
import { formatDurationCallClock } from '../services/storage';
import { Avatar } from './Avatar';

interface MiniCallBarProps {
  call: ActiveCallSession;
  onExpand: () => void;
  onEnd: () => void;
}

export const MiniCallBar: React.FC<MiniCallBarProps> = ({ call, onExpand, onEnd }) => {
  return (
    <div className="safe-top z-30 flex items-center gap-3 px-4 py-2 bg-[var(--bg-peach)] border-b border-[var(--border-subtle)] text-[var(--ink-brand)]">
      <button
        type="button"
        onClick={onExpand}
        className="flex flex-1 items-center gap-2.5 text-left min-w-0 pressable rounded-lg py-0.5"
        aria-label={`Return to active call with ${call.contactName}`}
      >
        <Avatar src={call.avatar} name={call.contactName} size={30} />
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-bold truncate leading-tight">
            {call.contactName} · {call.type === 'video' ? 'Video' : 'Voice'}
          </div>
          <div className="flex items-center gap-1.5 text-[11px] font-medium text-[var(--ink-secondary)] tabular-nums">
            <SignalHigh size={13} className="text-[var(--online)]" aria-hidden="true" />
            <span>
              {call.phase === 'ringing' ? 'Calling…' : formatDurationCallClock(call.elapsedSec)}
            </span>
          </div>
        </div>
      </button>
      <button
        type="button"
        onClick={onEnd}
        className="w-9 h-9 rounded-full bg-[var(--call-end)] text-white flex items-center justify-center shadow-sm pressable hover:bg-[var(--call-end-hover)]"
        aria-label="End active call"
      >
        <PhoneOff size={16} />
      </button>
    </div>
  );
};
