import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  CheckCheck,
  Flag,
  Home,
  Reply,
  Send,
  ShieldAlert,
  SkipForward,
  Sparkles,
  UserPlus,
  UserX,
  X,
} from 'lucide-react';
import { MBSTU_ICEBREAKERS } from '../data/icebreakers';
import {
  REACTION_EMOJIS,
  type ChatMessage,
  type ChatPhase,
  type EndReason,
  type FacultyTag,
  type FriendGateState,
  type ReactionEmoji,
  type ReplyContext,
} from '../types/chat';
import { useTheme } from '../context/ThemeContext';
import { exportChatSnapshotAsPng } from '../utils/friendsStorage';
import { triggerHaptic } from '../utils/haptics';

interface ChatViewProps {
  phase: Extract<ChatPhase, 'chatting' | 'ended'>;
  clientId: string;
  partnerFaculty: FacultyTag;
  isFriendReconnect: boolean;
  messages: ChatMessage[];
  partnerTyping: boolean;
  endReason: EndReason | null;
  friendGate: FriendGateState;
  onSendMessage: (text: string, replyTo?: ReplyContext) => void;
  onSendIcebreaker: () => void;
  onTypingChange: (isTyping: boolean) => void;
  onToggleReaction: (messageId: string, emoji: ReactionEmoji) => void;
  onSaveFriend: (alias: string) => void;
  onSkipOrNext: () => void;
  onReport: () => void;
  onBackHome: () => void;
}

const SWIPE_REPLY_THRESHOLD = 54;
const SWIPE_MAX_OFFSET = 76;
const LONG_PRESS_DURATION_MS = 400;
const LONG_PRESS_MOVE_TOLERANCE = 10;
const PICKER_EMOJIS: readonly ReactionEmoji[] = ['❤️', '😂', '😮', '😢', '👍', '🔥'];

