import React, { useEffect, useMemo, useRef, useState } from 'react';
import gsap from 'gsap';
import { useGSAP } from '@gsap/react';

gsap.registerPlugin(useGSAP);
import {
  ArrowDownLeft,
  ArrowUpRight,
  Check,
  CheckCheck,
  Clock,
  MessageSquareText,
  MoreVertical,
  Phone,
  PhoneMissed,
  ScanLine,
  Search,
  Settings,
  SquarePen,
  Trash2,
  UserMinus,
  UserRound,
  Users,
  Video,
  X,
} from 'lucide-react';
import type { CallRecord, CallType, ChatThread, HomeTab } from '../types';
import { formatDuration } from '../services/storage';
import { triggerHaptic } from '../services/imageUtils';
import { Avatar } from '../components/Avatar';
import { HomeWallpaperWaves, TextifyLogo } from '../components/TextifyLogo';

interface HomeScreenProps {
  myUid: string;
  activeTab: HomeTab;
  onTabChange: (tab: HomeTab) => void;
  chats: ChatThread[];
  calls: CallRecord[];
  welcomeDismissed: boolean;
  onDismissWelcome: () => void;
  onOpenChat: (chatId: string) => void;
  onOpenFriendProfile?: (chatId: string) => void;
  onClearChat?: (chatId: string) => Promise<void>;
  onDeleteChat?: (chat: ChatThread) => Promise<void>;
  onOpenCallDetails: (callId: string) => void;
  onStartCall: (contact: {
    contactId: string;
    contactName: string;
    contactHandle: string;
    avatar?: string;
    type: CallType;
  }) => void;
  onOpenSettings: () => void;
  onOpenQr: () => void;
  onOpenNewGroup: () => void;
  onOpenNewChat: () => void;
  onMarkAllRead: () => void;
  typingNowMs?: number;
  onRegisterBackHandler?: (handler: () => boolean) => () => void;
  hasMiniCallBar?: boolean;
}

