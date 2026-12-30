import React, { useEffect, useRef, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';

interface ToastProps {
  message: string | null;
  onDismiss: () => void;
}

export const Toast: React.FC<ToastProps> = ({ message, onDismiss }) => {
  const [dragOffset, setDragOffset] = useState(0);
  const startRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    setDragOffset(0);
    startRef.current = null;
    if (!message) return;
    const timer = window.setTimeout(onDismiss, 1800);
    return () => window.clearTimeout(timer);
  }, [message, onDismiss]);

  if (!message) return null;

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    startRef.current = { x: e.clientX, y: e.clientY };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!startRef.current) return;
    const dx = e.clientX - startRef.current.x;
    const dy = e.clientY - startRef.current.y;
    setDragOffset(dx);
    if (Math.abs(dx) > 56 || dy > 28) {
      startRef.current = null;
      setDragOffset(0);
      onDismiss();
    }
  };

  const handlePointerEnd = () => {
    startRef.current = null;
    setDragOffset(0);
  };

  return (
    <div
      role="status"
      aria-live="polite"
      onClick={onDismiss}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
      style={
        dragOffset !== 0
          ? {
              marginLeft: `${dragOffset}px`,
              opacity: Math.max(0.25, 1 - Math.abs(dragOffset) / 110),
            }
          : undefined
      }
      className="toast-enter pointer-events-auto cursor-pointer touch-none select-none fixed sm:absolute bottom-24 left-1/2 z-50 flex items-center gap-2 whitespace-nowrap rounded-full bg-[var(--ink-brand)] px-4 py-2.5 text-[13px] font-semibold text-[var(--bg-app)] shadow-lg"
    >
      <CheckCircle2 size={15} className="text-[var(--accent)] shrink-0" aria-hidden="true" />
      <span>{message}</span>
    </div>
  );
};