function formatTime(ts: number): string {
  try {
    return new Date(ts).toLocaleTimeString([], {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

function describeEndReason(reason: EndReason | null): string {
  switch (reason) {
    case 'partner_skipped':
      return 'Stranger skipped to another chat.';
    case 'partner_left':
      return 'Stranger disconnected.';
    case 'self_skipped':
      return 'You ended this conversation.';
    case 'reported_by_self':
      return 'Stranger reported. Finding someone new...';
    case 'reported_by_partner':
      return 'Chat ended by safety report.';
    case 'restricted':
      return 'You have been temporarily restricted for 30 minutes due to multiple reports.';
    case 'disconnected':
      return 'Connection closed.';
    default:
      return 'Chat ended.';
  }
}

interface MessageRowProps {
  msg: ChatMessage;
  phase: Extract<ChatPhase, 'chatting' | 'ended'>;
  clientId: string;
  isLastSeen: boolean;
  isHighlighted: boolean;
  openPickerId: string | null;
  setOpenPickerId: React.Dispatch<React.SetStateAction<string | null>>;
  onToggleReaction: (messageId: string, emoji: ReactionEmoji) => void;
  onSelectReply: (msg: ChatMessage) => void;
  onJumpToMessage: (messageId: string) => void;
  registerNode: (id: string, node: HTMLDivElement | null) => void;
  scrollContainerRef: React.RefObject<HTMLDivElement | null>;
}

function SwipeableMessageRow({
  msg,
  phase,
  clientId,
  isLastSeen,
  isHighlighted,
  openPickerId,
  setOpenPickerId,
  onToggleReaction,
  onSelectReply,
  onJumpToMessage,
  registerNode,
  scrollContainerRef,
}: MessageRowProps) {
  const [dragX, setDragX] = useState(0);
  const [isSwiping, setIsSwiping] = useState(false);
  const [pickerPlacement, setPickerPlacement] = useState<'above' | 'below'>('above');

  const bubbleRef = useRef<HTMLDivElement | null>(null);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressOriginRef = useRef<{ x: number; y: number; pointerId: number } | null>(
    null
  );

  const touchStateRef = useRef<{
    startX: number;
    startY: number;
    axis: 'x' | 'y' | null;
    triggered: boolean;
  } | null>(null);

  const cancelLongPress = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    longPressOriginRef.current = null;
  };

  useEffect(() => {
    return () => {
      cancelLongPress();
    };
  }, []);

  const isMe = msg.sender === 'me';
  const reactionEntries = Object.entries(msg.reactions || {});
  const reactionCounts = new Map<ReactionEmoji, { count: number; mine: boolean }>();

  for (const [reactorId, emojis] of reactionEntries) {
    for (const emoji of emojis) {
      const prev = reactionCounts.get(emoji) || { count: 0, mine: false };
      reactionCounts.set(emoji, {
        count: prev.count + 1,
        mine: prev.mine || reactorId === clientId,
      });
    }
  }

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (phase !== 'chatting' || e.touches.length !== 1) return;
    const touch = e.touches[0];
    touchStateRef.current = {
      startX: touch.clientX,
      startY: touch.clientY,
      axis: null,
      triggered: false,
    };
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    const state = touchStateRef.current;
    if (!state || phase !== 'chatting' || e.touches.length !== 1) return;
    const touch = e.touches[0];
    const dx = touch.clientX - state.startX;
    const dy = touch.clientY - state.startY;

    if (!state.axis) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      if (Math.abs(dy) >= Math.abs(dx)) {
        state.axis = 'y';
        cancelLongPress();
        return;
      }
      state.axis = 'x';
      cancelLongPress();
      setIsSwiping(true);
    }

    if (state.axis !== 'x') return;

    if (dx > 0) {
      const clamped = Math.min(dx * 0.85, SWIPE_MAX_OFFSET);
      setDragX(clamped);
      if (clamped >= SWIPE_REPLY_THRESHOLD && !state.triggered) {
        state.triggered = true;
        triggerHaptic(10);
      }
    } else {
      setDragX(0);
    }
  };

  const finishTouch = () => {
    const state = touchStateRef.current;
    if (state && state.axis === 'x' && dragX >= SWIPE_REPLY_THRESHOLD && phase === 'chatting') {
      onSelectReply(msg);
    }
    touchStateRef.current = null;
    cancelLongPress();
    setIsSwiping(false);
    setDragX(0);
  };

  const handleBubblePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (phase !== 'chatting') return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if ((e.target as HTMLElement | null)?.closest('button')) return;

    cancelLongPress();
    longPressOriginRef.current = {
      x: e.clientX,
      y: e.clientY,
      pointerId: e.pointerId,
    };

    longPressTimerRef.current = setTimeout(() => {
      longPressTimerRef.current = null;
      longPressOriginRef.current = null;

      const bubbleRect = bubbleRef.current?.getBoundingClientRect();
      const containerTop = scrollContainerRef.current?.getBoundingClientRect().top ?? 0;
      const spaceAbove = bubbleRect ? bubbleRect.top - containerTop : 120;
      setPickerPlacement(spaceAbove < 84 ? 'below' : 'above');

      setOpenPickerId(msg.id);
      triggerHaptic(20);
    }, LONG_PRESS_DURATION_MS);
  };

  const handleBubblePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const origin = longPressOriginRef.current;
    if (!origin || origin.pointerId !== e.pointerId) return;
    const dx = e.clientX - origin.x;
    const dy = e.clientY - origin.y;
    if (
      Math.abs(dx) > LONG_PRESS_MOVE_TOLERANCE ||
      Math.abs(dy) > LONG_PRESS_MOVE_TOLERANCE
    ) {
      cancelLongPress();
    }
  };

  const swipeProgress = Math.min(dragX / SWIPE_REPLY_THRESHOLD, 1);
  const thresholdMet = dragX >= SWIPE_REPLY_THRESHOLD;

  return (
    <div
      ref={(node) => registerNode(msg.id, node)}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={finishTouch}
      onTouchCancel={finishTouch}
      className="relative touch-pan-y rounded-2xl animate-msg-enter transition-colors duration-300"
      style={
        isHighlighted
          ? {
              boxShadow: '0 0 0 2px var(--accent-ring)',
              backgroundColor: 'var(--accent-soft)',
              padding: '4px 8px',
              margin: '0 -8px',
            }
          : undefined
      }
    >
      {/* Left Swipe Reply Indicator */}
      {dragX > 2 && (
        <div
          aria-hidden="true"
          className="absolute left-1 top-1/2 -translate-y-1/2 pointer-events-none flex items-center justify-center"
          style={{
            opacity: swipeProgress,
            transform: `translateY(-50%) scale(${thresholdMet ? 1.12 : 0.85 + swipeProgress * 0.2})`,
          }}
        >
          <div
            className="w-8 h-8 rounded-full flex items-center justify-center border transition-colors"
            style={
              thresholdMet
                ? {
                    backgroundColor: 'var(--accent)',
                    color: 'var(--accent-text)',
                    borderColor: 'var(--accent)',
                  }
                : {
                    backgroundColor: 'var(--surface-elevated)',
                    color: 'var(--accent)',
                    borderColor: 'var(--border-strong)',
                  }
            }
          >
            <Reply className="w-4 h-4" />
          </div>
        </div>
      )}

      {/* Horizontally Draggable Bubble Container */}
      <div
        className={`flex flex-col ${isMe ? 'items-end' : 'items-start'} ${
          isSwiping ? '' : 'transition-transform duration-200 ease-out'
        }`}
        style={dragX > 0 ? { transform: `translateX(${dragX}px)` } : undefined}
      >
        <div
          className={`group flex items-end gap-1 max-w-[85%] sm:max-w-[75%] ${
            isMe ? 'flex-row-reverse' : 'flex-row'
          }`}
        >
          <div className="relative">
            {openPickerId === msg.id && phase === 'chatting' && (
              <div
                data-reaction-picker="true"
                onClick={(e) => e.stopPropagation()}
                onPointerDown={(e) => e.stopPropagation()}
                role="toolbar"
                aria-label="Message reactions"
                className={`absolute z-30 flex items-center gap-0.5 px-1.5 py-1 rounded-full border animate-count-pop theme-surface-elevated ${
                  pickerPlacement === 'below' ? 'top-full mt-2' : 'bottom-full mb-2'
                } ${isMe ? 'right-0' : 'left-0'}`}
              >
                {PICKER_EMOJIS.filter((em) => REACTION_EMOJIS.includes(em)).map(
                  (emoji) => (
                    <button
                      key={emoji}
                      type="button"
                      onClick={() => {
                        onToggleReaction(msg.id, emoji);
                        triggerHaptic(10);
                        setOpenPickerId(null);
                      }}
                      className="min-h-[38px] min-w-[38px] rounded-full text-lg flex items-center justify-center transition-transform hover:scale-110 active:scale-95 theme-btn-ghost"
                      aria-label={`React with ${emoji}`}
                    >
                      {emoji}
                    </button>
                  )
                )}
              </div>
            )}

            <div
              ref={bubbleRef}
              onPointerDown={handleBubblePointerDown}
              onPointerMove={handleBubblePointerMove}
              onPointerUp={cancelLongPress}
              onPointerLeave={cancelLongPress}
              onPointerCancel={cancelLongPress}
              onContextMenu={(e) => {
                if (phase === 'chatting') e.preventDefault();
              }}
              className={`px-4 py-2.5 rounded-2xl border text-sm leading-relaxed break-words whitespace-pre-wrap select-none [-webkit-touch-callout:none] transition-all duration-150 ${
                openPickerId === msg.id ? 'scale-[0.985]' : ''
              } ${isMe ? 'rounded-br-md' : 'rounded-bl-md'}`}
              style={{
                backgroundColor: isMe ? 'var(--bubble-me)' : 'var(--bubble-stranger)',
                borderColor: isMe
                  ? 'var(--bubble-me-border)'
                  : 'var(--bubble-stranger-border)',
                color: isMe ? 'var(--bubble-me-text)' : 'var(--bubble-stranger-text)',
                boxShadow:
                  openPickerId === msg.id
                    ? '0 0 0 2px var(--accent-ring), var(--shadow-bubble)'
                    : 'var(--shadow-bubble)',
              }}
            >
              {msg.replyTo && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onJumpToMessage(msg.replyTo!.id);
                  }}
                  className="w-full text-left mb-1.5 px-2.5 py-1.5 rounded-lg border-l-2 transition-opacity hover:opacity-90 block"
                  style={{
                    backgroundColor: isMe
                      ? 'var(--quote-me-bg)'
                      : 'var(--quote-stranger-bg)',
                    borderLeftColor: 'var(--accent)',
                    color: isMe ? 'var(--bubble-me-text)' : 'var(--bubble-stranger-text)',
                  }}
                  title="Jump to original message"
                >
                  <span className="block text-[11px] font-semibold leading-tight">
                    {msg.replyTo.sender === 'me' ? 'You' : 'Stranger'}
                  </span>
                  <span className="block text-xs opacity-85 line-clamp-2 break-words mt-0.5">
                    {msg.replyTo.text}
                  </span>
                </button>
              )}
              <span>{msg.text}</span>
            </div>
          </div>

          {phase === 'chatting' && (
            <div className="relative shrink-0 hidden sm:flex items-center">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectReply(msg);
                }}
                className="min-h-[34px] min-w-[34px] rounded-full flex items-center justify-center opacity-0 group-hover:opacity-100 focus:opacity-100 transition-all theme-btn-ghost"
                aria-label="Reply to message"
                title="Reply"
              >
                <Reply className="w-4 h-4" />
              </button>
            </div>
          )}
        </div>

        {/* Reaction Pills, Timestamp, Read Receipt & Privacy Mask Metadata */}
        <div
          className={`mt-1 flex flex-wrap items-center gap-1.5 text-[11px] ${
            isMe ? 'justify-end' : 'justify-start'
          }`}
          style={{ color: 'var(--text-muted)' }}
        >
          {Array.from(reactionCounts.entries()).map(([emoji, info]) => (
            <button
              key={emoji}
              type="button"
              disabled={phase !== 'chatting'}
              onClick={() => onToggleReaction(msg.id, emoji)}
              className="px-2 py-0.5 rounded-full border text-xs inline-flex items-center gap-1 transition-colors"
              style={
                info.mine
                  ? {
                      borderColor: 'var(--accent-border)',
                      backgroundColor: 'var(--accent-soft)',
                      color: 'var(--accent)',
                    }
                  : {
                      borderColor: 'var(--border-subtle)',
                      backgroundColor: 'var(--surface-card)',
                      color: 'var(--text-primary)',
                    }
              }
            >
              <span>{emoji}</span>
              {info.count > 1 && <span className="font-mono-num">{info.count}</span>}
            </button>
          ))}
          <span>{formatTime(msg.timestamp)}</span>
          {isMe && (
            <span
              className="inline-flex items-center gap-0.5"
              aria-label={
                msg.status === 'seen'
                  ? 'Seen'
                  : msg.status === 'delivered'
                    ? 'Delivered'
                    : 'Sent'
              }
              title={
                msg.status === 'seen'
                  ? 'Seen'
                  : msg.status === 'delivered'
                    ? 'Delivered'
                    : 'Sent'
              }
            >
              {msg.status === 'seen' ? (
                <>
                  <CheckCheck className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
                  {isLastSeen && (
                    <span className="font-medium" style={{ color: 'var(--accent)' }}>
                      Seen
                    </span>
                  )}
                </>
              ) : msg.status === 'delivered' ? (
                <CheckCheck className="w-3.5 h-3.5 opacity-80" />
              ) : (
                <Check className="w-3.5 h-3.5 opacity-80" />
              )}
            </span>
          )}
          {msg.masked && (
            <span className="inline-flex items-center gap-1 text-amber-500 dark:text-amber-400">
              <ShieldAlert className="w-3 h-3" />
              <span>Privacy masked</span>
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

export function ChatView({
  phase,
  clientId,
  partnerFaculty,
  isFriendReconnect,
  messages,
  partnerTyping,
  endReason,
  friendGate,
  onSendMessage,
  onSendIcebreaker,
  onTypingChange,
  onToggleReaction,
  onSaveFriend,
  onSkipOrNext,
  onReport,
  onBackHome,
}: ChatViewProps) {
  const { theme } = useTheme();
  const [draft, setDraft] = useState('');
  const [replyingTo, setReplyingTo] = useState<ReplyContext | null>(null);
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);
  const [openPickerId, setOpenPickerId] = useState<string | null>(null);
  const [showAddFriendModal, setShowAddFriendModal] = useState(false);
  const [showReportModal, setShowReportModal] = useState(false);
  const [friendAlias, setFriendAlias] = useState('');
  const [isExporting, setIsExporting] = useState(false);
  const [exportNotice, setExportNotice] = useState<string | null>(null);
  const [icebreakerCooldown, setIcebreakerCooldown] = useState(0);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const listEndRef = useRef<HTMLDivElement | null>(null);
  const exportRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const messageRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const highlightTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isTypingSentRef = useRef(false);

  const quickIcebreakers = useMemo(() => MBSTU_ICEBREAKERS.slice(0, 3), []);

  const lastSeenMessageId = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      if (messages[i].sender === 'me' && messages[i].status === 'seen') {
        return messages[i].id;
      }
    }
    return null;
  }, [messages]);

  useEffect(() => {
    listEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, partnerTyping, phase]);

  useEffect(() => {
    if (phase !== 'chatting' || messages.length === 0) {
      setReplyingTo(null);
    }
    if (phase !== 'chatting') {
      setShowReportModal(false);
      setIcebreakerCooldown(0);
    }
  }, [phase, messages.length]);

  useEffect(() => {
    if (icebreakerCooldown <= 0) return;
    const timer = setTimeout(() => {
      setIcebreakerCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearTimeout(timer);
  }, [icebreakerCooldown]);

  const handleIcebreakerClick = () => {
    if (phase !== 'chatting' || icebreakerCooldown > 0) return;
    setIcebreakerCooldown(3);
    onSendIcebreaker();
  };

  useEffect(() => {
    if (!openPickerId) return;
    const handlePointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-reaction-picker="true"]')) return;
      setOpenPickerId(null);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenPickerId(null);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [openPickerId]);

  useEffect(() => {
    if (!showReportModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowReportModal(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showReportModal]);

  useEffect(() => {
    return () => {
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
      if (highlightTimeoutRef.current) clearTimeout(highlightTimeoutRef.current);
    };
  }, []);

  const registerMessageNode = (id: string, node: HTMLDivElement | null) => {
    if (node) {
      messageRefs.current.set(id, node);
    } else {
      messageRefs.current.delete(id);
    }
  };

  const handleSelectReply = (msg: ChatMessage) => {
    if (phase !== 'chatting' || msg.sender === 'system') return;
    setReplyingTo({
      id: msg.id,
      sender: msg.sender,
      text: msg.text.slice(0, 200),
    });
    setOpenPickerId(null);
    requestAnimationFrame(() => {
      inputRef.current?.focus();
    });
  };

  const handleJumpToMessage = (targetId: string) => {
    const el = messageRefs.current.get(targetId);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setHighlightedMsgId(targetId);
    if (highlightTimeoutRef.current) clearTimeout(highlightTimeoutRef.current);
    highlightTimeoutRef.current = setTimeout(() => {
      setHighlightedMsgId(null);
    }, 1600);
  };

  const handleDraftChange = (val: string) => {
    setDraft(val);
    if (phase !== 'chatting') return;

    if (val.trim().length > 0 && !isTypingSentRef.current) {
      isTypingSentRef.current = true;
      onTypingChange(true);
    }

    if (typingTimeoutRef.current) {
      clearTimeout(typingTimeoutRef.current);
    }

    if (val.trim().length === 0) {
      if (isTypingSentRef.current) {
        isTypingSentRef.current = false;
        onTypingChange(false);
      }
      return;
    }

    typingTimeoutRef.current = setTimeout(() => {
      if (isTypingSentRef.current) {
        isTypingSentRef.current = false;
        onTypingChange(false);
      }
    }, 1500);
  };

  const handleSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (phase !== 'chatting') return;
    const trimmed = draft.trim();
    if (!trimmed) return;

    onSendMessage(trimmed, replyingTo || undefined);
    setDraft('');
    setReplyingTo(null);
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    if (isTypingSentRef.current) {
      isTypingSentRef.current = false;
      onTypingChange(false);
    }
  };

  const handleExportPng = async () => {
    if (!exportRef.current || messages.length === 0 || isExporting) return;
    setIsExporting(true);
    setExportNotice(null);
    try {
      await exportChatSnapshotAsPng(exportRef.current, theme);
      setExportNotice('Saved PNG');
      setTimeout(() => setExportNotice(null), 2200);
    } catch {
      setExportNotice('Export failed');
      setTimeout(() => setExportNotice(null), 2200);
    } finally {
      setIsExporting(false);
    }
  };

  const openFriendDialog = () => {
    setFriendAlias(
      partnerFaculty !== 'Any' ? `MBSTU ${partnerFaculty} Friend` : 'MBSTU Friend'
    );
    setShowAddFriendModal(true);
  };

  const confirmSaveFriend = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveFriend(friendAlias.trim() || 'MBSTU Friend');
    setShowAddFriendModal(false);
  };

  return (
    <div className="flex-1 flex flex-col max-w-4xl w-full mx-auto min-h-0">
      {/* Sleek Floating Chat Action & Friend Gate Bar */}
      <div className="mx-3 sm:mx-4 mt-2.5 sm:mt-3 px-3.5 sm:px-4 py-2 rounded-2xl border flex flex-wrap items-center justify-between gap-2 theme-surface-card">
        <div className="min-w-0 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
          <span
            className="font-semibold truncate"
            style={{ color: 'var(--text-primary)' }}
          >
            {isFriendReconnect ? 'Saved Friend' : `Stranger · ${partnerFaculty}`}
          </span>
          <span aria-hidden="true" style={{ color: 'var(--border-strong)' }}>
            ·
          </span>

          {friendGate.unlocked ? (
            friendGate.iSaved ? (
              <span
                className="inline-flex items-center gap-1 font-medium"
                style={{ color: 'var(--accent)' }}
              >
                <Check className="w-3.5 h-3.5" />
                <span>Friend saved</span>
              </span>
            ) : (
              <button
                type="button"
                onClick={openFriendDialog}
                className="min-h-[36px] px-3 py-1 rounded-xl font-semibold inline-flex items-center gap-1.5 active:scale-[0.97] whitespace-nowrap theme-btn-primary"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>Add Friend</span>
              </button>
            )
          ) : (
            <span
              className="font-mono-num"
              style={{ color: 'var(--text-secondary)' }}
              title="Send at least 10 messages each to unlock Add Friend"
            >
              Gate: {Math.min(friendGate.myCount, 10)}/10 &amp;{' '}
              {Math.min(friendGate.partnerCount, 10)}/10
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={handleExportPng}
            disabled={messages.length === 0 || isExporting}
            className="min-h-[38px] px-2.5 sm:px-3 py-1.5 rounded-xl border text-xs font-medium active:scale-[0.97] disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1.5 whitespace-nowrap theme-btn-outline"
            title="Save chat as PNG image"
          >
            <Camera className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">
              {exportNotice ? exportNotice : isExporting ? 'Saving...' : 'Save PNG'}
            </span>
          </button>

          {phase === 'chatting' && (
            <button
              type="button"
              onClick={() => setShowReportModal(true)}
              className="min-h-[38px] min-w-[38px] rounded-xl border hover:border-rose-400/50 hover:bg-rose-500/10 hover:text-rose-500 dark:hover:text-rose-300 active:scale-[0.96] inline-flex items-center justify-center transition-all shrink-0 theme-btn-outline"
              style={{ color: 'var(--text-secondary)' }}
              aria-label="Report stranger"
              title="Report stranger"
            >
              <Flag className="w-4 h-4" />
            </button>
          )}

          <button
            type="button"
            onClick={onSkipOrNext}
            className="min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap active:scale-[0.97] theme-btn-primary"
          >
            <SkipForward className="w-3.5 h-3.5" />
            <span>{phase === 'chatting' ? 'Next / Skip' : 'Find Next'}</span>
          </button>
        </div>
      </div>

      {/* Scrollable Message Feed */}
      <div
        ref={scrollContainerRef}
        className="flex-1 overflow-y-auto overflow-x-hidden px-3 sm:px-5 py-4 space-y-3"
        onScroll={() => {
          if (openPickerId) setOpenPickerId(null);
        }}
        onClick={() => {
          if (openPickerId) setOpenPickerId(null);
        }}
      >
        <div className="text-center py-2">
          <p className="text-xs" style={{ color: 'var(--text-secondary)' }}>
            {isFriendReconnect
              ? 'Reconnected with your saved MBSTU friend. Messages stay ephemeral.'
              : 'Connected with a random MBSTU student. Say hi in English or বাংলা!'}
          </p>
        </div>

        {messages.length === 0 && phase === 'chatting' && (
          <div className="max-w-md mx-auto pt-3 pb-2 space-y-3.5 animate-msg-enter">
            <div className="rounded-2xl border p-5 text-center space-y-3 theme-surface-card">
              <p
                className="text-xs sm:text-sm leading-relaxed"
                style={{ color: 'var(--text-primary)' }}
              >
                Not sure what to say first? Drop a fun MBSTU campus question for both of you.
              </p>
              <button
                type="button"
                onClick={handleIcebreakerClick}
                disabled={icebreakerCooldown > 0}
                className="min-h-[40px] px-4 py-2 rounded-xl border text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-all active:scale-[0.98] disabled:opacity-55 disabled:cursor-not-allowed hover:opacity-90"
                style={{
                  borderColor: 'var(--accent-border)',
                  backgroundColor: 'var(--accent-soft)',
                  color: 'var(--accent)',
                }}
              >
                <Sparkles className="w-4 h-4" />
                <span>
                  {icebreakerCooldown > 0
                    ? `Icebreaker (${icebreakerCooldown}s)`
                    : 'Send Icebreaker'}
                </span>
              </button>
            </div>

            <div>
              <p
                className="text-xs font-medium text-center mb-2"
                style={{ color: 'var(--text-secondary)' }}
              >
                Or tap a quick starter:
              </p>
              <div className="flex flex-col gap-2">
                {quickIcebreakers.map((item) => (
                  <button
                    key={item.en}
                    type="button"
                    onClick={() => onSendMessage(item.en)}
                    className="text-left px-4 py-2.5 rounded-xl border text-xs sm:text-sm active:scale-[0.99] theme-btn-outline"
                  >
                    {item.en}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {messages.map((msg) =>
          msg.type === 'icebreaker' || msg.sender === 'system' ? (
            <div
              key={msg.id}
              ref={(node) => registerMessageNode(msg.id, node)}
              className="flex justify-center py-1 animate-msg-enter"
            >
              <div
                className="max-w-[92%] sm:max-w-[78%] rounded-2xl border px-4 py-3 text-center theme-surface-card"
                style={{ borderColor: 'var(--accent-border)' }}
              >
                <div
                  className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider mb-1"
                  style={{ color: 'var(--accent)' }}
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Icebreaker</span>
                </div>
                <p
                  className="text-sm leading-relaxed break-words"
                  style={{ color: 'var(--text-primary)' }}
                >
                  {msg.text}
                </p>
                <span
                  className="block text-[10px] mt-1"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  {formatTime(msg.timestamp)}
                </span>
              </div>
            </div>
          ) : (
            <SwipeableMessageRow
              key={msg.id}
              msg={msg}
              phase={phase}
              clientId={clientId}
              isLastSeen={msg.id === lastSeenMessageId}
              isHighlighted={msg.id === highlightedMsgId}
              openPickerId={openPickerId}
              setOpenPickerId={setOpenPickerId}
              onToggleReaction={onToggleReaction}
              onSelectReply={handleSelectReply}
              onJumpToMessage={handleJumpToMessage}
              registerNode={registerMessageNode}
              scrollContainerRef={scrollContainerRef}
            />
          )
        )}

        {friendGate.partnerSaved && !friendGate.iSaved && phase === 'chatting' && (
          <div className="text-center py-1">
            <button
              type="button"
              onClick={openFriendDialog}
              className="text-xs font-medium hover:underline"
              style={{ color: 'var(--accent)' }}
            >
              Stranger saved your friend token — click Add Friend to save theirs locally too.
            </button>
          </div>
        )}

        {partnerTyping && phase === 'chatting' && (
          <div className="flex items-start animate-msg-enter" role="status" aria-live="polite">
            <div
              className="px-4 py-3 rounded-2xl rounded-bl-md border inline-flex items-center gap-1.5 theme-transition"
              style={{
                backgroundColor: 'var(--bubble-stranger)',
                borderColor: 'var(--bubble-stranger-border)',
                boxShadow: 'var(--shadow-bubble)',
              }}
            >
              <span
                className="typing-dot w-2 h-2 rounded-full"
                style={{ backgroundColor: 'var(--accent)' }}
              />
              <span
                className="typing-dot w-2 h-2 rounded-full"
                style={{ backgroundColor: 'var(--accent)', animationDelay: '0.2s' }}
              />
              <span
                className="typing-dot w-2 h-2 rounded-full"
                style={{ backgroundColor: 'var(--accent)', animationDelay: '0.4s' }}
              />
              <span className="sr-only">Stranger is typing...</span>
            </div>
          </div>
        )}

        {phase === 'ended' && (
          <div className="pt-2 pb-1 animate-msg-enter">
            <div
              role="status"
              aria-live="polite"
              className="max-w-sm mx-auto rounded-2xl border px-5 py-5 text-center space-y-3 theme-surface-card"
            >
              <div
                className="w-10 h-10 mx-auto rounded-xl flex items-center justify-center"
                style={{
                  backgroundColor: 'var(--surface-subtle)',
                  color: 'var(--text-secondary)',
                }}
              >
                <UserX className="w-4 h-4" />
              </div>
              <p
                className="text-sm font-medium"
                style={{ color: 'var(--text-primary)' }}
              >
                {describeEndReason(endReason)}
              </p>
              <button
                type="button"
                onClick={onSkipOrNext}
                className="w-full min-h-[44px] px-5 py-2.5 rounded-xl text-sm font-semibold inline-flex items-center justify-center gap-2 active:scale-[0.98] theme-btn-primary"
              >
                <SkipForward className="w-4 h-4" />
                <span>Find New Stranger</span>
              </button>
            </div>
          </div>
        )}

        <div ref={listEndRef} />
      </div>

      {/* Ended Bar OR Sleek Floating Message Composer */}
      {phase === 'ended' ? (
        <div className="px-3 sm:px-4 pb-3 sm:pb-4 pt-1">
          <div className="rounded-2xl border p-3 flex flex-wrap items-center justify-center gap-2 theme-surface-card">
            {messages.length > 0 && (
              <button
                type="button"
                onClick={handleExportPng}
                disabled={isExporting}
                className="min-h-[42px] px-4 py-2 rounded-xl border text-sm font-medium inline-flex items-center gap-2 active:scale-[0.98] theme-btn-outline"
              >
                <Camera className="w-4 h-4" />
                <span>{exportNotice || 'Save Chat PNG'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={onBackHome}
              className="min-h-[42px] px-4 py-2 rounded-xl border text-sm font-medium inline-flex items-center gap-2 active:scale-[0.98] theme-btn-outline"
              style={{ color: 'var(--text-secondary)' }}
            >
              <Home className="w-4 h-4" />
              <span>Home</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="px-3 sm:px-4 pb-3 sm:pb-4 pt-1">
          <div className="rounded-2xl border overflow-hidden theme-surface-card">
            {replyingTo && (
              <div
                className="px-4 pt-2.5 pb-2 flex items-center justify-between gap-2 border-b"
                style={{
                  backgroundColor: 'var(--surface-input)',
                  borderColor: 'var(--border-subtle)',
                }}
              >
                <div
                  className="min-w-0 flex-1 border-l-2 pl-2.5 py-0.5"
                  style={{ borderLeftColor: 'var(--accent)' }}
                >
                  <p
                    className="text-[11px] font-semibold leading-tight"
                    style={{ color: 'var(--accent)' }}
                  >
                    Replying to {replyingTo.sender === 'me' ? 'You' : 'Stranger'}
                  </p>
                  <p
                    className="text-xs truncate mt-0.5"
                    style={{ color: 'var(--text-secondary)' }}
                  >
                    {replyingTo.text}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setReplyingTo(null)}
                  className="min-h-[34px] min-w-[34px] rounded-xl flex items-center justify-center shrink-0 theme-btn-ghost"
                  aria-label="Cancel reply"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            <form onSubmit={handleSubmit} className="p-2 sm:p-2.5 flex items-end gap-2">
              <button
                type="button"
                onClick={handleIcebreakerClick}
                disabled={icebreakerCooldown > 0}
                className="min-h-[44px] px-3 rounded-xl border text-xs font-medium inline-flex items-center justify-center gap-1.5 transition-all active:scale-[0.96] disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap shrink-0 theme-btn-outline"
                style={{ color: 'var(--accent)' }}
                title="Send a random MBSTU campus icebreaker question"
                aria-label={
                  icebreakerCooldown > 0
                    ? `Icebreaker cooldown ${icebreakerCooldown} seconds`
                    : 'Send icebreaker question'
                }
              >
                <Sparkles className="w-4 h-4 shrink-0" />
                <span className="hidden sm:inline">
                  {icebreakerCooldown > 0 ? `${icebreakerCooldown}s` : 'Icebreaker'}
                </span>
              </button>

              <textarea
                ref={inputRef}
                value={draft}
                onChange={(e) => handleDraftChange(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleSubmit();
                  }
                }}
                placeholder="Message in English or বাংলা..."
                rows={1}
                maxLength={1000}
                className="flex-1 min-h-[44px] max-h-28 resize-none rounded-xl bg-transparent px-3 py-2.5 text-sm focus:outline-none theme-transition theme-placeholder"
                style={{ color: 'var(--text-primary)' }}
              />

              <button
                type="submit"
                disabled={!draft.trim()}
                className="min-h-[44px] min-w-[44px] px-4 rounded-xl font-semibold text-sm inline-flex items-center justify-center gap-1.5 disabled:opacity-35 disabled:cursor-not-allowed active:scale-[0.96] shrink-0 theme-btn-primary"
                aria-label="Send message"
              >
                <Send className="w-4 h-4" />
                <span className="hidden sm:inline">Send</span>
              </button>
            </form>
          </div>
        </div>
      )}

      {/* Add Friend Modal (10-Message Friend Gate) */}
      {showAddFriendModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Save friend reconnection token"
        >
          <form
            onSubmit={confirmSaveFriend}
            className="w-full max-w-sm rounded-2xl border p-6 space-y-4 theme-surface-elevated"
          >
            <div>
              <h3
                className="text-base font-semibold"
                style={{ color: 'var(--text-primary)' }}
              >
                Save Friend Locally
              </h3>
              <p
                className="text-xs mt-1 leading-relaxed"
                style={{ color: 'var(--text-secondary)' }}
              >
                You both passed 10 messages! Give this friend a nickname to store their
                reconnection token in your browser.
              </p>
            </div>

            <div>
              <label
                className="block text-xs font-medium mb-1.5"
                style={{ color: 'var(--text-primary)' }}
              >
                Nickname
              </label>
              <input
                type="text"
                value={friendAlias}
                onChange={(e) => setFriendAlias(e.target.value)}
                maxLength={40}
                autoFocus
                className="w-full min-h-[44px] px-3 py-2 rounded-xl border text-sm theme-input"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowAddFriendModal(false)}
                className="min-h-[44px] px-4 py-2 rounded-xl text-sm font-medium theme-btn-ghost"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="min-h-[44px] px-4 py-2 rounded-xl text-sm font-semibold theme-btn-primary"
              >
                Save Token
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Report Confirmation Modal */}
      {showReportModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="report-modal-title"
          onClick={() => setShowReportModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl border p-6 space-y-4 theme-surface-elevated"
          >
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-rose-500/12 border border-rose-400/30 text-rose-500 dark:text-rose-300 flex items-center justify-center shrink-0">
                <Flag className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h3
                  id="report-modal-title"
                  className="text-base font-semibold leading-snug"
                  style={{ color: 'var(--text-primary)' }}
                >
                  Report this stranger for abusive behavior or spam?
                </h3>
                <p
                  className="text-xs mt-1.5 leading-relaxed"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  You will be skipped to a new match immediately. No chat messages or
                  screenshots are stored.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowReportModal(false)}
                className="min-h-[42px] px-4 py-2 rounded-xl border text-sm font-medium theme-btn-outline"
                style={{ color: 'var(--text-secondary)' }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowReportModal(false);
                  onReport();
                }}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 dark:bg-rose-500 dark:hover:bg-rose-400 text-white dark:text-[#0D1117] text-sm font-semibold transition-colors"
              >
                Report &amp; Skip
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Off-screen PNG Snapshot Container (styled purely with hex CSS for html2canvas) */}
      <div
        aria-hidden="true"
        className="fixed -left-[9999px] top-0 pointer-events-none select-none"
      >
        <div ref={exportRef} className="png-export-shell">
          <div className="png-export-header">
            <div className="png-export-brand">MBSTU Strangers</div>
            <div className="png-export-meta">
              {partnerFaculty} · {new Date().toLocaleDateString()}
            </div>
          </div>

          <div className="png-export-messages">
            {messages.map((msg) => {
              if (msg.type === 'icebreaker' || msg.sender === 'system') {
                return (
                  <div key={`exp-${msg.id}`} className="png-export-row is-icebreaker">
                    <div className="png-export-icebreaker">
                      <div className="png-export-icebreaker-label">Icebreaker</div>
                      <div>{msg.text}</div>
                    </div>
                  </div>
                );
              }

              const isMe = msg.sender === 'me';
              const emojis = Array.from(
                new Set(Object.values(msg.reactions || {}).flat())
              );
              return (
                <div
                  key={`exp-${msg.id}`}
                  className={`png-export-row ${isMe ? 'is-me' : 'is-stranger'}`}
                >
                  <div
                    className={`png-export-bubble ${isMe ? 'is-me' : 'is-stranger'}`}
                  >
                    {msg.replyTo && (
                      <div className="png-export-quote">
                        <div className="png-export-quote-sender">
                          {msg.replyTo.sender === 'me' ? 'You' : 'Stranger'}
                        </div>
                        <div>{msg.replyTo.text}</div>
                      </div>
                    )}
                    <div>{msg.text}</div>
                  </div>
                  {emojis.length > 0 && (
                    <div className="png-export-reactions">
                      {emojis.map((em) => (
                        <span key={em}>{em}</span>
                      ))}
                    </div>
                  )}
                  <div className="png-export-time">
                    {isMe ? 'You' : 'Stranger'} · {formatTime(msg.timestamp)}
                  </div>
                </div>
              );
            })}
          </div>

          <div className="png-export-footer">
            <span className="png-export-watermark">MBSTU Strangers</span>
          </div>
        </div>
      </div>
    </div>
  );
}
