import React from 'react';
import {
  ArrowDownLeft,
  ArrowLeft,
  ArrowUpRight,
  Ban,
  Clock,
  Lock,
  MessageSquareText,
  Phone,
  PhoneMissed,
  Trash2,
  Video,
  Wifi,
} from 'lucide-react';
import type { CallRecord, CallType } from '../types';
import { formatDuration, formatDurationHuman } from '../services/storage';
import { Avatar } from '../components/Avatar';
import { TextifyLogo } from '../components/TextifyLogo';

interface CallDetailsScreenProps {
  call: CallRecord;
  contactHistory: CallRecord[];
  isBlocked: boolean;
  onBack: () => void;
  onStartCall: (type: CallType) => void;
  onOpenChat: (contactId: string) => void;
  onSelectCall: (callId: string) => void;
  onDeleteCall: (callId: string) => void;
  onToggleBlock: (contactId: string) => void;
  hasMiniCallBar?: boolean;
}

export const CallDetailsScreen: React.FC<CallDetailsScreenProps> = ({
  call,
  contactHistory,
  isBlocked,
  onBack,
  onStartCall,
  onOpenChat,
  onSelectCall,
  onDeleteCall,
  onToggleBlock,
  hasMiniCallBar = false,
}) => {
  const isMissed = call.direction === 'missed';

  const directionText =
    call.direction === 'incoming'
      ? 'Incoming'
      : call.direction === 'outgoing'
        ? 'Outgoing'
        : 'Missed';

  return (
    <div className="chat-enter flex flex-1 flex-col bg-[var(--bg-app)] overflow-hidden">
      {/* Header */}
      <header
        className={`${
          hasMiniCallBar ? 'pt-3' : 'safe-top'
        } px-3 pb-3 flex items-center justify-between bg-[var(--bg-app)] shrink-0`}
      >
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onBack}
            className="w-10 h-10 rounded-full flex items-center justify-center text-[var(--ink-primary)] hover:bg-[var(--bg-peach)] pressable"
            aria-label="Back to calls"
          >
            <ArrowLeft size={21} strokeWidth={2.2} />
          </button>
          <h1 className="text-[21px] font-extrabold tracking-[-0.02em] text-[var(--ink-primary)]">
            Call info
          </h1>
        </div>
        <TextifyLogo size={26} />
      </header>

      <main className="textify-scroll flex-1 px-4 pb-8 space-y-4">
        {/* Hero Contact Card */}
        <section className="flex flex-col items-center rounded-[26px] bg-[var(--bg-card)] px-5 py-6 text-center">
          <Avatar
            src={call.avatar}
            name={call.contactName}
            size={84}
            isGroup={call.isGroup}
            ring
          />
          <h2 className="mt-3.5 text-[22px] font-extrabold tracking-[-0.02em] text-[var(--ink-brand)]">
            {call.contactName}
          </h2>
          <p className="mt-0.5 text-[13.5px] font-medium text-[var(--ink-secondary)]">
            {call.contactHandle}
          </p>

          {/* Quick Action Pills */}
          <div className="mt-5 grid grid-cols-3 gap-2.5 w-full">
            <button
              type="button"
              onClick={() => onOpenChat(call.contactId)}
              className="flex flex-col items-center gap-1.5 rounded-2xl bg-[var(--bg-surface)] py-3 text-[var(--ink-brand)] shadow-[var(--shadow-soft)] hover:bg-[var(--bg-peach)] pressable"
            >
              <MessageSquareText size={19} strokeWidth={2} />
              <span className="text-[12.5px] font-semibold">Message</span>
            </button>

            <button
              type="button"
              onClick={() => onStartCall('voice')}
              className="flex flex-col items-center gap-1.5 rounded-2xl bg-[var(--bg-peach)] py-3 text-[var(--ink-brand)] hover:bg-[var(--bg-peach-strong)] pressable"
            >
              <Phone size={19} strokeWidth={2} />
              <span className="text-[12.5px] font-semibold">Audio</span>
            </button>

            <button
              type="button"
              onClick={() => onStartCall('video')}
              className="flex flex-col items-center gap-1.5 rounded-2xl bg-[var(--bg-surface)] py-3 text-[var(--ink-brand)] shadow-[var(--shadow-soft)] hover:bg-[var(--bg-peach)] pressable"
            >
              <Video size={19} strokeWidth={2} />
              <span className="text-[12.5px] font-semibold">Video</span>
            </button>
          </div>
        </section>

        {/* Call Details Metadata */}
        <section className="rounded-[24px] bg-[var(--bg-surface)] ring-1 ring-[var(--border-subtle)] divide-y divide-[var(--border-subtle)] overflow-hidden">
          <div className="flex items-center gap-3.5 px-4 py-3.5">
            <span
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                isMissed
                  ? 'bg-[var(--bg-danger-soft)] text-[var(--danger)]'
                  : 'bg-[var(--bg-peach)] text-[var(--ink-brand)]'
              }`}
            >
              {call.direction === 'incoming' && <ArrowDownLeft size={19} />}
              {call.direction === 'outgoing' && <ArrowUpRight size={19} />}
              {isMissed && <PhoneMissed size={18} />}
            </span>
            <div className="flex-1 min-w-0">
              <div className="text-[14.5px] font-bold text-[var(--ink-primary)]">
                {directionText} {call.type === 'video' ? 'video call' : 'voice call'}
              </div>
              <div className="text-[12.5px] text-[var(--ink-secondary)] tabular-nums">
                {call.dateLabel} at {call.timeLabel}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3.5 px-4 py-3.5">
            <span className="w-10 h-10 rounded-xl bg-[var(--bg-peach)] text-[var(--ink-brand)] flex items-center justify-center shrink-0">
              <Clock size={18} />
            </span>
            <div className="flex-1 min-w-0">
              <div className="text-[14.5px] font-bold text-[var(--ink-primary)]">
                Duration
              </div>
              <div className="text-[12.5px] text-[var(--ink-secondary)] tabular-nums">
                {formatDurationHuman(call.durationSec)}
                {call.durationSec > 0 ? ` (${formatDuration(call.durationSec)})` : ''}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3.5 px-4 py-3.5">
            <span className="w-10 h-10 rounded-xl bg-[var(--bg-peach)] text-[var(--ink-brand)] flex items-center justify-center shrink-0">
              <Wifi size={18} />
            </span>
            <div className="flex-1 min-w-0">
              <div className="text-[14.5px] font-bold text-[var(--ink-primary)]">
                {call.networkLabel}
              </div>
              <div className="text-[12.5px] text-[var(--ink-secondary)]">
                Quality: {call.qualityLabel}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3.5 px-4 py-3.5">
            <span className="w-10 h-10 rounded-xl bg-[var(--bg-peach)] text-[var(--ink-brand)] flex items-center justify-center shrink-0">
              <Lock size={17} />
            </span>
            <div className="flex-1 min-w-0">
              <div className="text-[14.5px] font-bold text-[var(--ink-primary)]">
                End-to-end encrypted
              </div>
              <div className="text-[12.5px] text-[var(--ink-secondary)]">
                Direct WebRTC peer-to-peer over Firebase signaling
              </div>
            </div>
          </div>
        </section>

        {/* Past Calls with this Contact */}
        {contactHistory.length > 0 && (
          <section>
            <h3 className="px-1 mb-2 text-[13px] font-bold text-[var(--ink-secondary)]">
              Call history with {call.contactName}
            </h3>
            <ul className="rounded-[24px] bg-[var(--bg-surface)] ring-1 ring-[var(--border-subtle)] divide-y divide-[var(--border-subtle)] overflow-hidden">
              {contactHistory.map((item) => {
                const active = item.id === call.id;
                const missed = item.direction === 'missed';
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => onSelectCall(item.id)}
                      className={`w-full flex items-center justify-between gap-3 px-4 py-3 text-left transition-colors ${
                        active ? 'bg-[var(--bg-peach)]/55' : 'hover:bg-[var(--bg-card)]'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        {item.direction === 'incoming' && (
                          <ArrowDownLeft size={16} className="text-[var(--online)] shrink-0" />
                        )}
                        {item.direction === 'outgoing' && (
                          <ArrowUpRight size={16} className="text-[var(--accent)] shrink-0" />
                        )}
                        {missed && (
                          <PhoneMissed size={15} className="text-[var(--danger)] shrink-0" />
                        )}
                        <div className="min-w-0">
                          <div
                            className={`text-[14px] font-semibold truncate ${
                              missed ? 'text-[var(--danger)]' : 'text-[var(--ink-primary)]'
                            }`}
                          >
                            {item.dateLabel}, {item.timeLabel}
                          </div>
                          <div className="text-[12px] text-[var(--ink-muted)] capitalize">
                            {item.direction} · {item.type}
                          </div>
                        </div>
                      </div>
                      <span className="text-[12.5px] font-semibold text-[var(--ink-secondary)] tabular-nums shrink-0">
                        {item.durationSec > 0 ? formatDuration(item.durationSec) : 'Missed'}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {/* Safety / Log Actions */}
        <section className="space-y-2 pt-1">
          <button
            type="button"
            onClick={() => onDeleteCall(call.id)}
            className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[var(--bg-card)] py-3.5 text-[14.5px] font-bold text-[var(--ink-primary)] hover:bg-[var(--bg-peach)] pressable"
          >
            <Trash2 size={17} />
            <span>Delete this call record</span>
          </button>

          <button
            type="button"
            onClick={() => onToggleBlock(call.contactId)}
            className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[var(--bg-danger-soft)] py-3.5 text-[14.5px] font-bold text-[var(--danger)] hover:opacity-90 pressable"
          >
            <Ban size={17} />
            <span>{isBlocked ? `Unblock ${call.contactName}` : `Block ${call.contactName}`}</span>
          </button>
        </section>
      </main>
    </div>
  );
};