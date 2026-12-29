import React, { useRef, useState } from 'react';
import { FolderPlus, ImagePlus, Plus, Smile, Sticker, Trash2 } from 'lucide-react';
import { TEXTIFY_STICKERS } from '../data/stickers';
import {
  EMOJI_CATEGORIES,
  loadCustomEmojiPacks,
  loadRecentEmojis,
  pushRecentEmoji,
  saveCustomEmojiPacks,
  type CustomEmojiPack,
} from '../data/emojiPacks';
import { compressAvatarFile, dataUrlToBlob } from '../services/imageUtils';

interface EmojiStickerPickerProps {
  onInsertEmoji: (emoji: string) => void;
  onSendSticker: (stickerId: string, label: string) => void;
  onSendCustomImage: (file: File) => void;
  onToast: (msg: string) => void;
}

export const EmojiStickerPicker: React.FC<EmojiStickerPickerProps> = ({
  onInsertEmoji,
  onSendSticker,
  onSendCustomImage,
  onToast,
}) => {
  const [tab, setTab] = useState<'emoji' | 'stickers' | 'packs'>('emoji');
  const [catId, setCatId] = useState<string>('recent');
  const [recent, setRecent] = useState<string[]>(() => loadRecentEmojis());
  const [packs, setPacks] = useState<CustomEmojiPack[]>(() => loadCustomEmojiPacks());
  const [activePackId, setActivePackId] = useState<string>('');
  const [newPackName, setNewPackName] = useState('');
  const [creatingPack, setCreatingPack] = useState(false);
  const [newEmojiText, setNewEmojiText] = useState('');
  const imgInputRef = useRef<HTMLInputElement>(null);

  const activePack = packs.find((p) => p.id === activePackId) || packs[0];

  const handlePickEmoji = (em: string) => {
    setRecent(pushRecentEmoji(em));
    onInsertEmoji(em);
  };

  const updatePacks = (next: CustomEmojiPack[]) => {
    setPacks(next);
    saveCustomEmojiPacks(next);
  };

  const handleCreatePack = (e: React.FormEvent) => {
    e.preventDefault();
    const name = newPackName.trim();
    if (!name) return;
    const pack: CustomEmojiPack = {
      id: `pack_${Date.now()}`,
      name,
      items: [],
    };
    const next = [...packs, pack];
    updatePacks(next);
    setActivePackId(pack.id);
    setNewPackName('');
    setCreatingPack(false);
    onToast(`Created "${name}" pack`);
  };

  const handleAddTextEmoji = () => {
    if (!activePack) return;
    const raw = newEmojiText.trim();
    if (!raw) return;
    const items = Array.from(raw)
      .filter((ch) => ch.trim())
      .slice(0, 6);
    const merged = [
      ...activePack.items,
      ...items.map((val, idx) => ({
        id: `em_${Date.now()}_${idx}`,
        label: val,
        kind: 'emoji' as const,
        value: val,
      })),
    ];
    updatePacks(packs.map((p) => (p.id === activePack.id ? { ...p, items: merged } : p)));
    setNewEmojiText('');
  };

  const handleAddImageEmoji = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !activePack) return;
    try {
      const compressed = await compressAvatarFile(file, 160, 0.78);
      const item = {
        id: `img_${Date.now()}`,
        label: file.name.replace(/\.[^.]+$/, '').slice(0, 16) || 'Sticker',
        kind: 'image' as const,
        value: compressed,
      };
      updatePacks(
        packs.map((p) => (p.id === activePack.id ? { ...p, items: [...p.items, item] } : p))
      );
      onToast('Added to pack!');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not add image');
    }
  };

  const handleDeletePack = (packId: string) => {
    const next = packs.filter((p) => p.id !== packId);
    updatePacks(next);
    if (activePackId === packId) setActivePackId(next[0]?.id || '');
    onToast('Pack removed');
  };

  const handleDeleteItem = (packId: string, itemId: string) => {
    updatePacks(
      packs.map((p) =>
        p.id === packId ? { ...p, items: p.items.filter((i) => i.id !== itemId) } : p
      )
    );
  };

  const displayedEmojis =
    catId === 'recent'
      ? recent
      : EMOJI_CATEGORIES.find((c) => c.id === catId)?.items || recent;

  return (
    <div className="tray-rise relative z-20 mx-3 mb-2 rounded-2xl bg-[var(--bg-surface)] p-3 shadow-[0_12px_32px_rgba(80,27,0,0.14)] ring-1 ring-[var(--border-subtle)]">
      {/* Top Segmented Tabs */}
      <div className="grid grid-cols-3 gap-1 rounded-full bg-[var(--bg-card)] p-1 mb-2.5">
        <button
          type="button"
          onClick={() => setTab('emoji')}
          className={`flex items-center justify-center gap-1 rounded-full py-1.5 text-[12px] font-bold ${
            tab === 'emoji'
              ? 'bg-[var(--bg-peach)] text-[var(--ink-brand)]'
              : 'text-[var(--ink-secondary)]'
          }`}
        >
          <Smile size={13} />
          <span>Emoji</span>
        </button>
        <button
          type="button"
          onClick={() => setTab('stickers')}
          className={`flex items-center justify-center gap-1 rounded-full py-1.5 text-[12px] font-bold ${
            tab === 'stickers'
              ? 'bg-[var(--bg-peach)] text-[var(--ink-brand)]'
              : 'text-[var(--ink-secondary)]'
          }`}
        >
          <Sticker size={13} />
          <span>Stickers</span>
        </button>
        <button
          type="button"
          onClick={() => setTab('packs')}
          className={`flex items-center justify-center gap-1 rounded-full py-1.5 text-[12px] font-bold ${
            tab === 'packs'
              ? 'bg-[var(--bg-peach)] text-[var(--ink-brand)]'
              : 'text-[var(--ink-secondary)]'
          }`}
        >
          <FolderPlus size={13} />
          <span>My Packs</span>
        </button>
      </div>

      {tab === 'emoji' && (
        <div className="space-y-2">
          <div className="flex items-center gap-1 overflow-x-auto pb-0.5">
            <button
              type="button"
              onClick={() => setCatId('recent')}
              className={`rounded-full px-2.5 py-1 text-[11px] font-bold shrink-0 ${
                catId === 'recent'
                  ? 'bg-[var(--accent)] text-white'
                  : 'bg-[var(--bg-card)] text-[var(--ink-secondary)]'
              }`}
            >
              Recent
            </button>
            {EMOJI_CATEGORIES.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setCatId(c.id)}
                className={`rounded-full px-2.5 py-1 text-[11px] font-bold shrink-0 ${
                  catId === c.id
                    ? 'bg-[var(--accent)] text-white'
                    : 'bg-[var(--bg-card)] text-[var(--ink-secondary)]'
                }`}
              >
                {c.icon} {c.label}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-1 max-h-[172px] textify-scroll pr-0.5">
            {displayedEmojis.map((em, i) => (
              <button
                key={`${catId}_${i}_${em}`}
                type="button"
                onClick={() => handlePickEmoji(em)}
                className="h-9 rounded-lg text-[21px] hover:bg-[var(--bg-peach)] pressable"
                aria-label={`Insert ${em}`}
              >
                {em}
              </button>
            ))}
          </div>
        </div>
      )}

      {tab === 'stickers' && (
        <div className="grid grid-cols-4 gap-2 max-h-[196px] textify-scroll pr-0.5">
          {TEXTIFY_STICKERS.map((stk) => (
            <button
              key={stk.id}
              type="button"
              onClick={() => onSendSticker(stk.id, stk.label)}
              className="flex flex-col items-center gap-1 rounded-xl p-1.5 hover:bg-[var(--bg-peach)] pressable"
              aria-label={`Send ${stk.label} sticker`}
            >
              <div className="w-14 h-14" dangerouslySetInnerHTML={{ __html: stk.svg }} />
              <span className="text-[10px] font-bold text-[var(--ink-secondary)] truncate w-full text-center">
                {stk.label}
              </span>
            </button>
          ))}
        </div>
      )}

      {tab === 'packs' && (
        <div className="space-y-2.5">
          {/* Pack selector bar */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
            {packs.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setActivePackId(p.id);
                  setCreatingPack(false);
                }}
                className={`rounded-full px-3 py-1 text-[11.5px] font-bold shrink-0 ${
                  activePack?.id === p.id
                    ? 'bg-[var(--accent)] text-white'
                    : 'bg-[var(--bg-card)] text-[var(--ink-secondary)]'
                }`}
              >
                {p.name}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setCreatingPack((v) => !v)}
              className="inline-flex items-center gap-1 rounded-full bg-[var(--bg-peach)] px-2.5 py-1 text-[11.5px] font-bold text-[var(--ink-brand)] shrink-0 pressable"
            >
              <Plus size={12} />
              <span>New pack</span>
            </button>
          </div>

          {creatingPack || packs.length === 0 ? (
            <form onSubmit={handleCreatePack} className="space-y-2 rounded-xl bg-[var(--bg-card)] p-3">
              <p className="text-[12px] font-semibold text-[var(--ink-secondary)]">
                Create your own custom emoji or photo-sticker pack (saved on your phone):
              </p>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={newPackName}
                  onChange={(e) => setNewPackName(e.target.value)}
                  placeholder="Pack name (e.g. Friends)"
                  maxLength={22}
                  className="min-w-0 flex-1 rounded-xl bg-[var(--bg-surface)] px-3 py-2 text-[13px] text-[var(--ink-primary)] ring-1 ring-[var(--border-input)] outline-none"
                />
                <button
                  type="submit"
                  disabled={!newPackName.trim()}
                  className="rounded-xl bg-[var(--accent)] px-3.5 py-2 text-[12.5px] font-bold text-white disabled:opacity-45"
                >
                  Create
                </button>
              </div>
            </form>
          ) : (
            activePack && (
              <div className="space-y-2">
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={newEmojiText}
                    onChange={(e) => setNewEmojiText(e.target.value)}
                    placeholder="Paste emojis to add…"
                    className="min-w-0 flex-1 rounded-xl bg-[var(--bg-card)] px-3 py-1.5 text-[13px] text-[var(--ink-primary)] ring-1 ring-[var(--border-input)] outline-none"
                  />
                  <button
                    type="button"
                    disabled={!newEmojiText.trim()}
                    onClick={handleAddTextEmoji}
                    className="rounded-xl bg-[var(--ink-brand)] px-2.5 py-1.5 text-[11.5px] font-bold text-[var(--bg-app)] disabled:opacity-40"
                  >
                    Add
                  </button>
                  <button
                    type="button"
                    onClick={() => imgInputRef.current?.click()}
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--bg-peach)] text-[var(--ink-brand)]"
                    aria-label="Add image sticker to pack"
                  >
                    <ImagePlus size={15} />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDeletePack(activePack.id)}
                    className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[var(--bg-danger-soft)] text-[var(--danger)]"
                    aria-label={`Delete ${activePack.name} pack`}
                  >
                    <Trash2 size={14} />
                  </button>
                </div>

                <input
                  ref={imgInputRef}
                  type="file"
                  accept="image/*"
                  onChange={(e) => void handleAddImageEmoji(e)}
                  className="hidden"
                />

                {activePack.items.length === 0 ? (
                  <p className="py-5 text-center text-[12px] text-[var(--ink-muted)]">
                    Paste emojis above or tap the image icon to add your own stickers.
                  </p>
                ) : (
                  <div className="grid grid-cols-5 gap-1.5 max-h-[140px] textify-scroll pr-0.5">
                    {activePack.items.map((item) => (
                      <div key={item.id} className="relative group">
                        <button
                          type="button"
                          onClick={() => {
                            if (item.kind === 'emoji') {
                              handlePickEmoji(item.value);
                            } else {
                              const blob = dataUrlToBlob(item.value);
                              const file = new File([blob], `${item.label}.jpg`, {
                                type: blob.type || 'image/jpeg',
                              });
                              onSendCustomImage(file);
                            }
                          }}
                          className="flex h-12 w-full items-center justify-center rounded-xl bg-[var(--bg-card)] hover:bg-[var(--bg-peach)] overflow-hidden pressable"
                          aria-label={`Use ${item.label}`}
                        >
                          {item.kind === 'emoji' ? (
                            <span className="text-[22px]">{item.value}</span>
                          ) : (
                            <img src={item.value} alt={item.label} className="h-full w-full object-cover" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteItem(activePack.id, item.id)}
                          className="absolute -top-1 -right-1 flex h-4 w-4 items-center justify-center rounded-full bg-[var(--danger)] text-white text-[9px] font-bold"
                          aria-label="Remove item"
                        >
                          ×
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )
          )}
        </div>
      )}
    </div>
  );
};