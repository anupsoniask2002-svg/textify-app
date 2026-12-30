import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  Check,
  Copy,
  FileCode2,
  Loader2,
  WrapText,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { MessageAttachment } from '../types';

export interface MediaViewerTarget {
  attachment: MessageAttachment;
}

interface MediaViewerModalProps {
  target: MediaViewerTarget | null;
  onClose: () => void;
  onSave: (attachment: MessageAttachment) => Promise<void>;
  onToast: (msg: string) => void;
}

const MIN_SCALE = 1;
const MAX_SCALE = 4.5;

async function decodeAttachmentText(url: string): Promise<string> {
  if (url.startsWith('data:')) {
    const comma = url.indexOf(',');
    if (comma === -1) return '';
    const header = url.slice(0, comma);
    const body = url.slice(comma + 1);
    if (header.includes(';base64')) {
      const bin = atob(body);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
      return new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    }
    return decodeURIComponent(body);
  }
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not load file (${res.status})`);
  return res.text();
}

export const MediaViewerModal: React.FC<MediaViewerModalProps> = ({
  target,
  onClose,
  onSave,
  onToast,
}) => {
  const [scale, setScale] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [dismissDy, setDismissDy] = useState(0);
  const [isInteracting, setIsInteracting] = useState(false);

  const [saving, setSaving] = useState(false);
  const [savedOk, setSavedOk] = useState(false);
  const [textContent, setTextContent] = useState<string | null>(null);
  const [textError, setTextError] = useState<string | null>(null);
  const [textLoading, setTextLoading] = useState(false);
  const [wrapLines, setWrapLines] = useState(true);

  const stageRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const scaleRef = useRef(1);
  const panRef = useRef({ x: 0, y: 0 });
  const dismissDyRef = useRef(0);
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const dragStartRef = useRef<{
    x: number;
    y: number;
    panX: number;
    panY: number;
    moved: boolean;
  } | null>(null);
  const pinchStartRef = useRef<{
    dist: number;
    scale: number;
    midX: number;
    midY: number;
    panX: number;
    panY: number;
  } | null>(null);
  const lastTapRef = useRef<{ time: number; x: number; y: number } | null>(null);

  scaleRef.current = scale;
  panRef.current = pan;
  dismissDyRef.current = dismissDy;

  const att = target?.attachment;

  const clampPan = useCallback((x: number, y: number, s: number) => {
    const stage = stageRef.current;
    const img = imgRef.current;
    if (!stage || !img || s <= 1.01) return { x: 0, y: 0 };
    const vw = stage.clientWidth;
    const vh = stage.clientHeight;
    const natW = img.naturalWidth || vw;
    const natH = img.naturalHeight || vh;
    const fitRatio = Math.min(vw / natW, vh / natH);
    const rw = natW * fitRatio;
    const rh = natH * fitRatio;
    const maxX = Math.max(0, (rw * s - vw) / 2);
    const maxY = Math.max(0, (rh * s - vh) / 2);
    return {
      x: Math.max(-maxX, Math.min(maxX, x)),
      y: Math.max(-maxY, Math.min(maxY, y)),
    };
  }, []);

  const applyView = useCallback(
    (nextScale: number, nextX: number, nextY: number) => {
      const clampedScale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, nextScale));
      const clampedPan = clampPan(nextX, nextY, clampedScale);
      setScale(clampedScale);
      setPan(clampedPan);
    },
    [clampPan]
  );

  useEffect(() => {
    setScale(1);
    setPan({ x: 0, y: 0 });
    setDismissDy(0);
    setIsInteracting(false);
    pointersRef.current.clear();
    dragStartRef.current = null;
    pinchStartRef.current = null;
    setSaving(false);
    setSavedOk(false);
    setTextContent(null);
    setTextError(null);
    setTextLoading(false);

    if (!att || att.kind !== 'txt' || !att.url) return;
    let cancelled = false;
    setTextLoading(true);
    void decodeAttachmentText(att.url)
      .then((txt) => {
        if (!cancelled) setTextContent(txt);
      })
      .catch((err) => {
        if (!cancelled) {
          setTextError(err instanceof Error ? err.message : 'Unable to read text file.');
        }
      })
      .finally(() => {
        if (!cancelled) setTextLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [att?.url, att?.kind, att?.fileName]);

  if (!target || !att) return null;

  const handleSaveClick = async () => {
    if (saving) return;
    setSaving(true);
    try {
      await onSave(att);
      setSavedOk(true);
      window.setTimeout(() => setSavedOk(false), 2500);
    } finally {
      setSaving(false);
    }
  };

  const handleImagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture?.(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    setIsInteracting(true);

    if (pointersRef.current.size === 2) {
      const [a, b] = Array.from(pointersRef.current.values());
      const dist = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      pinchStartRef.current = {
        dist,
        scale: scaleRef.current,
        midX: (a.x + b.x) / 2,
        midY: (a.y + b.y) / 2,
        panX: panRef.current.x,
        panY: panRef.current.y,
      };
      dragStartRef.current = null;
      setDismissDy(0);
    } else if (pointersRef.current.size === 1) {
      dragStartRef.current = {
        x: e.clientX,
        y: e.clientY,
        panX: panRef.current.x,
        panY: panRef.current.y,
        moved: false,
      };
      pinchStartRef.current = null;
    }
  };

  const handleImagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointersRef.current.has(e.pointerId)) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 2 && pinchStartRef.current) {
      const [a, b] = Array.from(pointersRef.current.values());
      const dist = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const midX = (a.x + b.x) / 2;
      const midY = (a.y + b.y) / 2;
      const p0 = pinchStartRef.current;
      const ratio = dist / p0.dist;
      const nextScale = Math.max(MIN_SCALE, Math.min(MAX_SCALE, p0.scale * ratio));
      const stage = stageRef.current;
      const rect = stage?.getBoundingClientRect();
      const cx = rect ? rect.left + rect.width / 2 : window.innerWidth / 2;
      const cy = rect ? rect.top + rect.height / 2 : window.innerHeight / 2;
      const factor = nextScale / p0.scale;
      const nextX = midX - cx - (p0.midX - cx - p0.panX) * factor;
      const nextY = midY - cy - (p0.midY - cy - p0.panY) * factor;
      applyView(nextScale, nextX, nextY);
      return;
    }

    const d0 = dragStartRef.current;
    if (pointersRef.current.size === 1 && d0) {
      const dx = e.clientX - d0.x;
      const dy = e.clientY - d0.y;
      if (Math.hypot(dx, dy) > 8) d0.moved = true;
      if (scaleRef.current > 1.02) {
        setDismissDy(0);
        const clamped = clampPan(d0.panX + dx, d0.panY + dy, scaleRef.current);
        setPan(clamped);
      } else if (dy > 0 && Math.abs(dy) > Math.abs(dx)) {
        setDismissDy(Math.min(220, dy));
      }
    }
  };

  const handleImagePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const wasSingle = pointersRef.current.size === 1;
    const d0 = dragStartRef.current;
    pointersRef.current.delete(e.pointerId);

    if (pointersRef.current.size === 1) {
      // Transition cleanly from 2-finger pinch back to 1-finger pan without jumping!
      const [rem] = Array.from(pointersRef.current.values());
      pinchStartRef.current = null;
      dragStartRef.current = {
        x: rem.x,
        y: rem.y,
        panX: panRef.current.x,
        panY: panRef.current.y,
        moved: true,
      };
      return;
    }

    if (pointersRef.current.size === 0) {
      setIsInteracting(false);
      pinchStartRef.current = null;
      dragStartRef.current = null;

      if (wasSingle && dismissDyRef.current > 110) {
        onClose();
        return;
      }
      setDismissDy(0);

      // Snap cleanly back if slightly below 1.05x
      if (scaleRef.current < 1.05) {
        applyView(1, 0, 0);
      }

      // Double-tap zoom centered at tapped spot
      if (wasSingle && d0 && !d0.moved) {
        const now = Date.now();
        const last = lastTapRef.current;
        if (last && now - last.time < 280 && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 28) {
          lastTapRef.current = null;
          if (scaleRef.current > 1.15) {
            applyView(1, 0, 0);
          } else {
            const stage = stageRef.current;
            const rect = stage?.getBoundingClientRect();
            const cx = rect ? rect.left + rect.width / 2 : window.innerWidth / 2;
            const cy = rect ? rect.top + rect.height / 2 : window.innerHeight / 2;
            const targetScale = 2.5;
            applyView(targetScale, (cx - e.clientX) * (targetScale - 1), (cy - e.clientY) * (targetScale - 1));
          }
        } else {
          lastTapRef.current = { time: now, x: e.clientX, y: e.clientY };
        }
      }
    }
  };

  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (att.kind !== 'image') return;
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.35 : -0.35;
    applyView(scaleRef.current + delta, panRef.current.x, panRef.current.y);
  };

  const lineCount = textContent !== null ? textContent.split(/\r?\n/).length : 0;
  const backdropAlpha =
    att.kind === 'image' && dismissDy > 0 ? Math.max(0.35, 0.96 - dismissDy / 320) : 0.96;

  return (
    <div
      className="fixed inset-0 z-[100] flex flex-col text-white animate-fade-in"
      style={{ backgroundColor: `rgba(11, 8, 7, ${backdropAlpha})` }}
      role="dialog"
      aria-modal="true"
      aria-label={`Viewing ${att.fileName}`}
    >
      {/* Top Bar */}
      <div className="safe-top relative z-10 flex items-center gap-1.5 border-b border-white/10 bg-black/55 px-3 pb-3 shrink-0 backdrop-blur-sm">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close viewer"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20 pressable"
        >
          <X size={20} strokeWidth={2.4} />
        </button>

        <div className="min-w-0 flex-1 px-1">
          <div className="truncate text-[14px] font-bold">{att.fileName}</div>
          <div className="text-[11px] text-white/65 tabular-nums">
            {att.fileSize}
            {att.kind === 'txt' && textContent !== null ? ` · ${lineCount} lines` : ''}
            {att.kind === 'image' && scale > 1.01 ? ` · ${Math.round(scale * 100)}%` : ''}
          </div>
        </div>

        {att.kind === 'image' && (
          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              disabled={scale <= 1.01}
              onClick={() => applyView(scale - 0.75, pan.x, pan.y)}
              aria-label="Zoom out"
              className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20 disabled:opacity-35 pressable"
            >
              <ZoomOut size={17} />
            </button>
            <button
              type="button"
              onClick={() => applyView(scale > 1.1 ? 1 : 2.5, 0, 0)}
              aria-label={scale > 1.1 ? 'Reset zoom' : 'Zoom in'}
              className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20 pressable"
            >
              <ZoomIn size={17} />
            </button>
          </div>
        )}

        {att.kind === 'txt' && (
          <>
            <button
              type="button"
              onClick={() => setWrapLines((w) => !w)}
              aria-label="Toggle line wrapping"
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full pressable ${
                wrapLines ? 'bg-[var(--accent)] text-white' : 'bg-white/10 text-white'
              }`}
            >
              <WrapText size={17} />
            </button>
            <button
              type="button"
              disabled={!textContent}
              onClick={() => {
                if (!textContent) return;
                navigator.clipboard?.writeText(textContent).catch(() => {});
                onToast('Text copied');
              }}
              aria-label="Copy file text"
              className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20 disabled:opacity-40 pressable"
            >
              <Copy size={17} />
            </button>
          </>
        )}

        <button
          type="button"
          onClick={() => void handleSaveClick()}
          disabled={saving || !att.url}
          aria-label={`Save ${att.fileName} to device`}
          className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-[var(--accent)] px-3 text-[12px] font-bold text-white disabled:opacity-50 pressable"
        >
          {saving ? (
            <Loader2 size={14} className="animate-spin" />
          ) : savedOk ? (
            <Check size={14} strokeWidth={2.8} />
          ) : (
            <ArrowDown size={14} strokeWidth={2.5} />
          )}
          <span>{savedOk ? 'Saved' : 'Save'}</span>
        </button>
      </div>

      {/* Image Viewer: GPU pinch-to-zoom, clamped 1-finger pan, double-tap zoom & swipe down */}
      {att.kind === 'image' && att.url && (
        <div
          ref={stageRef}
          onPointerDown={handleImagePointerDown}
          onPointerMove={handleImagePointerMove}
          onPointerUp={handleImagePointerUp}
          onPointerCancel={handleImagePointerUp}
          onWheel={handleWheel}
          className="relative flex flex-1 items-center justify-center overflow-hidden select-none touch-none safe-bottom"
          style={{ cursor: scale > 1.02 ? (isInteracting ? 'grabbing' : 'grab') : 'zoom-in' }}
        >
          <img
            ref={imgRef}
            src={att.url}
            alt={att.fileName}
            draggable={false}
            className="max-h-full max-w-full object-contain pointer-events-none select-none will-change-transform"
            style={{
              transform: `translate3d(${pan.x}px, ${pan.y + dismissDy}px, 0) scale(${scale})`,
              transition: isInteracting ? 'none' : 'transform 200ms cubic-bezier(0.22, 1, 0.36, 1)',
            }}
          />
          {scale <= 1.01 && dismissDy === 0 && (
            <div className="pointer-events-none absolute bottom-5 left-1/2 -translate-x-1/2 rounded-full bg-black/50 px-3 py-1 text-[11px] font-semibold text-white/75 backdrop-blur-xs">
              Pinch or double-tap to zoom · Drag to pan
            </div>
          )}
        </div>
      )}

      {att.kind === 'video' && att.url && (
        <div className="flex flex-1 items-center justify-center bg-black p-2 safe-bottom">
          <video
            src={att.url}
            controls
            autoPlay
            playsInline
            className="max-h-full max-w-full rounded-xl outline-none"
          />
        </div>
      )}

      {att.kind === 'txt' && (
        <div className="flex-1 overflow-auto p-4 safe-bottom bg-[#FFFBF6] text-[#2A1409]">
          {textLoading ? (
            <div className="flex flex-col items-center justify-center py-20 gap-2 text-[#6B4E3D]">
              <Loader2 size={24} className="animate-spin text-[var(--accent)]" />
              <span className="text-[13.5px] font-semibold">Opening file…</span>
            </div>
          ) : textError ? (
            <div className="mx-auto max-w-md rounded-2xl bg-[#FDECEA] p-5 text-center text-[#B3261E]">
              <FileCode2 size={26} className="mx-auto mb-2" />
              <p className="text-[14px] font-bold">{textError}</p>
            </div>
          ) : (
            <pre
              className={`mx-auto max-w-3xl rounded-2xl bg-white p-4 font-mono text-[13px] leading-[1.6] text-[#2A1409] shadow-sm ring-1 ring-[#EFE2D3] ${
                wrapLines ? 'whitespace-pre-wrap break-words' : 'whitespace-pre overflow-x-auto'
              }`}
            >
              {textContent || '(Empty file)'}
            </pre>
          )}
        </div>
      )}
    </div>
  );
};
