export interface CustomEmojiItem {
  id: string;
  label: string;
  kind: 'emoji' | 'image';
  /** Raw emoji character when kind='emoji', or compressed DataURL when kind='image' */
  value: string;
}

export interface CustomEmojiPack {
  id: string;
  name: string;
  items: CustomEmojiItem[];
}

export const EMOJI_CATEGORIES: Array<{ id: string; label: string; icon: string; items: string[] }> = [
  {
    id: 'smile',
    label: 'Smileys',
    icon: '😊',
    items: [
      '😀', '😁', '😂', '🤣', '😊', '😇', '🙂', '😉', '😍', '🥰', '😘', '😋',
      '😎', '🤩', '🥳', '🤔', '🤨', '😐', '😑', '🙄', '😏', '😴', '😮', '😱',
      '😭', '😢', '😤', '😡', '🤯', '🥶', '🥵', '🤒', '🤗', '🤭', '🤫', '😬',
    ],
  },
  {
    id: 'hands',
    label: 'Gestures',
    icon: '👍',
    items: [
      '👍', '👎', '👌', '✌️', '🤞', '🤟', '🤘', '🤙', '👋', '🤚', '🖐️', '👏',
      '🙌', '🤝', '🙏', '💪', '🫶', '❤️‍🔥', '☝️', '👆', '👇', '👈', '👉', '✍️',
    ],
  },
  {
    id: 'hearts',
    label: 'Love',
    icon: '❤️',
    items: [
      '❤️', '🧡', '💛', '💚', '💙', '💜', '🤎', '🖤', '🤍', '💕', '💞', '💓',
      '💗', '💖', '💘', '💝', '💔', '✨', '🌟', '💫', '🌹', '💐', '🧸', '💍',
    ],
  },
  {
    id: 'fun',
    label: 'Fun',
    icon: '🔥',
    items: [
      '🔥', '🎉', '🎊', '🎈', '🎁', '🏆', '🥇', '⚡', '💯', '✅', '❌', '❓',
      '☕', '🍵', '🍕', '🍔', '🍦', '🍰', '🍿', '🎵', '🎶', '📸', '📱', '🚀',
      '🌞', '🌙', '🌈', '☔', '🐶', '🐱', '🐼', '🦁', '🦋', '🍀', '🎯', '🎮',
    ],
  },
];

const PACKS_KEY = 'textify_custom_emoji_packs_v1';
const RECENT_KEY = 'textify_recent_emojis_v1';

export function loadCustomEmojiPacks(): CustomEmojiPack[] {
  try {
    const raw = localStorage.getItem(PACKS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as CustomEmojiPack[]) : [];
  } catch {
    return [];
  }
}

export function saveCustomEmojiPacks(packs: CustomEmojiPack[]): void {
  try {
    localStorage.setItem(PACKS_KEY, JSON.stringify(packs));
  } catch {
    // Ignore quota errors
  }
}

export function loadRecentEmojis(): string[] {
  try {
    const raw = localStorage.getItem(RECENT_KEY);
    if (!raw) return ['😊', '😂', '❤️', '👍', '🙏', '🔥', '🎉', '✅'];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length ? (parsed as string[]) : ['😊', '👍', '🙏', '🔥'];
  } catch {
    return ['😊', '👍', '🙏', '🔥'];
  }
}

export function pushRecentEmoji(emoji: string): string[] {
  const prev = loadRecentEmojis().filter((e) => e !== emoji);
  const next = [emoji, ...prev].slice(0, 18);
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // Ignore
  }
  return next;
}
