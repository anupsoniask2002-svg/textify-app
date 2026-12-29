/**
 * Lightweight zero-dependency helpers for:
 * - Resizing/compressing profile pictures into small JPEG DataURLs (free Spark Firestore)
 * - Converting DataURLs to Blob URLs for reliable Android WebView downloads
 * - Subtle message/call audio chimes & vibration feedback
 */

export async function compressAvatarFile(file: File, size = 256, quality = 0.8): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please select an image file (JPG, PNG, or WebP).');
  }
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Could not read the selected image.'));
    reader.readAsDataURL(file);
  });

  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Could not decode the selected image.'));
    el.src = dataUrl;
  });

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Image processing is unavailable on this device.');
  }

  // Center-crop square
  const side = Math.min(img.width, img.height);
  const sx = (img.width - side) / 2;
  const sy = (img.height - side) / 2;
  ctx.fillStyle = '#FFFBF6';
  ctx.fillRect(0, 0, size, size);
  ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);

  let output = canvas.toDataURL('image/jpeg', quality);
  // Keep Firestore user doc comfortably small (<= ~60 KB)
  if (output.length > 85_000) {
    output = canvas.toDataURL('image/jpeg', 0.62);
  }
  return output;
}

export function dataUrlToBlob(dataUrl: string): Blob {
  const [header, base64] = dataUrl.split(',');
  const mimeMatch = header.match(/data:([^;]+);/);
  const mime = mimeMatch ? mimeMatch[1] : 'application/octet-stream';
  const binary = atob(base64 || '');
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
      sharedAudioCtx = new AudioCtx();
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

/** Call once on the first user gesture so Android WebView unlocks Web Audio chimes. */
export function unlockAudio(): void {
  const ctx = getAudioContext();
  if (ctx && ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }
}

export function playMessageChime(enabled: boolean): void {
  if (!enabled) return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(587.33, now);
    osc.frequency.exponentialRampToValueAtTime(880, now + 0.08);
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.19);
  } catch {
    // Ignore autoplay restrictions
  }
}

export function triggerHaptic(enabled: boolean, pattern: number | number[] = 25): void {
  if (!enabled) return;
  try {
    navigator.vibrate?.(pattern);
  } catch {
    // Ignore unsupported devices
  }
}

const PIN_KEY_FREQS: Record<string, number> = {
  '1': 523.25,
  '2': 587.33,
  '3': 659.25,
  '4': 698.46,
  '5': 783.99,
  '6': 880.0,
  '7': 932.33,
  '8': 1046.5,
  '9': 1108.73,
  '0': 493.88,
};

function resumeAudioIfNeeded(): AudioContext | null {
  try {
    const ctx = getAudioContext();
    if (!ctx) return null;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    return ctx;
  } catch {
    return null;
  }
}

/** Crisp tactile click-tone when dialing a PIN digit (sub-millisecond latency). */
export function playPinKeySound(enabled: boolean, digit: string): void {
  if (!enabled) return;
  try {
    const ctx = resumeAudioIfNeeded();
    if (!ctx) return;
    const now = ctx.currentTime;
    const baseFreq = PIN_KEY_FREQS[digit] || 659.25;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.06, now + 0.032);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.11, now + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.07);
  } catch {
    // Ignore audio errors
  }
}

/** Soft low tap when pressing backspace on the PIN keypad. */
export function playPinBackspaceSound(enabled: boolean): void {
  if (!enabled) return;
  try {
    const ctx = resumeAudioIfNeeded();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(280, now);
    osc.frequency.exponentialRampToValueAtTime(175, now + 0.045);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.085, now + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.06);
  } catch {
    // Ignore audio errors
  }
}

/** Warm ascending two-note chime when PIN is accepted or saved. */
export function playPinSuccessSound(enabled: boolean): void {
  if (!enabled) return;
  try {
    const ctx = resumeAudioIfNeeded();
    if (!ctx) return;
    const now = ctx.currentTime;
    const notes: Array<[number, number, number]> = [
      [783.99, 0.0, 0.11],
      [1046.5, 0.065, 0.18],
    ];
    for (const [freq, offset, dur] of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + offset);
      gain.gain.setValueAtTime(0.001, now + offset);
      gain.gain.linearRampToValueAtTime(0.12, now + offset + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + dur + 0.01);
    }
  } catch {
    // Ignore audio errors
  }
}

/** Soft low double tone when PIN is wrong or confirmation doesn't match. */
export function playPinErrorSound(enabled: boolean): void {
  if (!enabled) return;
  try {
    const ctx = resumeAudioIfNeeded();
    if (!ctx) return;
    const now = ctx.currentTime;
    const tones: Array<[number, number]> = [
      [220, 0.0],
      [165, 0.09],
    ];
    for (const [freq, offset] of tones) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + offset);
      gain.gain.setValueAtTime(0.001, now + offset);
      gain.gain.linearRampToValueAtTime(0.12, now + offset + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.085);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + 0.095);
    }
  } catch {
    // Ignore audio errors
  }
}

export function detectEmailTypo(email: string): string | null {
  const lower = email.trim().toLowerCase();
  const typoMap: Array<[string, string]> = [
    ['@gmail.cm', '@gmail.com'],
    ['@gmail.co', '@gmail.com'],
    ['@gamil.com', '@gmail.com'],
    ['@gmial.com', '@gmail.com'],
    ['@gmal.com', '@gmail.com'],
    ['@gmai.com', '@gmail.com'],
    ['@yahoo.cm', '@yahoo.com'],
    ['@outlook.cm', '@outlook.com'],
    ['@hotmail.cm', '@hotmail.com'],
  ];
  for (const [bad, good] of typoMap) {
    if (lower.endsWith(bad)) {
      return lower.slice(0, -bad.length) + good;
    }
  }
  return null;
}
