import React from 'react';
import { Users } from 'lucide-react';

interface AvatarProps {
  src?: string;
  name: string;
  size?: number;
  isGroup?: boolean;
  online?: boolean;
  ring?: boolean;
  className?: string;
}

export const Avatar: React.FC<AvatarProps> = ({
  src,
  name,
  size = 50,
  isGroup = false,
  online = false,
  ring = false,
  className = '',
}) => {
  const initials = name
    .split(' ')
    .map((n) => n[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <div
      className={`relative shrink-0 rounded-full select-none ${
        ring ? 'p-[3px] bg-[var(--bg-peach)] shadow-sm' : ''
      } ${className}`}
      style={{ width: size, height: size }}
    >
      <div className="w-full h-full rounded-full overflow-hidden flex items-center justify-center bg-[var(--bg-peach)] text-[var(--ink-brand)]">
        {src ? (
          <img
            src={src}
            alt={name}
            className="w-full h-full object-cover"
          />
        ) : isGroup ? (
          <Users
            size={Math.max(18, Math.round(size * 0.44))}
            strokeWidth={2}
            className="text-[var(--ink-brand)]"
            aria-hidden="true"
          />
        ) : (
          <span
            className="font-bold tracking-tight"
            style={{ fontSize: Math.max(13, Math.round(size * 0.34)) }}
          >
            {initials}
          </span>
        )}
      </div>

      {online && (
        <span
          aria-label="Online"
          className="absolute bottom-0 right-0 rounded-full bg-[var(--online)] ring-2 ring-[var(--bg-app)]"
          style={{
            width: Math.max(10, Math.round(size * 0.22)),
            height: Math.max(10, Math.round(size * 0.22)),
          }}
        />
      )}
    </div>
  );
};
