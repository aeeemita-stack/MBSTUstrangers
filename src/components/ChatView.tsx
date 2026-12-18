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
import { exportChatSnapshotAsPng } from '../utils/friendsStorage';
import { triggerHaptic } from '../utils/haptics';

interface ChatViewProps {
  phase: Extract<ChatPhase, 'chatting' | 'ended'>;
  theme: 'light' | 'dark';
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
      className={`relative touch-pan-y rounded-2xl transition-colors duration-300 ${
        isHighlighted
          ? 'ring-2 ring-teal-500/70 bg-teal-50/60 dark:bg-teal-950/35 px-2 py-1 -mx-2'
          : ''
      }`}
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
            className={`w-8 h-8 rounded-full flex items-center justify-center border transition-colors ${
              thresholdMet
                ? 'bg-teal-700 dark:bg-teal-500 text-white dark:text-slate-950 border-teal-700 dark:border-teal-500'
                : 'bg-teal-50 dark:bg-teal-950/70 text-teal-700 dark:text-teal-400 border-teal-200 dark:border-teal-800'
            }`}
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
                className={`absolute z-30 flex items-center gap-0.5 px-1.5 py-1 rounded-full border border-slate-200/85 dark:border-teal-400/25 bg-white/92 dark:bg-[#0f201e]/92 backdrop-blur-md shadow-xl animate-count-pop ${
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
                      className="min-h-[38px] min-w-[38px] rounded-full hover:bg-slate-100/90 dark:hover:bg-teal-500/20 text-lg flex items-center justify-center transition-transform hover:scale-110 active:scale-95"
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
              className={`px-3.5 py-2.5 rounded-2xl text-sm leading-relaxed break-words whitespace-pre-wrap select-none [-webkit-touch-callout:none] transition-transform duration-150 ${
                openPickerId === msg.id ? 'scale-[0.985] ring-2 ring-teal-400/45' : ''
              } ${
                isMe
                  ? 'bg-teal-700 dark:bg-teal-500 text-white dark:text-slate-950 rounded-br-xs'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-bl-xs'
              }`}
            >
              {msg.replyTo && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onJumpToMessage(msg.replyTo!.id);
                  }}
                  className={`w-full text-left mb-1.5 px-2.5 py-1.5 rounded-lg border-l-2 transition-colors block ${
                    isMe
                      ? 'bg-black/15 hover:bg-black/25 border-teal-200 dark:border-teal-950 text-white/95 dark:text-slate-950'
                      : 'bg-slate-200/75 hover:bg-slate-200 dark:bg-slate-700/70 dark:hover:bg-slate-700 border-teal-600 dark:border-teal-400 text-slate-800 dark:text-slate-100'
                  }`}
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
                className="min-h-[34px] min-w-[34px] rounded-full text-slate-400 hover:text-teal-700 dark:hover:text-teal-400 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity"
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
          className={`mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-400 dark:text-slate-500 ${
            isMe ? 'justify-end' : 'justify-start'
          }`}
        >
          {Array.from(reactionCounts.entries()).map(([emoji, info]) => (
            <button
              key={emoji}
              type="button"
              disabled={phase !== 'chatting'}
              onClick={() => onToggleReaction(msg.id, emoji)}
              className={`px-1.5 py-0.5 rounded-md border text-xs inline-flex items-center gap-1 transition-colors ${
                info.mine
                  ? 'border-teal-600/50 bg-teal-50 dark:bg-teal-950/60 text-teal-800 dark:text-teal-300'
                  : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300'
              }`}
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
                  <CheckCheck className="w-3.5 h-3.5 text-sky-500 dark:text-sky-400" />
                  {isLastSeen && (
                    <span className="text-sky-600 dark:text-sky-400 font-medium">Seen</span>
                  )}
                </>
              ) : msg.status === 'delivered' ? (
                <CheckCheck className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500" />
              ) : (
                <Check className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500" />
              )}
            </span>
          )}
          {msg.masked && (
            <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400">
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
  theme,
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
      await exportChatSnapshotAsPng(exportRef.current, theme === 'dark');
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
    <div className="flex-1 flex flex-col max-w-4xl w-full mx-auto min-h-0 bg-white dark:bg-[#0f1722] sm:border-x border-slate-200 dark:border-slate-800">
      {/* Compact Chat Action & Friend Gate Bar */}
      <div className="px-3 sm:px-5 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-[#131c26]/95 flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
          <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
            {isFriendReconnect ? 'Saved Friend' : `Stranger · ${partnerFaculty}`}
          </span>
          <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
            ·
          </span>

          {friendGate.unlocked ? (
            friendGate.iSaved ? (
              <span className="inline-flex items-center gap-1 font-medium text-teal-700 dark:text-teal-400">
                <Check className="w-3.5 h-3.5" />
                <span>Friend saved</span>
              </span>
            ) : (
              <button
                type="button"
                onClick={openFriendDialog}
                className="min-h-[36px] px-2.5 py-1 rounded-lg bg-teal-700 hover:bg-teal-800 dark:bg-teal-500 dark:hover:bg-teal-400 text-white dark:text-slate-950 font-semibold inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>Add Friend</span>
              </button>
            )
          ) : (
            <span
              className="text-slate-500 dark:text-slate-400 font-mono-num"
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
            className="min-h-[40px] px-2.5 sm:px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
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
              className="min-h-[40px] min-w-[40px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-500 dark:text-slate-400 hover:border-rose-300 dark:hover:border-rose-800/80 hover:bg-rose-50 dark:hover:bg-rose-950/40 hover:text-rose-600 dark:hover:text-rose-400 inline-flex items-center justify-center transition-colors shrink-0"
              aria-label="Report stranger"
              title="Report stranger"
            >
              <Flag className="w-4 h-4" />
            </button>
          )}

          <button
            type="button"
            onClick={onSkipOrNext}
            className="min-h-[40px] px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-white text-white dark:text-slate-950 text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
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
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {isFriendReconnect
              ? 'Reconnected with your saved MBSTU friend. Messages stay ephemeral.'
              : 'Connected with a random MBSTU student. Say hi in English or বাংলা!'}
          </p>
        </div>

        {messages.length === 0 && phase === 'chatting' && (
          <div className="max-w-md mx-auto pt-3 pb-2 space-y-3">
            <div className="rounded-2xl border border-teal-200/80 dark:border-teal-500/25 bg-teal-50/75 dark:bg-[#0f201e]/80 backdrop-blur-md p-4 text-center space-y-3">
              <p className="text-xs sm:text-sm text-slate-700 dark:text-teal-50/90 leading-relaxed">
                Not sure what to say first? Drop a fun MBSTU campus question for both of you.
              </p>
              <button
                type="button"
                onClick={handleIcebreakerClick}
                disabled={icebreakerCooldown > 0}
                className="min-h-[40px] px-4 py-2 rounded-xl border border-teal-300/80 dark:border-teal-400/35 bg-white/90 dark:bg-teal-500/15 hover:bg-teal-100/80 dark:hover:bg-teal-500/25 text-teal-800 dark:text-teal-200 text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-55 disabled:cursor-not-allowed"
              >
                <Sparkles className="w-4 h-4 text-teal-600 dark:text-teal-300" />
                <span>
                  {icebreakerCooldown > 0
                    ? `Icebreaker (${icebreakerCooldown}s)`
                    : 'Send Icebreaker'}
                </span>
              </button>
            </div>

            <div>
              <p className="text-xs font-medium text-center text-slate-500 dark:text-slate-400 mb-2">
                Or tap a quick starter:
              </p>
              <div className="flex flex-col gap-2">
                {quickIcebreakers.map((item) => (
                  <button
                    key={item.en}
                    type="button"
                    onClick={() => onSendMessage(item.en)}
                    className="text-left px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 hover:border-teal-600 dark:hover:border-teal-500 text-xs sm:text-sm text-slate-700 dark:text-slate-200 transition-colors"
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
              className="flex justify-center py-1"
            >
              <div className="max-w-[92%] sm:max-w-[78%] rounded-2xl border border-teal-200/80 dark:border-teal-400/25 bg-teal-50/85 dark:bg-[#0f2421]/85 backdrop-blur-md px-4 py-3 text-center shadow-xs">
                <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-teal-700 dark:text-teal-300 mb-1">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Icebreaker</span>
                </div>
                <p className="text-sm leading-relaxed text-teal-950 dark:text-teal-50 break-words">
                  {msg.text}
                </p>
                <span className="block text-[10px] text-teal-700/70 dark:text-teal-300/65 mt-1">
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
              className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline"
            >
              Stranger saved your friend token — click Add Friend to save theirs locally too.
            </button>
          </div>
        )}

        {partnerTyping && phase === 'chatting' && (
          <div className="flex items-start">
            <div className="px-3.5 py-2 rounded-2xl rounded-bl-xs bg-slate-100 dark:bg-slate-800 text-xs text-slate-500 dark:text-slate-400">
              Stranger is typing...
            </div>
          </div>
        )}

        {phase === 'ended' && (
          <div className="pt-2 pb-1">
            <div
              role="status"
              aria-live="polite"
              className="max-w-sm mx-auto rounded-2xl border border-slate-200 dark:border-slate-700/80 bg-slate-50/95 dark:bg-[#131c26]/95 px-5 py-4 text-center space-y-3 shadow-xs"
            >
              <div className="w-9 h-9 mx-auto rounded-xl bg-slate-200/70 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center">
                <UserX className="w-4 h-4" />
              </div>
              <p className="text-sm font-medium text-slate-800 dark:text-slate-100">
                {describeEndReason(endReason)}
              </p>
              <button
                type="button"
                onClick={onSkipOrNext}
                className="w-full min-h-[44px] px-5 py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-500 dark:hover:bg-teal-400 text-white dark:text-slate-950 text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors"
              >
                <SkipForward className="w-4 h-4" />
                <span>Find New Stranger</span>
              </button>
            </div>
          </div>
        )}

        <div ref={listEndRef} />
      </div>

      {/* Ended Bar OR Reply Preview + Message Composer */}
      {phase === 'ended' ? (
        <div className="p-3 sm:p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#131c26]">
          <div className="flex flex-wrap items-center justify-center gap-2">
            {messages.length > 0 && (
              <button
                type="button"
                onClick={handleExportPng}
                disabled={isExporting}
                className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-2 transition-colors"
              >
                <Camera className="w-4 h-4" />
                <span>{exportNotice || 'Save Chat PNG'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={onBackHome}
              className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-2 transition-colors"
            >
              <Home className="w-4 h-4" />
              <span>Home</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0f1722]">
          <div className="px-3 sm:px-4 pt-2 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={handleIcebreakerClick}
              disabled={icebreakerCooldown > 0}
              className="min-h-[32px] px-3 py-1 rounded-full border border-teal-200/85 dark:border-teal-400/25 bg-teal-50/80 dark:bg-[#0f201e]/85 backdrop-blur-md hover:bg-teal-100/80 dark:hover:bg-teal-950/75 text-xs font-medium text-teal-800 dark:text-teal-200 inline-flex items-center gap-1.5 transition-colors disabled:opacity-55 disabled:cursor-not-allowed whitespace-nowrap"
              title="Send a random MBSTU campus icebreaker question"
            >
              <Sparkles className="w-3.5 h-3.5 text-teal-600 dark:text-teal-300" />
              <span>
                {icebreakerCooldown > 0
                  ? `Icebreaker (${icebreakerCooldown}s)`
                  : 'Icebreaker'}
              </span>
            </button>
          </div>

          {replyingTo && (
            <div className="px-3 sm:px-4 pt-2.5 pb-1 flex items-center justify-between gap-2 bg-slate-50/80 dark:bg-slate-900/50 border-b border-slate-100 dark:border-slate-800/80">
              <div className="min-w-0 flex-1 border-l-2 border-teal-600 dark:border-teal-400 pl-2.5 py-0.5">
                <p className="text-[11px] font-semibold text-teal-700 dark:text-teal-400 leading-tight">
                  Replying to {replyingTo.sender === 'me' ? 'You' : 'Stranger'}
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-300 truncate mt-0.5">
                  {replyingTo.text}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReplyingTo(null)}
                className="min-h-[36px] min-w-[36px] rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 flex items-center justify-center shrink-0 transition-colors"
                aria-label="Cancel reply"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          )}

          <form onSubmit={handleSubmit} className="p-3 sm:p-4 flex items-end gap-2">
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
              className="flex-1 min-h-[44px] max-h-28 resize-none rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600"
            />
            <button
              type="submit"
              disabled={!draft.trim()}
              className="min-h-[44px] min-w-[44px] px-4 rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-500 dark:hover:bg-teal-400 text-white dark:text-slate-950 font-semibold text-sm inline-flex items-center justify-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed transition-colors shrink-0"
              aria-label="Send message"
            >
              <Send className="w-4 h-4" />
              <span className="hidden sm:inline">Send</span>
            </button>
          </form>
        </div>
      )}

      {/* Add Friend Modal (10-Message Friend Gate) */}
      {showAddFriendModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Save friend reconnection token"
        >
          <form
            onSubmit={confirmSaveFriend}
            className="w-full max-w-sm rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131c26] p-6 shadow-xl space-y-4"
          >
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Save Friend Locally
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                You both passed 10 messages! Give this friend a nickname to store their
                reconnection token in your browser.
              </p>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Nickname
              </label>
              <input
                type="text"
                value={friendAlias}
                onChange={(e) => setFriendAlias(e.target.value)}
                maxLength={40}
                autoFocus
                className="w-full min-h-[44px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowAddFriendModal(false)}
                className="min-h-[44px] px-4 py-2 rounded-xl text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="min-h-[44px] px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-500 dark:hover:bg-teal-400 text-white dark:text-slate-950 text-sm font-semibold"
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
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/45 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="report-modal-title"
          onClick={() => setShowReportModal(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl border border-slate-200/80 dark:border-slate-700/70 bg-white/85 dark:bg-slate-900/80 backdrop-blur-md p-6 shadow-xl space-y-4"
          >
            <div className="flex items-start gap-3">
              <div className="w-9 h-9 rounded-xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200/80 dark:border-rose-900/60 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                <Flag className="w-4 h-4" />
              </div>
              <div className="min-w-0">
                <h3
                  id="report-modal-title"
                  className="text-base font-semibold text-slate-900 dark:text-slate-100 leading-snug"
                >
                  Report this stranger for abusive behavior or spam?
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5 leading-relaxed">
                  You will be skipped to a new match immediately. No chat messages or
                  screenshots are stored.
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() => setShowReportModal(false)}
                className="min-h-[42px] px-4 py-2 rounded-xl border border-slate-200/80 dark:border-slate-700/70 text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100/80 dark:hover:bg-slate-800/80 transition-colors"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowReportModal(false);
                  onReport();
                }}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 dark:bg-rose-500 dark:hover:bg-rose-400 text-white dark:text-slate-950 text-sm font-semibold transition-colors"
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
        <div
          ref={exportRef}
          className={`png-export-shell ${theme === 'dark' ? 'is-dark' : ''}`}
        >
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
