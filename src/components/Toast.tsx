import React, { useEffect } from 'react';
import { CheckCircle2 } from 'lucide-react';

interface ToastProps {
  message: string | null;
  onDismiss: () => void;
}

export const Toast: React.FC<ToastProps> = ({ message, onDismiss }) => {
  useEffect(() => {
    if (!message) return;
    const timer = window.setTimeout(onDismiss, 2300);
    return () => window.clearTimeout(timer);
  }, [message, onDismiss]);

  if (!message) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="screen-enter pointer-events-none fixed sm:absolute bottom-24 left-1/2 -translate-x-1/2 z-50 flex items-center gap-2 whitespace-nowrap rounded-full bg-[var(--ink-brand)] px-4 py-2.5 text-[13px] font-semibold text-[var(--bg-app)] shadow-lg"
    >
      <CheckCircle2 size={15} className="text-[var(--accent)] shrink-0" aria-hidden="true" />
      <span>{message}</span>
    </div>
  );
};
