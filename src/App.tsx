import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, RefreshCw, WifiOff } from 'lucide-react';
import { io, type Socket } from 'socket.io-client';
import { ChatView } from './components/ChatView';
import { Footer } from './components/Footer';
import { FriendsDrawer } from './components/FriendsDrawer';
import { Header } from './components/Header';
import { LandingView } from './components/LandingView';
import { WaitingView } from './components/WaitingView';
import type {
  ChatMessage,
  ChatPhase,
  ChatTimeoutPayload,
  EndReason,
  FacultyTag,
  FriendGateState,
  FriendReconnectInvite,
  MatchFoundPayload,
  ReactionEmoji,
  ReplyContext,
  ReportConfirmedPayload,
  SavedFriend,
  ServerMessagePayload,
} from './types/chat';
import {
  getOrCreateClientId,
  loadSavedFriends,
  loadSoundPreference,
  removeFriendFromStorage,
  renameFriendInStorage,
  saveFriendToStorage,
  saveSoundPreference,
} from './utils/friendsStorage';
import { clearTabAlert, playMessageSound, triggerTabAlert } from './utils/sound';
import { triggerHaptic } from './utils/haptics';

const INITIAL_FRIEND_GATE: FriendGateState = {
  myCount: 0,
  partnerCount: 0,
  unlocked: false,
  pairToken: null,
  partnerSaved: false,
  iSaved: false,
};

