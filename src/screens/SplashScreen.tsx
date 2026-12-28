import React, { useEffect, useRef } from 'react';
import { SplashWaves, TextifyLogo } from '../components/TextifyLogo';

interface SplashScreenProps {
  onComplete: () => void;
}

export const SplashScreen: React.FC<SplashScreenProps> = ({ onComplete }) => {
  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const timer = window.setTimeout(
      () => onCompleteRef.current(),
      reduced ? 650 : 1750
    );
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <div
      onClick={() => onCompleteRef.current()}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') onCompleteRef.current();
      }}
      aria-label="Textify splash screen. Tap to continue."
      className="relative flex flex-1 flex-col items-center justify-center bg-[var(--bg-app)] px-8 select-none overflow-hidden"
    >
      <SplashWaves />
      <div className="screen-enter relative z-10 flex flex-col items-center text-center">
        <div className="mb-4">
          <TextifyLogo size={108} />
        </div>
        <h1 className="text-[44px] leading-none font-extrabold tracking-[-0.03em] text-[var(--ink-brand)]">
          Textify
        </h1>
        <p className="mt-3 text-[16px] font-medium tracking-[-0.01em] text-[var(--ink-secondary)]">
          Simple. Private. Fast.
        </p>
        <div
          className="mt-10 h-[7px] w-[158px] overflow-hidden rounded-full bg-[var(--bg-peach)]"
          role="progressbar"
          aria-label="Loading Textify"
        >
          <div className="splash-progress-fill h-full w-full rounded-full bg-[var(--accent)]" />
        </div>
      </div>
      <span className="absolute bottom-8 z-10 text-[12px] font-medium text-[var(--ink-muted)]">
        Tap anywhere to skip
      </span>
    </div>
  );
};
