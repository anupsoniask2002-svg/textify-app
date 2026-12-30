import React, { useEffect, useState } from 'react';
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
  const [zoomed, setZoomed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savedOk, setSavedOk] = useState(false);
  const [textContent, setTextContent] = useState<string | null>(null);
  const [textError, setTextError] = useState<string | null>(null);
  const [textLoading, setTextLoading] = useState(false);
  const [wrapLines, setWrapLines] = useState(true);

  const att = target?.attachment;

  useEffect(() => {
    setZoomed(false);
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

  const lineCount = textContent !== null ? textContent.split(/\r?\n/).length : 0;

  return (
    <div
      className="fixed inset-0 z-[100] flex flex-col bg-[#120D0A]/95 text-white animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-label={`Viewing ${att.fileName}`}
    >
      {/* Top Bar */}
      <div className="safe-top flex items-center gap-2 border-b border-white/10 bg-black/45 px-3 pb-3 shrink-0">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close viewer"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20 pressable"
        >
          <X size={20} strokeWidth={2.4} />
        </button>

        <div className="min-w-0 flex-1">
          <div className="truncate text-[14.5px] font-bold">{att.fileName}</div>
          <div className="text-[11.5px] text-white/65 tabular-nums">
            {att.fileSize}
            {att.kind === 'txt' && textContent !== null ? ` · ${lineCount} lines` : ''}
          </div>
        </div>

        {att.kind === 'image' && (
          <button
            type="button"
            onClick={() => setZoomed((z) => !z)}
            aria-label={zoomed ? 'Zoom out' : 'Zoom in'}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20 pressable"
          >
            {zoomed ? <ZoomOut size={18} /> : <ZoomIn size={18} />}
          </button>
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
          className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full bg-[var(--accent)] px-3.5 text-[12.5px] font-bold text-white disabled:opacity-50 pressable"
        >
          {saving ? (
            <Loader2 size={15} className="animate-spin" />
          ) : savedOk ? (
            <Check size={15} strokeWidth={2.8} />
          ) : (
            <ArrowDown size={15} strokeWidth={2.5} />
          )}
          <span>{savedOk ? 'Saved' : 'Save'}</span>
        </button>
      </div>

      {/* Content Area */}
      {att.kind === 'image' && att.url && (
        <div
          className="flex flex-1 items-center justify-center overflow-auto p-3 safe-bottom"
          onClick={onClose}
        >
          <img
            src={att.url}
            alt={att.fileName}
            onClick={(e) => {
              e.stopPropagation();
              setZoomed((z) => !z);
            }}
            className={`rounded-lg object-contain transition-transform duration-200 select-none ${
              zoomed ? 'max-w-none w-[190%] cursor-zoom-out' : 'max-h-full max-w-full cursor-zoom-in'
            }`}
          />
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
