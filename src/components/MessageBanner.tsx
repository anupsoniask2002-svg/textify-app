import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import { Avatar } from './Avatar';

export interface MessageBannerData {
  id: number;
  chatId: string;
  senderName: string;
  preview: string;
  avatar?: string;
}

interface MessageBannerProps {
  banner: MessageBannerData | null;
  onOpen: (chatId: string) => void;
  onDismiss: () => void;
}

export const MessageBanner: React.FC<MessageBannerProps> = ({
  banner,
  onOpen,
  onDismiss,
}) => {
  useEffect(() => {
    if (!banner) return;
    const t = window.setTimeout(onDismiss, 4200);
    return () => window.clearTimeout(t);
  }, [banner, onDismiss]);

  if (!banner) return null;

  return (
    <div className="banner-drop absolute left-3 right-3 top-3 z-[60] safe-top pointer-events-none">
      <div
        role="status"
        aria-live="polite"
        onClick={() => {
          onOpen(banner.chatId);
          onDismiss();
        }}
        className="pointer-events-auto flex items-center gap-3 rounded-2xl bg-[var(--bg-surface)]/98 p-3 shadow-[0_14px_34px_rgba(80,27,0,0.22)] ring-1 ring-[var(--border-subtle)] backdrop-blur-md cursor-pointer pressable"
      >
        <Avatar src={banner.avatar} name={banner.senderName} size={42} className="shrink-0" />
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[14px] font-extrabold text-[var(--ink-brand)] truncate">
              {banner.senderName}
            </span>
            <span className="text-[11px] font-bold text-[var(--accent)] shrink-0">now</span>
          </div>
          <p className="text-[13px] text-[var(--ink-secondary)] truncate mt-0.5">
            {banner.preview}
          </p>
        </div>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onDismiss();
          }}
          className="w-7 h-7 rounded-full flex items-center justify-center text-[var(--ink-muted)] hover:bg-[var(--bg-peach)] shrink-0"
          aria-label="Dismiss notification"
        >
          <X size={15} />
        </button>
      </div>
    </div>
  );
};