export const HomeScreen: React.FC<HomeScreenProps> = ({
  myUid,
  activeTab,
  onTabChange,
  chats,
  calls,
  welcomeDismissed,
  onDismissWelcome,
  onOpenChat,
  onOpenFriendProfile,
  onClearChat,
  onDeleteChat,
  onOpenCallDetails,
  onStartCall,
  onOpenSettings,
  onOpenQr,
  onOpenNewGroup,
  onOpenNewChat,
  onMarkAllRead,
  typingNowMs = Date.now(),
  onRegisterBackHandler,
  hasMiniCallBar = false,
}) => {
  const [query, setQuery] = useState('');
  const [menuOpen, setMenuOpen] = useState(false);
  const [fabOpen, setFabOpen] = useState(false);
  const [holdChat, setHoldChat] = useState<ChatThread | null>(null);
  const [holdConfirm, setHoldConfirm] = useState<'clear' | 'delete' | null>(null);
  const [holdBusy, setHoldBusy] = useState(false);
  const holdTimerRef = useRef<number | null>(null);
  const holdStartRef = useRef<{ x: number; y: number } | null>(null);
  const suppressNextClickRef = useRef(false);
  const listScopeRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!onRegisterBackHandler) return;
    return onRegisterBackHandler(() => {
      if (holdChat && !holdBusy) {
        if (holdConfirm) {
          setHoldConfirm(null);
        } else {
          setHoldChat(null);
        }
        return true;
      }
      if (fabOpen) {
        setFabOpen(false);
        return true;
      }
      if (menuOpen) {
        setMenuOpen(false);
        return true;
      }
      return false;
    });
  }, [onRegisterBackHandler, holdChat, holdBusy, holdConfirm, fabOpen, menuOpen]);

  useGSAP(
    () => {
      const mm = gsap.matchMedia();
      mm.add('(prefers-reduced-motion: no-preference)', () => {
        gsap.from('.home-row-anim', {
          y: 12,
          opacity: 0,
          duration: 0.28,
          stagger: { amount: 0.14, from: 'start' },
          ease: 'power2.out',
          clearProps: 'transform,opacity',
        });
      });
    },
    { scope: listScopeRef, dependencies: [activeTab] }
  );

  const clearHold = () => {
    if (holdTimerRef.current !== null) {
      window.clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    holdStartRef.current = null;
  };

  const filteredChats = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return chats;
    return chats.filter((chat) => {
      const lastText =
        chat.lastMessageText ?? chat.messages[chat.messages.length - 1]?.text ?? '';
      return (
        chat.name.toLowerCase().includes(q) ||
        lastText.toLowerCase().includes(q) ||
        chat.handle.toLowerCase().includes(q)
      );
    });
  }, [chats, query]);

  const filteredCalls = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return calls;
    return calls.filter(
      (c) =>
        c.contactName.toLowerCase().includes(q) ||
        c.dateLabel.toLowerCase().includes(q) ||
        c.direction.toLowerCase().includes(q)
    );
  }, [calls, query]);

  return (
    <div className="screen-enter relative flex flex-1 flex-col bg-[var(--bg-app)] overflow-hidden">
      {/* Warm organic Textify wave wallpaper */}
      <HomeWallpaperWaves />

      {/* Top App Bar (blur on inner layer so dropdown backdrop is never clipped) */}
      <header
        className={`relative z-20 ${
          hasMiniCallBar ? 'pt-3' : 'safe-top'
        } px-4 pb-1.5 flex items-center justify-between gap-2 shrink-0`}
      >
        <div
          className="pointer-events-none absolute inset-0 bg-[var(--bg-app)]/78 backdrop-blur-sm -z-10"
          aria-hidden="true"
        />
        <div className="flex items-center gap-2.5 min-w-0">
          <TextifyLogo size={36} className="shrink-0" />
          <h1 className="text-[24px] font-extrabold tracking-[-0.03em] text-[var(--ink-brand)] truncate">
            Textify
          </h1>
        </div>

        <div className="relative flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={onOpenQr}
            className="w-11 h-11 rounded-full flex items-center justify-center text-[var(--ink-primary)] hover:bg-[var(--bg-peach)] pressable"
            aria-label="Scan or view QR code"
          >
            <ScanLine size={20} strokeWidth={2} />
          </button>

          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            className="w-11 h-11 rounded-full flex items-center justify-center text-[var(--ink-primary)] hover:bg-[var(--bg-peach)] pressable"
            aria-label="More options"
            aria-expanded={menuOpen}
          >
            <MoreVertical size={20} strokeWidth={2} />
          </button>
        </div>
      </header>

      {/* Root-level click-outside backdrop & dropdown menu (never clipped by header) */}
      {menuOpen && (
        <>
          <div
            className="absolute inset-0 z-[35]"
            onClick={() => setMenuOpen(false)}
            aria-hidden="true"
          />
          <div
            role="menu"
            style={{
              top: hasMiniCallBar
                ? '58px'
                : 'calc(max(10px, env(safe-area-inset-top)) + 48px)',
            }}
            className="menu-pop absolute right-4 z-[40] w-48 rounded-2xl bg-[var(--bg-surface)] py-1.5 shadow-[0_12px_32px_rgba(80,27,0,0.16)] ring-1 ring-[var(--border-subtle)]"
          >
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                onOpenNewGroup();
              }}
              className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-[14px] font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-peach)]"
            >
              <Users size={16} className="text-[var(--ink-brand)]" />
              <span>New group</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                onOpenQr();
              }}
              className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-[14px] font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-peach)]"
            >
              <ScanLine size={16} className="text-[var(--ink-brand)]" />
              <span>Add friend (QR)</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                onMarkAllRead();
              }}
              className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-[14px] font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-peach)]"
            >
              <CheckCheck size={16} className="text-[var(--ink-brand)]" />
              <span>Mark all read</span>
            </button>
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                setMenuOpen(false);
                onOpenSettings();
              }}
              className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-[14px] font-medium text-[var(--ink-primary)] hover:bg-[var(--bg-peach)]"
            >
              <Settings size={16} className="text-[var(--ink-brand)]" />
              <span>Settings</span>
            </button>
          </div>
        </>
      )}

      {/* Always-visible Search Bar */}
      <div className="relative z-10 px-4 pt-1 pb-2 shrink-0">
        <div className="flex items-center gap-2.5 rounded-full bg-[var(--bg-surface)]/92 px-4 py-2.5 shadow-[var(--shadow-soft)] ring-1 ring-[var(--border-subtle)] focus-within:ring-[var(--accent)]">
          <Search size={17} className="text-[var(--ink-muted)] shrink-0" aria-hidden="true" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={activeTab === 'chats' ? 'Search chats, groups…' : 'Search calls…'}
            aria-label={activeTab === 'chats' ? 'Search chats or groups' : 'Search calls'}
            className="w-full bg-transparent text-[14.5px] text-[var(--ink-primary)] placeholder:text-[var(--ink-muted)] outline-none"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              className="w-6 h-6 rounded-full flex items-center justify-center text-[var(--ink-muted)] hover:bg-[var(--bg-peach)] hover:text-[var(--ink-primary)]"
              aria-label="Clear search"
            >
              <X size={14} />
            </button>
          )}
        </div>
      </div>

      {/* Segmented Pill Tabs: Chats | Calls with smooth sliding thumb */}
      <nav aria-label="Primary sections" className="relative z-10 px-4 pt-1 pb-2.5 shrink-0">
        <div className="relative grid grid-cols-2 gap-2">
          <span
            aria-hidden="true"
            className="tab-thumb pointer-events-none absolute top-0 bottom-0 left-0 w-[calc(50%-4px)] rounded-full bg-[var(--bg-peach)]"
            style={{
              transform:
                activeTab === 'chats'
                  ? 'translate3d(0, 0, 0)'
                  : 'translate3d(calc(100% + 8px), 0, 0)',
            }}
          />
          <button
            type="button"
            onClick={() => onTabChange('chats')}
            aria-pressed={activeTab === 'chats'}
            className={`relative z-10 flex h-11 items-center justify-center gap-2 rounded-full text-[15px] font-semibold transition-colors pressable ${
              activeTab === 'chats'
                ? 'text-[var(--ink-brand)]'
                : 'text-[var(--ink-secondary)] hover:bg-[var(--bg-card)]/60'
            }`}
          >
            <MessageSquareText size={18} strokeWidth={2} aria-hidden="true" />
            <span>Chats</span>
          </button>

          <button
            type="button"
            onClick={() => onTabChange('calls')}
            aria-pressed={activeTab === 'calls'}
            className={`relative z-10 flex h-11 items-center justify-center gap-2 rounded-full text-[15px] font-semibold transition-colors pressable ${
              activeTab === 'calls'
                ? 'text-[var(--ink-brand)]'
                : 'text-[var(--ink-secondary)] hover:bg-[var(--bg-card)]/60'
            }`}
          >
            <Phone size={18} strokeWidth={2} aria-hidden="true" />
            <span>Calls</span>
          </button>
        </div>
      </nav>

      {/* Scrollable Body */}
      <main ref={listScopeRef} className="textify-scroll relative z-10 flex-1 px-4 pb-24">
        {activeTab === 'chats' ? (
          <>
            {!welcomeDismissed && !query && (
              <div className="mb-3.5 relative flex items-center gap-3.5 rounded-2xl bg-[var(--bg-card)] p-3.5 pr-10">
                <div className="w-12 h-12 rounded-xl bg-[var(--bg-surface)] flex items-center justify-center shadow-xs shrink-0 ring-1 ring-[var(--border-subtle)]">
                  <TextifyLogo size={28} />
                </div>
                <div className="min-w-0">
                  <h2 className="text-[16px] font-bold tracking-[-0.015em] text-[var(--ink-primary)] leading-snug">
                    Welcome to Textify
                  </h2>
                  <p className="text-[13px] text-[var(--ink-secondary)] leading-snug mt-0.5">
                    Tap the QR icon above to scan and add friends.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onDismissWelcome}
                  className="absolute top-2 right-2 w-8 h-8 rounded-full flex items-center justify-center text-[var(--ink-secondary)] hover:bg-[var(--bg-peach)] pressable"
                  aria-label="Dismiss welcome banner"
                >
                  <X size={16} strokeWidth={2} />
                </button>
              </div>
            )}

            {filteredChats.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-14 text-center">
                <div className="w-16 h-16 rounded-2xl bg-[var(--bg-peach)] flex items-center justify-center text-[var(--ink-brand)] mb-3.5">
                  <ScanLine size={28} />
                </div>
                <p className="text-[16px] font-bold text-[var(--ink-primary)]">
                  {query ? 'No chats found' : 'No friends added yet'}
                </p>
                <p className="text-[13px] text-[var(--ink-muted)] mt-1 max-w-[250px]">
                  {query
                    ? 'Try another name or message keyword.'
                    : 'Share your QR code or search a friend by @username to start chatting and calling.'}
                </p>
                {!query && (
                  <button
                    type="button"
                    onClick={onOpenQr}
                    className="mt-4 inline-flex items-center gap-2 rounded-full bg-[var(--accent)] px-5 py-2.5 text-[13.5px] font-bold text-white shadow-[var(--shadow-fab)] pressable"
                  >
                    <ScanLine size={16} />
                    <span>Add friend via QR</span>
                  </button>
                )}
              </div>
            ) : (
              <ul className="divide-y divide-[var(--border-subtle)]">
                {filteredChats.map((chat) => {
                  const lastMsg = chat.messages[chat.messages.length - 1];
                  const isMine =
                    (chat.lastMessageSenderId && chat.lastMessageSenderId === myUid) ||
                    lastMsg?.senderId === myUid ||
                    lastMsg?.senderId === 'me';
                  const preview =
                    chat.lastMessageText ||
                    (lastMsg?.stickerId
                      ? 'Sticker'
                      : lastMsg?.attachment
                        ? `File: ${lastMsg.attachment.fileName}`
                        : lastMsg?.text ?? 'Say hello!');
                  const time = chat.lastMessageTime || lastMsg?.time || '';

                  return (
                    <li key={chat.id} className="home-row-anim">
                      <button
                        type="button"
                        onPointerDown={(e) => {
                          holdStartRef.current = { x: e.clientX, y: e.clientY };
                          suppressNextClickRef.current = false;
                          holdTimerRef.current = window.setTimeout(() => {
                            holdTimerRef.current = null;
                            suppressNextClickRef.current = true;
                            triggerHaptic(true, 30);
                            setHoldConfirm(null);
                            setHoldChat(chat);
                          }, 450);
                        }}
                        onPointerMove={(e) => {
                          const s = holdStartRef.current;
                          if (s && Math.hypot(e.clientX - s.x, e.clientY - s.y) > 10) {
                            clearHold();
                          }
                        }}
                        onPointerUp={clearHold}
                        onPointerCancel={clearHold}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          clearHold();
                          setHoldConfirm(null);
                          setHoldChat(chat);
                        }}
                        onClick={() => {
                          if (suppressNextClickRef.current) {
                            suppressNextClickRef.current = false;
                            return;
                          }
                          onOpenChat(chat.id);
                        }}
                        className="w-full flex items-center gap-3.5 py-3.5 text-left rounded-xl hover:bg-[var(--bg-card)]/70 px-1.5 -mx-1.5 pressable select-none"
                      >
                        <span
                          role="button"
                          tabIndex={0}
                          aria-label={`View ${chat.name}'s profile`}
                          onClick={(e) => {
                            if (onOpenFriendProfile) {
                              e.stopPropagation();
                              onOpenFriendProfile(chat.id);
                            }
                          }}
                          onKeyDown={(e) => {
                            if ((e.key === 'Enter' || e.key === ' ') && onOpenFriendProfile) {
                              e.stopPropagation();
                              onOpenFriendProfile(chat.id);
                            }
                          }}
                          className="shrink-0 rounded-full"
                        >
                          <Avatar
                            src={chat.avatar}
                            name={chat.name}
                            size={52}
                            isGroup={chat.isGroup}
                            online={chat.online && !chat.isGroup}
                          />
                        </span>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-baseline justify-between gap-2">
                            <span className="text-[16px] font-bold tracking-[-0.01em] text-[var(--ink-primary)] truncate">
                              {chat.name}
                            </span>
                            <span className="text-[12px] font-medium text-[var(--ink-muted)] shrink-0 tabular-nums">
                              {time}
                            </span>
                          </div>

                          <div className="mt-1 flex items-center justify-between gap-2">
                            {chat.peerTypingAt && typingNowMs - chat.peerTypingAt < 5500 ? (
                              <span className="inline-flex items-center gap-1 text-[13.5px] font-bold italic text-[var(--accent)]">
                                <span>typing</span>
                                <span className="inline-flex items-center gap-[2px]" aria-hidden="true">
                                  <span className="typing-dot h-1 w-1 rounded-full bg-[var(--accent)]" />
                                  <span className="typing-dot h-1 w-1 rounded-full bg-[var(--accent)]" style={{ animationDelay: '0.15s' }} />
                                  <span className="typing-dot h-1 w-1 rounded-full bg-[var(--accent)]" style={{ animationDelay: '0.3s' }} />
                                </span>
                              </span>
                            ) : (
                              <div className="flex items-center gap-1 min-w-0">
                                {isMine && preview !== 'Say hello!' && (
                                  chat.lastMessageStatus === 'sending' ? (
                                    <Clock
                                      size={13}
                                      strokeWidth={2.2}
                                      className="shrink-0 text-[var(--ink-muted)]"
                                      aria-label="Sending"
                                    />
                                  ) : chat.lastMessageStatus === 'sent' ? (
                                    <Check
                                      size={15}
                                      strokeWidth={2.2}
                                      className="shrink-0 text-[var(--ink-muted)]"
                                      aria-label="Sent"
                                    />
                                  ) : chat.lastMessageStatus === 'read' ? (
                                    <CheckCheck
                                      size={16}
                                      strokeWidth={2.2}
                                      className="shrink-0 text-[var(--accent-tick)]"
                                      aria-label="Seen"
                                    />
                                  ) : (
                                    <CheckCheck
                                      size={16}
                                      strokeWidth={2.2}
                                      className="shrink-0 text-[var(--ink-muted)]"
                                      aria-label="Delivered"
                                    />
                                  )
                                )}
                                <span className="text-[14px] text-[var(--ink-secondary)] truncate">
                                  {preview}
                                </span>
                              </div>
                            )}

                            {chat.unreadCount > 0 && (
                              <span
                                className="badge-pop inline-flex h-[22px] min-w-[22px] shrink-0 items-center justify-center rounded-full bg-[var(--accent)] px-1.5 text-[12px] font-bold text-white tabular-nums"
                                aria-label={`${chat.unreadCount} unread messages`}
                              >
                                {chat.unreadCount}
                              </span>
                            )}
                          </div>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        ) : (
          <>
            {filteredCalls.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-16 text-center">
                <div className="w-14 h-14 rounded-2xl bg-[var(--bg-peach)] flex items-center justify-center text-[var(--ink-brand)] mb-3">
                  <Phone size={24} />
                </div>
                <p className="text-[15px] font-semibold text-[var(--ink-primary)]">
                  No call history
                </p>
                <p className="text-[13px] text-[var(--ink-muted)] mt-1">
                  Open any friend's chat to start a live voice or video call.
                </p>
              </div>
            ) : (
              <ul className="divide-y divide-[var(--border-subtle)]">
                {filteredCalls.map((call) => {
                  const isMissed = call.direction === 'missed';
                  return (
                    <li
                      key={call.id}
                      className="home-row-anim flex items-center gap-2 py-2.5"
                    >
                      <button
                        type="button"
                        onClick={() => onOpenCallDetails(call.id)}
                        className="flex flex-1 items-center gap-3.5 text-left rounded-xl py-1 px-1.5 -mx-1.5 hover:bg-[var(--bg-card)]/70 min-w-0 pressable"
                      >
                        <Avatar
                          src={call.avatar}
                          name={call.contactName}
                          size={50}
                          isGroup={call.isGroup}
                        />
                        <div className="min-w-0 flex-1">
                          <div
                            className={`text-[16px] font-bold truncate ${
                              isMissed ? 'text-[var(--danger)]' : 'text-[var(--ink-primary)]'
                            }`}
                          >
                            {call.contactName}
                          </div>
                          <div className="mt-0.5 flex items-center gap-1.5 text-[13px] text-[var(--ink-secondary)]">
                            {call.direction === 'incoming' && (
                              <ArrowDownLeft
                                size={14}
                                className="text-[var(--online)] shrink-0"
                                aria-hidden="true"
                              />
                            )}
                            {call.direction === 'outgoing' && (
                              <ArrowUpRight
                                size={14}
                                className="text-[var(--accent)] shrink-0"
                                aria-hidden="true"
                              />
                            )}
                            {isMissed && (
                              <PhoneMissed
                                size={13}
                                className="text-[var(--danger)] shrink-0"
                                aria-hidden="true"
                              />
                            )}
                            <span className="truncate tabular-nums">
                              {call.dateLabel}, {call.timeLabel}
                              {call.durationSec > 0 ? ` · ${formatDuration(call.durationSec)}` : ''}
                            </span>
                          </div>
                        </div>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          onStartCall({
                            contactId: call.contactId,
                            contactName: call.contactName,
                            contactHandle: call.contactHandle,
                            avatar: call.avatar,
                            type: call.type,
                          })
                        }
                        className="w-11 h-11 rounded-full flex items-center justify-center text-[var(--accent)] hover:bg-[var(--bg-peach)] shrink-0 pressable"
                        aria-label={`Start ${call.type} call with ${call.contactName}`}
                      >
                        {call.type === 'video' ? (
                          <Video size={20} strokeWidth={2} />
                        ) : (
                          <Phone size={19} strokeWidth={2} />
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        )}
      </main>

      {/* Floating Action Button */}
      <button
        type="button"
        onClick={() => {
          if (activeTab === 'calls') {
            onOpenNewChat();
          } else {
            setFabOpen(true);
          }
        }}
        className="absolute right-5 bottom-5 z-20 flex h-[56px] w-[56px] items-center justify-center rounded-[18px] bg-[var(--accent)] text-white shadow-[var(--shadow-fab)] hover:bg-[var(--accent-hover)] pressable"
        aria-label={activeTab === 'chats' ? 'New chat or group' : 'Start a new call'}
      >
        {activeTab === 'chats' ? (
          <SquarePen key="fab-chat" size={23} strokeWidth={2.2} className="badge-pop" />
        ) : (
          <Phone key="fab-call" size={22} strokeWidth={2.2} className="badge-pop" />
        )}
      </button>

      {/* New Chat / New Group FAB Sheet */}
      {fabOpen && (
        <div
          className="sheet-backdrop absolute inset-0 z-50 flex items-end justify-center bg-black/35 backdrop-blur-[2px]"
          onClick={() => setFabOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="sheet-up w-full rounded-t-[28px] bg-[var(--bg-app)] p-5 shadow-2xl safe-bottom space-y-2.5"
          >
            <div className="flex items-center justify-between pb-1">
              <h2 className="text-[18px] font-extrabold text-[var(--ink-brand)]">
                Start messaging
              </h2>
              <button
                type="button"
                onClick={() => setFabOpen(false)}
                className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-[var(--bg-peach)]"
                aria-label="Close"
              >
                <X size={18} />
              </button>
            </div>
            <button
              type="button"
              onClick={() => {
                setFabOpen(false);
                onOpenNewGroup();
              }}
              className="flex w-full items-center gap-3.5 rounded-2xl bg-[var(--bg-card)] px-4 py-3.5 text-left hover:bg-[var(--bg-peach)] pressable"
            >
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--accent)] text-white shrink-0">
                <Users size={18} />
              </span>
              <div className="min-w-0">
                <div className="text-[15px] font-bold text-[var(--ink-primary)]">New group</div>
                <div className="text-[12.5px] text-[var(--ink-secondary)]">
                  Create a group chat with your friends
                </div>
              </div>
            </button>
            <button
              type="button"
              onClick={() => {
                setFabOpen(false);
                onOpenQr();
              }}
              className="flex w-full items-center gap-3.5 rounded-2xl bg-[var(--bg-card)] px-4 py-3.5 text-left hover:bg-[var(--bg-peach)] pressable"
            >
              <span className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--bg-peach)] text-[var(--ink-brand)] shrink-0">
                <ScanLine size={18} />
              </span>
              <div className="min-w-0">
                <div className="text-[15px] font-bold text-[var(--ink-primary)]">
                  Add friend (QR / @username)
                </div>
                <div className="text-[12.5px] text-[var(--ink-secondary)]">
                  Scan a code or look up a friend by handle
                </div>
              </div>
            </button>
          </div>
        </div>
      )}

      {/* Hold-on-Chat Action Sheet (Clear / Delete chat / View profile) */}
      {holdChat && (
        <div
          className="sheet-backdrop absolute inset-0 z-50 flex items-end justify-center bg-black/35 backdrop-blur-[2px]"
          onClick={() => {
            if (!holdBusy) {
              setHoldChat(null);
              setHoldConfirm(null);
            }
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="sheet-up w-full rounded-t-[28px] bg-[var(--bg-app)] p-5 shadow-2xl safe-bottom space-y-2.5"
          >
            <div className="flex items-center gap-3 pb-2 border-b border-[var(--border-subtle)]">
              <Avatar src={holdChat.avatar} name={holdChat.name} size={46} isGroup={holdChat.isGroup} />
              <div className="min-w-0 flex-1">
                <div className="text-[16px] font-extrabold text-[var(--ink-primary)] truncate">
                  {holdChat.name}
                </div>
                <div className="text-[12.5px] text-[var(--ink-secondary)] truncate">
                  {holdChat.handle}
                </div>
              </div>
              <button
                type="button"
                disabled={holdBusy}
                onClick={() => {
                  setHoldChat(null);
                  setHoldConfirm(null);
                }}
                className="w-8 h-8 rounded-full flex items-center justify-center hover:bg-[var(--bg-peach)]"
                aria-label="Close"
              >
                <X size={18} />
              </button>
            </div>

            {holdConfirm === 'clear' ? (
              <div className="rounded-2xl bg-[var(--bg-peach)] p-4 space-y-3">
                <p className="text-[13.5px] font-bold text-[var(--ink-brand)]">
                  Clear all messages with {holdChat.name} for you only?
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={holdBusy}
                    onClick={() => setHoldConfirm(null)}
                    className="rounded-xl bg-[var(--bg-surface)] py-2.5 text-[13.5px] font-bold text-[var(--ink-primary)]"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={holdBusy}
                    onClick={async () => {
                      if (!onClearChat) return;
                      setHoldBusy(true);
                      try {
                        await onClearChat(holdChat.id);
                        setHoldChat(null);
                        setHoldConfirm(null);
                      } finally {
                        setHoldBusy(false);
                      }
                    }}
                    className="rounded-xl bg-[var(--ink-brand)] py-2.5 text-[13.5px] font-bold text-[var(--bg-app)]"
                  >
                    {holdBusy ? 'Clearing…' : 'Clear'}
                  </button>
                </div>
              </div>
            ) : holdConfirm === 'delete' ? (
              <div className="rounded-2xl bg-[var(--bg-danger-soft)] p-4 space-y-3">
                <p className="text-[13.5px] font-bold text-[var(--danger)]">
                  {holdChat.isGroup
                    ? `Leave group "${holdChat.name}"?`
                    : `Delete this chat and remove ${holdChat.name} from your list?`}
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    disabled={holdBusy}
                    onClick={() => setHoldConfirm(null)}
                    className="rounded-xl bg-[var(--bg-surface)] py-2.5 text-[13.5px] font-bold text-[var(--ink-primary)]"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={holdBusy}
                    onClick={async () => {
                      if (!onDeleteChat) return;
                      setHoldBusy(true);
                      try {
                        await onDeleteChat(holdChat);
                        setHoldChat(null);
                        setHoldConfirm(null);
                      } finally {
                        setHoldBusy(false);
                      }
                    }}
                    className="rounded-xl bg-[var(--danger)] py-2.5 text-[13.5px] font-bold text-white"
                  >
                    {holdBusy ? 'Deleting…' : 'Delete'}
                  </button>
                </div>
              </div>
            ) : (
              <>
                {onOpenFriendProfile && (
                  <button
                    type="button"
                    onClick={() => {
                      const id = holdChat.id;
                      setHoldChat(null);
                      onOpenFriendProfile(id);
                    }}
                    className="flex w-full items-center gap-3 rounded-2xl bg-[var(--bg-card)] px-4 py-3 text-[14.5px] font-semibold text-[var(--ink-primary)] hover:bg-[var(--bg-peach)] pressable"
                  >
                    <UserRound size={18} className="text-[var(--ink-brand)]" />
                    <span>View profile</span>
                  </button>
                )}
                {onClearChat && (
                  <button
                    type="button"
                    onClick={() => setHoldConfirm('clear')}
                    className="flex w-full items-center gap-3 rounded-2xl bg-[var(--bg-card)] px-4 py-3 text-[14.5px] font-semibold text-[var(--ink-primary)] hover:bg-[var(--bg-peach)] pressable"
                  >
                    <Trash2 size={18} className="text-[var(--ink-brand)]" />
                    <span>Clear chat</span>
                  </button>
                )}
                {onDeleteChat && (
                  <button
                    type="button"
                    onClick={() => setHoldConfirm('delete')}
                    className="flex w-full items-center gap-3 rounded-2xl bg-[var(--bg-danger-soft)] px-4 py-3 text-[14.5px] font-bold text-[var(--danger)] pressable"
                  >
                    <UserMinus size={18} />
                    <span>{holdChat.isGroup ? 'Leave group' : 'Delete chat'}</span>
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
