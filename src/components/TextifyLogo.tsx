import React from 'react';

interface TextifyLogoProps {
  size?: number;
  className?: string;
}

export const TextifyLogo: React.FC<TextifyLogoProps> = ({ size = 32, className = '' }) => {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 112 96"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <path
        d="M42 18C42 8.059 50.059 0 60 0H84C97.255 0 108 10.745 108 24V40C108 51.345 100.129 60.854 89.55 63.368C89.847 61.622 90 59.829 90 58V48C90 29.222 74.778 14 56 14H42.34C42.115 15.3 42 16.636 42 18Z"
        fill="#F59638"
      />
      <path
        d="M36 22H55C69.359 22 81 33.641 81 48V53C81 67.359 69.359 79 55 79H29.2L12.6 90.2C10.22 91.81 7 90.1 7 87.23V51C7 34.984 19.984 22 36 22Z"
        fill="var(--bg-surface, #FFFFFF)"
        stroke="var(--ink-brand, #501B00)"
        strokeWidth="10.5"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <circle cx="28" cy="50.5" r="5" fill="var(--ink-brand, #501B00)" />
      <circle cx="44" cy="50.5" r="5" fill="var(--ink-brand, #501B00)" />
      <circle cx="60" cy="50.5" r="5" fill="var(--ink-brand, #501B00)" />
    </svg>
  );
};

export const SplashWaves: React.FC = () => (
  <>
    <svg
      aria-hidden="true"
      className="pointer-events-none absolute -top-1 -left-1 w-[56%] max-w-[260px] h-auto"
      viewBox="0 0 260 220"
      fill="none"
    >
      <path
        d="M0 0H210C188 44 134 52 100 84C64 118 46 168 0 206V0Z"
        fill="var(--bg-wave-soft)"
      />
      <path
        d="M0 0H128C110 34 74 44 48 76C26 102 18 130 0 156V0Z"
        fill="var(--bg-wave-warm)"
        fillOpacity="0.65"
      />
    </svg>
    <svg
      aria-hidden="true"
      className="pointer-events-none absolute -bottom-1 -right-1 w-[68%] max-w-[300px] h-auto"
      viewBox="0 0 300 260"
      fill="none"
    >
      <path
        d="M300 260H42C72 214 118 202 154 162C196 116 210 56 300 18V260Z"
        fill="var(--bg-wave-soft)"
      />
      <path
        d="M300 260H126C150 222 186 210 218 176C246 146 262 110 300 88V260Z"
        fill="var(--bg-wave-warm)"
        fillOpacity="0.72"
      />
    </svg>
  </>
);

export const CallWaves: React.FC = () => (
  <>
    <svg
      aria-hidden="true"
      className="pointer-events-none absolute -top-4 -left-4 w-[42%] max-w-[190px] h-auto opacity-70"
      viewBox="0 0 180 180"
      fill="none"
    >
      <path
        d="M0 0H150C120 42 78 58 48 100C28 128 16 154 0 170V0Z"
        fill="var(--bg-wave-soft)"
      />
    </svg>
    <svg
      aria-hidden="true"
      className="pointer-events-none absolute bottom-0 left-0 w-full h-[132px]"
      viewBox="0 0 420 140"
      preserveAspectRatio="none"
      fill="none"
    >
      <path
        d="M0 64C48 48 84 82 146 86C228 92 276 46 346 44C380 43 402 48 420 56V140H0V64Z"
        fill="var(--bg-wave-soft)"
      />
      <path
        d="M0 92C58 76 112 106 184 108C268 110 318 68 420 76V140H0V92Z"
        fill="var(--bg-wave-warm)"
        fillOpacity="0.58"
      />
      <path
        d="M0 116C74 108 134 128 214 126C296 124 352 96 420 104V140H0V116Z"
        fill="var(--bg-wave-warm)"
        fillOpacity="0.72"
      />
    </svg>
  </>
);

export const ChatWallpaperWaves: React.FC = () => (
  <svg
    aria-hidden="true"
    className="pointer-events-none absolute inset-0 w-full h-full opacity-55"
    viewBox="0 0 420 820"
    preserveAspectRatio="xMidYMid slice"
    fill="none"
  >
    <path
      d="M-30 140C70 90 150 220 280 180C360 156 410 80 460 100V280C380 260 310 320 210 300C90 276 20 330 -30 290V140Z"
      fill="var(--bg-wave-soft)"
    />
    <path
      d="M-40 470C60 410 150 530 260 490C345 458 400 390 460 420V600C370 570 290 660 180 620C70 580 10 640 -40 600V470Z"
      fill="var(--bg-wave-soft)"
    />
    <path
      d="M190 -20C240 60 330 80 440 40V-20H190Z"
      fill="var(--bg-wave-soft)"
      fillOpacity="0.7"
    />
  </svg>
);
