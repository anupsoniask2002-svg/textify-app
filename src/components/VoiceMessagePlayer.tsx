import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Mic, Pause, Play } from 'lucide-react';
import { formatDuration } from '../services/storage';

interface VoiceMessagePlayerProps {
  msgId: string;
  src: string;
  durationLabel?: string;
  isMe: boolean;
}

const BAR_COUNT = 26;
const SPEEDS = [1, 1.5, 2] as const;

function buildWaveform(seed: string): number[] {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    h ^= seed.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const bars: number[] = [];
  for (let i = 0; i < BAR_COUNT; i++) {
    h = Math.imul(h ^ (i * 2654435761), 1597334677);
    const r = ((h >>> 0) % 100) / 100;
    const envelope = Math.sin((i / (BAR_COUNT - 1)) * Math.PI);
    bars.push(Math.round((0.24 + (r * 0.56 + envelope * 0.2)) * 100));
  }
  return bars;
}

export const VoiceMessagePlayer: React.FC<VoiceMessagePlayerProps> = ({
  msgId,
  src,
  durationLabel,
  isMe,
}) => {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const [currentSec, setCurrentSec] = useState(0);
  const [totalSec, setTotalSec] = useState(0);
  const [speedIdx, setSpeedIdx] = useState(0);

  const bars = useMemo(() => buildWaveform(msgId), [msgId]);

  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    el.playbackRate = SPEEDS[speedIdx];
  }, [speedIdx]);

  const togglePlay = (e: React.MouseEvent) => {
    e.stopPropagation();
    const el = audioRef.current;
    if (!el) return;
    if (playing) {
      el.pause();
    } else {
      void el.play().catch(() => {});
    }
  };

  const handleSeek = (e: React.MouseEvent<HTMLDivElement>) => {
    e.stopPropagation();
    const el = audioRef.current;
    if (!el || !totalSec || !Number.isFinite(totalSec)) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    el.currentTime = ratio * totalSec;
    setProgress(ratio);
    setCurrentSec(ratio * totalSec);
  };

  const activeBars = Math.round(progress * BAR_COUNT);
  const displayTime = playing || currentSec > 0
    ? formatDuration(Math.floor(currentSec))
    : totalSec > 0
      ? formatDuration(Math.round(totalSec))
      : durationLabel || '0:00';

  return (
    <div
      onClick={(e) => e.stopPropagation()}
      className="flex items-center gap-2.5 min-w-[228px] max-w-[270px] py-0.5 select-none"
    >
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setTotalSec(d);
        }}
        onTimeUpdate={(e) => {
          const cur = e.currentTarget.currentTime;
          const dur = e.currentTarget.duration;
          setCurrentSec(cur);
          if (Number.isFinite(dur) && dur > 0) {
            setTotalSec(dur);
            setProgress(Math.min(1, cur / dur));
          }
        }}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => {
          setPlaying(false);
          setProgress(0);
          setCurrentSec(0);
        }}
      />

      {/* Play / Pause Button */}
      <button
        type="button"
        onClick={togglePlay}
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--accent)] text-white shadow-sm hover:bg-[var(--accent-hover)] pressable"
        aria-label={playing ? 'Pause voice message' : 'Play voice message'}
      >
        {playing ? (
          <Pause size={17} fill="currentColor" strokeWidth={0} />
        ) : (
          <Play size={17} fill="currentColor" strokeWidth={0} className="translate-x-[1px]" />
        )}
      </button>

      {/* Waveform + Meta */}
      <div className="min-w-0 flex-1 space-y-1">
        <div
          role="slider"
          aria-label="Voice message progress"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(progress * 100)}
          tabIndex={0}
          onClick={handleSeek}
          className="flex h-7 items-center gap-[2.5px] cursor-pointer"
        >
          {bars.map((pct, i) => {
            const filled = i < activeBars;
            return (
              <span
                key={i}
                style={{ height: `${Math.max(22, pct)}%` }}
                className={`w-[3px] flex-1 rounded-full transition-colors ${
                  filled
                    ? 'bg-[var(--accent)]'
                    : isMe
                      ? 'bg-[var(--ink-brand)]/25'
                      : 'bg-[var(--ink-muted)]/35'
                }`}
              />
            );
          })}
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--ink-secondary)] tabular-nums">
            <Mic size={11} className="text-[var(--accent)]" />
            <span>{displayTime}</span>
          </span>

          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setSpeedIdx((i) => (i + 1) % SPEEDS.length);
            }}
            className={`rounded-full px-1.5 py-[1px] text-[10px] font-extrabold tabular-nums transition-colors ${
              isMe
                ? 'bg-[var(--ink-brand)]/12 text-[var(--ink-brand)]'
                : 'bg-[var(--bg-peach)] text-[var(--ink-brand)]'
            }`}
            aria-label="Change playback speed"
          >
            {SPEEDS[speedIdx]}x
          </button>
        </div>
      </div>
    </div>
  );
};
