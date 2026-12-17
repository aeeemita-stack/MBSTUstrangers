import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  EndReason,
  FacultyTag,
  FriendGateState,
  FriendReconnectInvite,
  MatchFoundPayload,
  ReactionEmoji,
  ReplyContext,
  SavedFriend,
  ServerMessagePayload,
} from './types/chat';
import {
  getOrCreateClientId,
  loadSavedFriends,
  loadSoundPreference,
  loadThemePreference,
  removeFriendFromStorage,
  renameFriendInStorage,
  saveFriendToStorage,
  saveSoundPreference,
  saveThemePreference,
} from './utils/friendsStorage';
import { clearTabAlert, playMessageSound, triggerTabAlert } from './utils/sound';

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

  const [theme, setTheme] = useState<'light' | 'dark'>(() => loadThemePreference());
  const [soundEnabled, setSoundEnabled] = useState<boolean>(() => loadSoundPreference());
  const [isConnected, setIsConnected] = useState(false);
  const [onlineCount, setOnlineCount] = useState(1);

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

  const socketRef = useRef<Socket | null>(null);
  const soundEnabledRef = useRef(soundEnabled);
  const selectedFacultyRef = useRef(selectedFaculty);
  const phaseRef = useRef<ChatPhase>(phase);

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
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    saveThemePreference(theme);
  }, [theme]);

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
    const socket = io({
      transports: ['websocket', 'polling'],
      auth: { sessionId },
    });
    socketRef.current = socket;

    socket.on('connect', () => {
      setIsConnected(true);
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
      triggerTabAlert('Matched!');
    });

    socket.on(
      'chat:message',
      (payload: ServerMessagePayload & { sender: 'me' | 'stranger' }) => {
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
              text: payload.text,
              timestamp: payload.timestamp,
              status: payload.status || (payload.sender === 'me' ? 'sent' : 'delivered'),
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
      setEndReason(payload?.reason || 'partner_left');
      setPhase((current) => (current === 'chatting' ? 'ended' : current));
    });

    return () => {
      socket.disconnect();
    };
  }, [clientId, sessionId]);

  const syncSavedTokensToServer = useCallback((friends: SavedFriend[]) => {
    socketRef.current?.emit('friends:register', {
      savedTokens: friends.map((f) => f.token),
    });
  }, []);

  const handleStartChat = () => {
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
  };

  const handleTypingChange = (isTyping: boolean) => {
    socketRef.current?.emit('chat:typing', { isTyping });
  };

  const handleToggleReaction = (messageId: string, emoji: ReactionEmoji) => {
    socketRef.current?.emit('chat:reaction', { messageId, emoji });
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
    setStatusNotice(null);
    setReconnectTarget(null);
    if (phase === 'chatting') {
      socketRef.current?.emit('chat:skip');
    }
    socketRef.current?.emit('queue:join', {
      faculty: selectedFacultyRef.current,
      clientId,
    });
  };

  const handleReport = () => {
    socketRef.current?.emit('chat:report');
  };

  const handleReconnectFriend = (friend: SavedFriend) => {
    setStatusNotice(null);
    setReconnectTarget(friend);
    socketRef.current?.emit('friend:reconnect', {
      token: friend.token,
      faculty: selectedFaculty,
    });
  };

  const handleAcceptInvite = () => {
    if (!incomingInvite) return;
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

  const handleToggleTheme = () => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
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

  const inChatWorkspace = phase === 'chatting' || phase === 'ended';

  return (
    <div
      className={`${
        inChatWorkspace ? 'h-[100dvh] overflow-hidden' : 'min-h-[100dvh]'
      } flex flex-col bg-[#f8fafc] dark:bg-[#0b0f14] text-slate-900 dark:text-slate-100 transition-colors`}
    >
      <Header
        phase={phase}
        theme={theme}
        soundEnabled={soundEnabled}
        onlineCount={onlineCount}
        isConnected={isConnected}
        friendsCount={savedFriends.length}
        onlineFriendsCount={onlineFriendTokens.size}
        onToggleTheme={handleToggleTheme}
        onToggleSound={handleToggleSound}
        onOpenFriends={() => setFriendsDrawerOpen(true)}
        onGoHome={handleGoHome}
      />

      {statusNotice && (
        <div className="bg-teal-50 dark:bg-teal-950/60 border-b border-teal-200 dark:border-teal-900/50 px-4 py-2 text-center text-xs text-teal-800 dark:text-teal-200">
          {statusNotice}
        </div>
      )}

      {incomingInvite && phase !== 'chatting' && (
        <div className="bg-white dark:bg-[#131c26] border-b border-teal-200 dark:border-teal-900/60 px-4 py-2.5">
          <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-2 text-xs sm:text-sm">
            <span className="font-medium text-slate-800 dark:text-slate-100">
              {invitedFriendName} wants to reconnect for a chat.
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setIncomingInvite(null)}
                className="min-h-[36px] px-3 py-1 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                Ignore
              </button>
              <button
                type="button"
                onClick={handleAcceptInvite}
                className="min-h-[36px] px-3.5 py-1 rounded-lg bg-teal-700 hover:bg-teal-800 dark:bg-teal-500 dark:hover:bg-teal-400 text-white dark:text-slate-950 text-xs font-semibold"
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
          savedFriends={savedFriends}
          onlineFriendTokens={onlineFriendTokens}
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
          theme={theme}
          clientId={clientId}
          partnerFaculty={partnerFaculty}
          isFriendReconnect={isFriendReconnect}
          messages={messages}
          partnerTyping={partnerTyping}
          endReason={endReason}
          friendGate={friendGate}
          onSendMessage={handleSendMessage}
          onTypingChange={handleTypingChange}
          onToggleReaction={handleToggleReaction}
          onSaveFriend={handleSaveFriend}
          onSkipOrNext={handleSkipOrNext}
          onReport={handleReport}
          onBackHome={handleGoHome}
        />
      )}

      {!inChatWorkspace && <Footer />}

      <FriendsDrawer
        open={friendsDrawerOpen}
        friends={savedFriends}
        onlineTokens={onlineFriendTokens}
        onClose={() => setFriendsDrawerOpen(false)}
        onReconnect={handleReconnectFriend}
        onRename={handleRenameFriend}
        onRemove={handleRemoveFriend}
      />
    </div>
  );
}