export default function App() {
  const clientId = useMemo(() => getOrCreateClientId(), []);
  const sessionId = useMemo(
    () =>
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
    []
  );

  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => loadSoundPreference());
  const [isConnected, setIsConnected] = useState(false);
  const [hasConnectedOnce, setHasConnectedOnce] = useState(false);
  const [isSlowColdStart, setIsSlowColdStart] = useState(false);
  const [coldStartDismissed, setColdStartDismissed] = useState(false);
  const [reconnectFailed, setReconnectFailed] = useState(false);
  const [onlineCount, setOnlineCount] = useState(0);
  const [authStatus, setAuthStatus] = useState<'checking' | 'unverified' | 'verified'>(
    'checking'
  );
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [emailConfigured, setEmailConfigured] = useState(true);

  const [phase, setPhase] = useState<ChatPhase>('landing');
  const selectedFaculty: FacultyTag = 'Any';
  const [partnerFaculty, setPartnerFaculty] = useState<FacultyTag>('Any');
  const [isFriendReconnect, setIsFriendReconnect] = useState(false);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [partnerTyping, setPartnerTyping] = useState(false);
  const [endReason, setEndReason] = useState<EndReason | null>(null);
  const [friendGate, setFriendGate] = useState<FriendGateState>(INITIAL_FRIEND_GATE);

  const [savedFriends, setSavedFriends] = useState<SavedFriend[]>(() => loadSavedFriends());
  const [onlineFriendTokens, setOnlineFriendTokens] = useState<Set<string>>(new Set());
  const [friendsDrawerOpen, setFriendsDrawerOpen] = useState(false);
  const [reconnectTarget, setReconnectTarget] = useState<SavedFriend | null>(null);
  const [incomingInvite, setIncomingInvite] = useState<FriendReconnectInvite | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [timeoutInfo, setTimeoutInfo] = useState<ChatTimeoutPayload | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const socketRef = useRef<Socket | null>(null);
  const soundEnabledRef = useRef(soundEnabled);
  const selectedFacultyRef = useRef(selectedFaculty);
  const phaseRef = useRef<ChatPhase>(phase);
  const timeoutInfoRef = useRef<ChatTimeoutPayload | null>(timeoutInfo);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((message: string) => {
    setToastMessage(message);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      setToastMessage(null);
    }, 3600);
  }, []);

  useEffect(() => {
    timeoutInfoRef.current = timeoutInfo;
  }, [timeoutInfo]);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

  useEffect(() => {
    let active = true;
    const checkStatus = async () => {
      try {
        const res = await fetch('/api/auth/status', {
          credentials: 'same-origin',
          cache: 'no-store',
        });
        const data = (await res.json().catch(() => ({}))) as {
          verified?: boolean;
          emailConfigured?: boolean;
          online?: number;
        };
        if (!active) return;
        if (typeof data.emailConfigured === 'boolean') {
          setEmailConfigured(data.emailConfigured);
        }
        if (typeof data.online === 'number' && Number.isFinite(data.online)) {
          setOnlineCount(data.online);
        }
        setAuthStatus(data.verified ? 'verified' : 'unverified');
      } catch {
        if (!active) return;
        setAuthStatus('unverified');
      }
    };
    void checkStatus();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (authStatus !== 'verified' || hasConnectedOnce || isConnected) {
      setIsSlowColdStart(false);
      return;
    }
    const timer = setTimeout(() => {
      setIsSlowColdStart(true);
    }, 4000);
    return () => clearTimeout(timer);
  }, [authStatus, hasConnectedOnce, isConnected]);

  useEffect(() => {
    if (!hasConnectedOnce) return;
    const fadeTimer = setTimeout(() => {
      setColdStartDismissed(true);
    }, 500);
    return () => clearTimeout(fadeTimer);
  }, [hasConnectedOnce]);

  useEffect(() => {
    if (!timeoutInfo) return;
    const syncRemaining = () => {
      const msLeft = timeoutInfo.expiresAt - Date.now();
      if (msLeft <= 0) {
        setTimeoutInfo(null);
        return;
      }
      const nextMinutes = Math.max(1, Math.ceil(msLeft / 60_000));
      setTimeoutInfo((prev) => {
        if (!prev || prev.remainingMinutes === nextMinutes) return prev;
        return { ...prev, remainingMinutes: nextMinutes };
      });
    };
    syncRemaining();
    const timer = setInterval(syncRemaining, 15_000);
    return () => clearInterval(timer);
  }, [timeoutInfo?.expiresAt]);

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);

  useEffect(() => {
    selectedFacultyRef.current = selectedFaculty;
  }, [selectedFaculty]);

  useEffect(() => {
    const syncOnVisible = () => {
      if (document.visibilityState === 'visible') {
        clearTabAlert();
        if (socketRef.current?.connected) {
          socketRef.current.emit('get_online_count');
        }
        if (phaseRef.current === 'chatting') {
          socketRef.current?.emit('mark_seen', {});
        }
      }
    };
    document.addEventListener('visibilitychange', syncOnVisible);
    window.addEventListener('focus', syncOnVisible);
    return () => {
      document.removeEventListener('visibilitychange', syncOnVisible);
      window.removeEventListener('focus', syncOnVisible);
      clearTabAlert();
    };
  }, []);

  useEffect(() => {
    if (authStatus !== 'verified') {
      socketRef.current = null;
      setIsConnected(false);
      return;
    }

    const socket = io({
      transports: ['websocket', 'polling'],
      withCredentials: true,
      auth: authToken ? { sessionId, token: authToken } : { sessionId },
      reconnection: true,
      reconnectionAttempts: 10,
      reconnectionDelay: 1000,
    });
    socketRef.current = socket;

    socket.on('connect', () => {
      setIsConnected(true);
      setHasConnectedOnce(true);
      setIsSlowColdStart(false);
      setReconnectFailed(false);
      const currentFriends = loadSavedFriends();
      socket.emit('client:hello', {
        clientId,
        savedTokens: currentFriends.map((f) => f.token),
      });
      socket.emit('get_online_count');
    });

    socket.on('disconnect', () => {
      setIsConnected(false);
    });

    socket.on('connect_error', (err) => {
      if (err?.message === 'AUTH_REQUIRED') {
        setAuthToken(null);
        setAuthStatus('unverified');
        setIsConnected(false);
        setPhase('landing');
        socket.disconnect();
      }
    });

    socket.on('auth:required', () => {
      setAuthToken(null);
      setAuthStatus('unverified');
      setIsConnected(false);
      setPhase('landing');
      socket.disconnect();
    });

    socket.io.on('reconnect_failed', () => {
      setReconnectFailed(true);
    });

    socket.io.on('reconnect_attempt', () => {
      setReconnectFailed(false);
    });

    socket.on('online_count', (count: number) => {
      if (typeof count === 'number' && Number.isFinite(count)) {
        setOnlineCount(count);
      }
    });

    socket.on('friends:online_tokens', (payload: { tokens: string[] }) => {
      if (Array.isArray(payload?.tokens)) {
        setOnlineFriendTokens(new Set(payload.tokens));
      }
    });

    socket.on('queue:waiting', () => {
      setPhase('waiting');
      setEndReason(null);
    });

    socket.on('queue:left', () => {
      setReconnectTarget(null);
      setPhase('landing');
    });

    socket.on('match:found', (payload: MatchFoundPayload) => {
      setMessages([]);
      setPartnerTyping(false);
      setEndReason(null);
      setFriendGate(INITIAL_FRIEND_GATE);
      setReconnectTarget(null);
      setIncomingInvite(null);
      setPartnerFaculty(payload.partnerFaculty || 'Any');
      setIsFriendReconnect(Boolean(payload.isFriendReconnect));
      setPhase('chatting');

      if (soundEnabledRef.current) {
        playMessageSound('match');
      }
      triggerHaptic([30, 40, 30]);
      triggerTabAlert('Matched!');
    });

    socket.on(
      'chat:message',
      (payload: ServerMessagePayload & { sender: 'me' | 'stranger' | 'system' }) => {
        setMessages((prev) => {
          if (payload.sender === 'me' && payload.tempId) {
            const tempIdx = prev.findIndex((m) => m.id === payload.tempId);
            if (tempIdx !== -1) {
              const next = [...prev];
              const existing = next[tempIdx];
              next[tempIdx] = {
                ...existing,
                id: payload.id,
                text: payload.text,
                timestamp: payload.timestamp,
                masked: payload.masked,
                type: payload.type ?? existing.type,
                replyTo: payload.replyTo ?? existing.replyTo,
                status:
                  existing.status === 'seen' || existing.status === 'delivered'
                    ? existing.status
                    : payload.status || 'sent',
              };
              return next;
            }
          }

          if (prev.some((m) => m.id === payload.id)) return prev;
          return [
            ...prev,
            {
              id: payload.id,
              sender: payload.sender,
              type: payload.type,
              text: payload.text,
              timestamp: payload.timestamp,
              status:
                payload.sender === 'system'
                  ? undefined
                  : payload.status || (payload.sender === 'me' ? 'sent' : 'delivered'),
              masked: payload.masked,
              replyTo: payload.replyTo,
              reactions: payload.reactions || {},
            },
          ];
        });

        if (payload.sender === 'stranger') {
          setPartnerTyping(false);
          if (soundEnabledRef.current) {
            playMessageSound('message');
          }
          if (phaseRef.current === 'chatting') {
            triggerHaptic(20);
          }
          triggerTabAlert('New message');
          if (document.visibilityState === 'visible') {
            socket.emit('mark_seen', { messageIds: [payload.id] });
          }
        }
      }
    );

    socket.on(
      'message_delivered',
      (payload: { messageId?: string; tempId?: string }) => {
        setMessages((prev) =>
          prev.map((m) => {
            if (
              m.sender === 'me' &&
              (m.id === payload.messageId || (payload.tempId && m.id === payload.tempId))
            ) {
              return m.status === 'seen' ? m : { ...m, status: 'delivered' };
            }
            return m;
          })
        );
      }
    );

    socket.on('messages_seen', (payload: { messageIds?: string[] }) => {
      if (!Array.isArray(payload?.messageIds) || payload.messageIds.length === 0) return;
      const seenSet = new Set(payload.messageIds);
      setMessages((prev) =>
        prev.map((m) =>
          m.sender === 'me' && seenSet.has(m.id) ? { ...m, status: 'seen' } : m
        )
      );
    });

    socket.on('chat:typing', (payload: { isTyping: boolean }) => {
      setPartnerTyping(Boolean(payload?.isTyping));
    });

    socket.on(
      'chat:reaction_update',
      (payload: { messageId: string; reactions: Record<string, ReactionEmoji[]> }) => {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === payload.messageId ? { ...m, reactions: payload.reactions || {} } : m
          )
        );
      }
    );

    socket.on('friend:gate_update', (payload: FriendGateState) => {
      setFriendGate(payload);
    });

    socket.on('friend:reconnect_waiting', (payload: { friendOnline: boolean }) => {
      setPhase('waiting');
      if (!payload.friendOnline) {
        setStatusNotice(
          'Your friend is not currently active on the home screen — waiting in case they open MBSTU Strangers.'
        );
      }
    });

    socket.on('friend:reconnect_invite', (payload: FriendReconnectInvite) => {
      setIncomingInvite(payload);
      if (soundEnabledRef.current) {
        playMessageSound('match');
      }
      triggerTabAlert('Friend ping');
    });

    socket.on('friend:reconnect_expired', () => {
      setIncomingInvite(null);
      setStatusNotice('That friend reconnect request expired.');
      setTimeout(() => setStatusNotice(null), 3000);
    });

    socket.on('chat:ended', (payload: { reason: EndReason }) => {
      setPartnerTyping(false);
      const reason = payload?.reason || 'partner_left';
      setEndReason(reason);
      if (reason === 'partner_left' && phaseRef.current === 'chatting') {
        triggerHaptic([40, 30, 40]);
      }
      setPhase((current) => (current === 'chatting' ? 'ended' : current));
    });

    socket.on('chat_timeout', (payload: ChatTimeoutPayload) => {
      const remainingMinutes =
        typeof payload?.remainingMinutes === 'number' && payload.remainingMinutes > 0
          ? payload.remainingMinutes
          : 30;
      const expiresAt =
        typeof payload?.expiresAt === 'number' && payload.expiresAt > Date.now()
          ? payload.expiresAt
          : Date.now() + remainingMinutes * 60_000;
      const message =
        payload?.message ||
        'You have been temporarily restricted for 30 minutes due to multiple reports.';

      setPartnerTyping(false);
      setReconnectTarget(null);
      setIncomingInvite(null);
      setStatusNotice(null);
      setTimeoutInfo({ message, remainingMinutes, expiresAt });
      setEndReason('restricted');
      if (phaseRef.current === 'chatting' || phaseRef.current === 'waiting') {
        showToast(message);
      }
      setPhase('landing');
    });

    socket.on('report_confirmed', (payload: ReportConfirmedPayload) => {
      const message = payload?.message || 'Stranger reported. Finding someone new...';
      showToast(message);
      if (!timeoutInfoRef.current || timeoutInfoRef.current.expiresAt <= Date.now()) {
        setPartnerTyping(false);
        setReconnectTarget(null);
        setStatusNotice(null);
        socket.emit('queue:join', {
          faculty: selectedFacultyRef.current,
          clientId,
        });
      }
    });

    return () => {
      socket.disconnect();
    };
  }, [authStatus, authToken, clientId, sessionId, showToast]);

  const syncSavedTokensToServer = useCallback((friends: SavedFriend[]) => {
    socketRef.current?.emit('friends:register', {
      savedTokens: friends.map((f) => f.token),
    });
  }, []);

  const handleStartChat = () => {
    if (authStatus !== 'verified') return;
    if (timeoutInfo && timeoutInfo.expiresAt > Date.now()) return;
    setStatusNotice(null);
    setReconnectTarget(null);
    socketRef.current?.emit('queue:join', {
      faculty: selectedFaculty,
      clientId,
    });
  };

  const handleCancelWaiting = () => {
    if (reconnectTarget) {
      socketRef.current?.emit('friend:cancel_reconnect', {
        token: reconnectTarget.token,
      });
      setReconnectTarget(null);
      setStatusNotice(null);
      setPhase('landing');
      return;
    }
    socketRef.current?.emit('queue:leave');
  };

  const handleSendMessage = (text: string, replyTo?: ReplyContext) => {
    const tempId =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;

    setMessages((prev) => [
      ...prev,
      {
        id: tempId,
        sender: 'me',
        text,
        timestamp: Date.now(),
        status: 'sent',
        replyTo,
        reactions: {},
      },
    ]);

    socketRef.current?.emit('chat:message', { text, tempId, replyTo });
    triggerHaptic(15);
  };

  const handleTypingChange = (isTyping: boolean) => {
    socketRef.current?.emit('chat:typing', { isTyping });
  };

  const handleToggleReaction = (messageId: string, emoji: ReactionEmoji) => {
    socketRef.current?.emit('chat:reaction', { messageId, emoji });
  };

  const handleSendIcebreaker = () => {
    triggerHaptic(25);
    socketRef.current?.emit('chat:icebreaker');
  };

  const handleSaveFriend = (alias: string) => {
    if (!friendGate.unlocked || !friendGate.pairToken) return;
    const saved: SavedFriend = {
      token: friendGate.pairToken,
      alias,
      faculty: partnerFaculty,
      addedAt: Date.now(),
    };
    const updated = saveFriendToStorage(saved);
    setSavedFriends(updated);
    socketRef.current?.emit('friend:save');
    syncSavedTokensToServer(updated);
  };

  const handleSkipOrNext = () => {
    if (timeoutInfo && timeoutInfo.expiresAt > Date.now()) {
      setPhase('landing');
      return;
    }
    setStatusNotice(null);
    setReconnectTarget(null);
    if (phase === 'chatting') {
      triggerHaptic(25);
      socketRef.current?.emit('chat:skip');
    }
    socketRef.current?.emit('queue:join', {
      faculty: selectedFacultyRef.current,
      clientId,
    });
  };

  const handleReport = () => {
    triggerHaptic([40, 30, 40]);
    socketRef.current?.emit('report_stranger');
  };

  const handleReconnectFriend = (friend: SavedFriend) => {
    if (authStatus !== 'verified') return;
    if (timeoutInfo && timeoutInfo.expiresAt > Date.now()) return;
    setStatusNotice(null);
    setReconnectTarget(friend);
    socketRef.current?.emit('friend:reconnect', {
      token: friend.token,
      faculty: selectedFaculty,
    });
  };

  const handleAcceptInvite = () => {
    if (!incomingInvite) return;
    if (authStatus !== 'verified') return;
    if (timeoutInfo && timeoutInfo.expiresAt > Date.now()) {
      setIncomingInvite(null);
      return;
    }
    socketRef.current?.emit('friend:accept_reconnect', {
      token: incomingInvite.token,
      faculty: selectedFaculty,
    });
    setIncomingInvite(null);
  };

  const handleRenameFriend = (token: string, alias: string) => {
    setSavedFriends(renameFriendInStorage(token, alias));
  };

  const handleRemoveFriend = (token: string) => {
    const updated = removeFriendFromStorage(token);
    setSavedFriends(updated);
    syncSavedTokensToServer(updated);
  };

  const handleToggleSound = () => {
    setSoundEnabled((prev) => {
      const next = !prev;
      saveSoundPreference(next);
      return next;
    });
  };

  const handleGoHome = () => {
    if (phase === 'waiting') {
      handleCancelWaiting();
    } else if (phase === 'ended') {
      setMessages([]);
      setPhase('landing');
    }
  };

  const invitedFriendName = useMemo(() => {
    if (!incomingInvite) return '';
    return (
      savedFriends.find((f) => f.token === incomingInvite.token)?.alias || 'Saved Friend'
    );
  }, [incomingInvite, savedFriends]);

  const handleManualReconnect = () => {
    setReconnectFailed(false);
    socketRef.current?.connect();
  };

  const handleVerified = (token: string) => {
    setAuthToken(token);
    setAuthStatus('verified');
    setHasConnectedOnce(false);
    setColdStartDismissed(false);
    showToast('Verified! You can start chatting anonymously.');
  };

  const inChatWorkspace = phase === 'chatting' || phase === 'ended';
  const showReconnectingPill =
    authStatus === 'verified' && hasConnectedOnce && !isConnected;
  const showColdStartOverlay = authStatus === 'verified' && !coldStartDismissed;

  return (
    <div
      className={`relative ${
        inChatWorkspace ? 'h-[100dvh] overflow-hidden' : 'min-h-[100dvh]'
      } flex flex-col theme-transition`}
      style={{
        backgroundColor: 'var(--bg-main)',
        color: 'var(--text-primary)',
      }}
    >
      {/* Ambient Soothing Backdrop: Theme-aware pattern + soft radial gradient orbs */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 overflow-hidden z-0"
      >
        <div className="absolute inset-0 ambient-pattern" />
        <div className="ambient-orb-primary absolute -top-32 -left-28 w-[52vw] max-w-[680px] h-[52vw] max-h-[680px] rounded-full blur-[72px]" />
        <div className="ambient-orb-secondary absolute -bottom-36 -right-24 w-[54vw] max-w-[720px] h-[54vw] max-h-[720px] rounded-full blur-[86px]" />
      </div>

      <div className={`relative z-10 flex flex-col flex-1 ${inChatWorkspace ? 'min-h-0' : ''}`}>
        <Header
          phase={phase}
          soundEnabled={soundEnabled}
          onlineCount={onlineCount}
          isConnected={isConnected}
          friendsCount={savedFriends.length}
          onlineFriendsCount={onlineFriendTokens.size}
          onToggleSound={handleToggleSound}
          onOpenFriends={() => setFriendsDrawerOpen(true)}
          onGoHome={handleGoHome}
        />

        {showReconnectingPill && (
          <div
            role="status"
            aria-live="polite"
            className="fixed top-[68px] left-1/2 -translate-x-1/2 z-40 pointer-events-auto"
          >
            {reconnectFailed ? (
              <button
                type="button"
                onClick={handleManualReconnect}
                className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full border border-rose-400/40 text-xs font-medium text-rose-500 dark:text-rose-200 theme-surface-elevated whitespace-nowrap"
              >
                <WifiOff className="w-3.5 h-3.5 text-rose-500 dark:text-rose-400 shrink-0" />
                <span>Connection lost · Tap to retry</span>
                <RefreshCw className="w-3 h-3 shrink-0" />
              </button>
            ) : (
              <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full border text-xs font-medium text-amber-600 dark:text-amber-200 theme-surface-elevated whitespace-nowrap">
                <Loader2 className="w-3.5 h-3.5 text-amber-500 dark:text-amber-300 animate-spin shrink-0" />
                <span>Reconnecting...</span>
              </div>
            )}
          </div>
        )}

        {statusNotice && (
          <div
            className="backdrop-blur-md border-b px-4 py-2 text-center text-xs theme-transition"
            style={{
              backgroundColor: 'var(--surface-card)',
              borderColor: 'var(--border-subtle)',
              color: 'var(--accent)',
            }}
          >
            {statusNotice}
          </div>
        )}

        {incomingInvite && phase !== 'chatting' && !timeoutInfo && (
          <div
            className="backdrop-blur-xl border-b px-4 py-2.5 theme-transition"
            style={{
              backgroundColor: 'var(--surface-card)',
              borderColor: 'var(--border-subtle)',
            }}
          >
            <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
              <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
                {invitedFriendName} wants to reconnect for a chat.
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setIncomingInvite(null)}
                  className="min-h-[36px] px-3 py-1 rounded-xl border text-xs font-medium theme-btn-outline"
                >
                  Ignore
                </button>
                <button
                  type="button"
                  onClick={handleAcceptInvite}
                  className="min-h-[36px] px-3.5 py-1 rounded-xl text-xs font-semibold theme-btn-primary"
                >
                  Accept &amp; Chat
                </button>
              </div>
            </div>
          </div>
        )}

        {phase === 'landing' && (
          <LandingView
            onlineCount={onlineCount}
            isConnected={isConnected}
            hasConnectedOnce={hasConnectedOnce}
            isSlowColdStart={isSlowColdStart}
            authStatus={authStatus}
            emailConfigured={emailConfigured}
            onVerified={handleVerified}
            savedFriends={savedFriends}
            onlineFriendTokens={onlineFriendTokens}
            timeoutInfo={timeoutInfo}
            onStartChat={handleStartChat}
            onReconnectFriend={handleReconnectFriend}
            onOpenFriendsDrawer={() => setFriendsDrawerOpen(true)}
          />
        )}

        {phase === 'waiting' && (
          <WaitingView
            selectedFaculty={selectedFaculty}
            onlineCount={onlineCount}
            reconnectTargetAlias={reconnectTarget?.alias || null}
            onCancel={handleCancelWaiting}
          />
        )}

        {inChatWorkspace && (
          <ChatView
            phase={phase}
            clientId={clientId}
            partnerFaculty={partnerFaculty}
            isFriendReconnect={isFriendReconnect}
            messages={messages}
            partnerTyping={partnerTyping}
            endReason={endReason}
            friendGate={friendGate}
            onSendMessage={handleSendMessage}
            onSendIcebreaker={handleSendIcebreaker}
            onTypingChange={handleTypingChange}
            onToggleReaction={handleToggleReaction}
            onSaveFriend={handleSaveFriend}
            onSkipOrNext={handleSkipOrNext}
            onReport={handleReport}
            onBackHome={handleGoHome}
          />
        )}

        {!inChatWorkspace && <Footer />}
      </div>

      <FriendsDrawer
        open={friendsDrawerOpen}
        friends={savedFriends}
        onlineTokens={onlineFriendTokens}
        onClose={() => setFriendsDrawerOpen(false)}
        onReconnect={handleReconnectFriend}
        onRename={handleRenameFriend}
        onRemove={handleRemoveFriend}
      />

      {showColdStartOverlay && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-md transition-opacity duration-500 ${
            hasConnectedOnce ? 'opacity-0 pointer-events-none' : 'opacity-100'
          }`}
          style={{ backgroundColor: 'var(--overlay-backdrop)' }}
        >
          <div className="w-full max-w-sm rounded-2xl border p-6 sm:p-7 text-center space-y-4 theme-surface-elevated">
            <div className="relative mx-auto w-14 h-14 flex items-center justify-center">
              <span
                className="animate-halo-ring absolute inset-0 rounded-full border"
                style={{ borderColor: 'var(--accent-border)' }}
                aria-hidden="true"
              />
              <div
                className="relative w-12 h-12 rounded-2xl border flex items-center justify-center"
                style={{
                  borderColor: 'var(--accent-border)',
                  backgroundColor: 'var(--accent-soft)',
                }}
              >
                <Loader2
                  className="w-5 h-5 animate-spin"
                  style={{ color: 'var(--accent)' }}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <h2
                className="text-base font-semibold tracking-tight"
                style={{ color: 'var(--text-primary)' }}
              >
                MBSTU Strangers
              </h2>
              <p
                className="text-xs sm:text-sm leading-relaxed"
                style={{ color: 'var(--text-secondary)' }}
              >
                {isSlowColdStart
                  ? 'Waking up campus server... this usually takes 30–50 seconds on the first visit.'
                  : 'Connecting to campus server...'}
              </p>
            </div>

            <div className="flex items-center justify-center gap-1.5 pt-1" aria-hidden="true">
              <span
                className="typing-dot w-1.5 h-1.5 rounded-full"
                style={{ backgroundColor: 'var(--accent)' }}
              />
              <span
                className="typing-dot w-1.5 h-1.5 rounded-full"
                style={{ backgroundColor: 'var(--accent)', animationDelay: '0.2s' }}
              />
              <span
                className="typing-dot w-1.5 h-1.5 rounded-full"
                style={{ backgroundColor: 'var(--accent)', animationDelay: '0.4s' }}
              />
            </div>
          </div>
        </div>
      )}

      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 max-w-[calc(100vw-2rem)] rounded-2xl border px-4 py-2.5 text-xs sm:text-sm font-medium text-center animate-msg-enter theme-surface-elevated"
          style={{ color: 'var(--text-primary)' }}
        >
          {toastMessage}
        </div>
      )}
    </div>
  );
}
