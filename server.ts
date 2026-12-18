import 'dotenv/config';
import express from 'express';
import { createServer } from 'node:http';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server, type Socket } from 'socket.io';
import { Redis } from '@upstash/redis';
import { createServer as createViteServer } from 'vite';
import { maskSensitiveContent } from './server/filters.ts';
import {
  FACULTY_TAGS,
  REACTION_EMOJIS,
  type EndReason,
  type FacultyTag,
  type ReactionEmoji,
  type ServerMessagePayload,
} from './src/types/chat.ts';

interface WaitingEntry {
  socketId: string;
  clientId: string;
  faculty: FacultyTag;
  joinedAt: number;
}

interface RoomState {
  id: string;
  users: [string, string];
  clientIds: Record<string, string>;
  faculties: Record<string, FacultyTag>;
  counts: Record<string, number>;
  messages: ServerMessagePayload[];
  pairToken: string | null;
  savedBy: Set<string>;
  createdAt: number;
}

interface ReportRecord {
  id: string;
  reportedAt: number;
  reporterFaculty: FacultyTag;
  partnerFaculty: FacultyTag;
  messages: ServerMessagePayload[];
}

interface PendingReconnectWaiter {
  token: string;
  socketId: string;
  clientId: string;
  faculty: FacultyTag;
  createdAt: number;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const REPORT_RETENTION_MS = 24 * 60 * 60 * 1000;
const MAX_REPORT_LOGS = 100;

const waitingQueue: WaitingEntry[] = [];
const activeRooms = new Map<string, RoomState>();
const socketToRoom = new Map<string, string>();
const socketToClientId = new Map<string, string>();
const socketToFaculty = new Map<string, FacultyTag>();
const socketSavedTokens = new Map<string, Set<string>>();
const pendingTokenWaiters = new Map<string, PendingReconnectWaiter>();
const temporaryReportLogs: ReportRecord[] = [];
const countedSessions = new Set<string>();

const ADMIN_KEY_WITH_HASH = 'NaimmM.MBSTU#';
const ADMIN_KEY_NO_HASH = 'NaimmM.MBSTU';

const REDIS_KEYS = {
  totalVisits: 'stats:total_visits',
  totalMatches: 'stats:total_matches',
  totalMessages: 'stats:total_messages',
  peakOnline: 'stats:peak_online',
} as const;

function cleanEnvValue(raw?: string): string {
  if (!raw) return '';
  let val = raw.trim();
  if (
    (val.startsWith('"') && val.endsWith('"')) ||
    (val.startsWith("'") && val.endsWith("'"))
  ) {
    val = val.slice(1, -1).trim();
  }
  return val;
}

function cleanUpstashToken(raw?: string): string {
  let val = cleanEnvValue(raw);
  if (val.toLowerCase().startsWith('bearer ')) {
    val = val.slice(7).trim();
  }
  return val;
}

function isValidUpstashUrl(value: string): boolean {
  if (!value) return false;
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

const upstashUrl = cleanEnvValue(process.env.UPSTASH_REDIS_REST_URL);
const upstashToken = cleanUpstashToken(process.env.UPSTASH_REDIS_REST_TOKEN);

let redis: Redis | null =
  isValidUpstashUrl(upstashUrl) && upstashToken.length > 0
    ? new Redis({ url: upstashUrl, token: upstashToken })
    : null;
let redisFallbackNotice: string | null = null;

function handleRedisError(context: string, err: unknown) {
  const message = err instanceof Error ? err.message : String(err);
  if (/WRONGPASS|unauthorized|invalid.*token|NOPERM|ERR invalid/i.test(message)) {
    if (redis !== null) {
      redis = null;
      redisFallbackNotice = 'In-memory counters (check Upstash Redis token in env)';
      console.warn(
        `[admin-stats] Upstash Redis disabled after ${context} auth rejection (${message}). Falling back cleanly to in-memory counters.`
      );
    }
    return;
  }
  console.warn(`[admin-stats] Upstash Redis ${context} warning:`, message);
}

const analytics = {
  totalVisits: 0,
  totalMatches: 0,
  totalMessages: 0,
  peakOnline: 0,
  startedAt: Date.now(),
};

function recordVisit() {
  analytics.totalVisits += 1;
  if (redis) {
    void redis.incr(REDIS_KEYS.totalVisits).catch((err) => {
      handleRedisError('incr total_visits', err);
    });
  }
}

function recordMatch() {
  analytics.totalMatches += 1;
  if (redis) {
    void redis.incr(REDIS_KEYS.totalMatches).catch((err) => {
      handleRedisError('incr total_matches', err);
    });
  }
}

function recordMessage() {
  analytics.totalMessages += 1;
  if (redis) {
    void redis.incr(REDIS_KEYS.totalMessages).catch((err) => {
      handleRedisError('incr total_messages', err);
    });
  }
}

let peakSyncInFlight = false;

async function syncPeakOnline(currentOnline: number): Promise<number> {
  if (currentOnline > analytics.peakOnline) {
    analytics.peakOnline = currentOnline;
  }

  if (!redis) {
    return analytics.peakOnline;
  }

  try {
    const storedRaw = await redis.get<number | string>(REDIS_KEYS.peakOnline);
    const storedPeak = Number(storedRaw) || 0;
    if (currentOnline > storedPeak) {
      await redis.set(REDIS_KEYS.peakOnline, currentOnline);
      analytics.peakOnline = Math.max(analytics.peakOnline, currentOnline);
      return currentOnline;
    }
    analytics.peakOnline = Math.max(analytics.peakOnline, storedPeak);
    return storedPeak;
  } catch (err) {
    handleRedisError('peak_online sync', err);
    return analytics.peakOnline;
  }
}

function maybeBumpPeakOnline(currentOnline: number) {
  if (currentOnline <= analytics.peakOnline) return;
  analytics.peakOnline = currentOnline;

  if (!redis || peakSyncInFlight) return;
  peakSyncInFlight = true;
  void syncPeakOnline(currentOnline).finally(() => {
    peakSyncInFlight = false;
  });
}

function isValidFaculty(value: unknown): value is FacultyTag {
  return typeof value === 'string' && (FACULTY_TAGS as readonly string[]).includes(value);
}

function isValidReaction(value: unknown): value is ReactionEmoji {
  return typeof value === 'string' && (REACTION_EMOJIS as readonly string[]).includes(value);
}

function pruneExpiredReports() {
  const cutoff = Date.now() - REPORT_RETENTION_MS;
  while (temporaryReportLogs.length > 0 && temporaryReportLogs[0].reportedAt < cutoff) {
    temporaryReportLogs.shift();
  }
  while (temporaryReportLogs.length > MAX_REPORT_LOGS) {
    temporaryReportLogs.shift();
  }
}

function removeFromQueue(socketId: string) {
  const idx = waitingQueue.findIndex((entry) => entry.socketId === socketId);
  if (idx !== -1) {
    waitingQueue.splice(idx, 1);
  }
}

function clearPendingTokenWaitersForSocket(socketId: string) {
  for (const [token, waiter] of pendingTokenWaiters.entries()) {
    if (waiter.socketId === socketId) {
      pendingTokenWaiters.delete(token);
    }
  }
}

function getOnlineFriendsForSocket(socketId: string): string[] {
  const tokens = socketSavedTokens.get(socketId);
  if (!tokens || tokens.size === 0) return [];
  const onlineTokens: string[] = [];

  for (const token of tokens) {
    for (const [otherId, otherTokens] of socketSavedTokens.entries()) {
      if (otherId !== socketId && otherTokens.has(token)) {
        onlineTokens.push(token);
        break;
      }
    }
  }
  return onlineTokens;
}

function broadcastFriendPresence(io: Server) {
  for (const [socketId] of socketSavedTokens.entries()) {
    const socket = io.sockets.sockets.get(socketId);
    if (socket) {
      socket.emit('friends:online_tokens', {
        tokens: getOnlineFriendsForSocket(socketId),
      });
    }
  }
}

function destroyRoom(
  io: Server,
  roomId: string,
  triggerSocketId: string,
  reasonForTrigger: EndReason,
  reasonForPartner: EndReason
) {
  const room = activeRooms.get(roomId);
  if (!room) return;

  const [u1, u2] = room.users;
  const partnerId = u1 === triggerSocketId ? u2 : u1;

  socketToRoom.delete(u1);
  socketToRoom.delete(u2);
  activeRooms.delete(roomId);

  const triggerSocket = io.sockets.sockets.get(triggerSocketId);
  const partnerSocket = io.sockets.sockets.get(partnerId);

  if (triggerSocket) {
    triggerSocket.leave(roomId);
    triggerSocket.emit('chat:ended', { reason: reasonForTrigger });
  }
  if (partnerSocket) {
    partnerSocket.leave(roomId);
    partnerSocket.emit('chat:ended', { reason: reasonForPartner });
  }

  // Room messages & metadata are completely cleared from memory
  room.messages.length = 0;
}

function createRoom(
  io: Server,
  socketA: Socket,
  clientA: string,
  facultyA: FacultyTag,
  socketB: Socket,
  clientB: string,
  facultyB: FacultyTag,
  isFriendReconnect = false
) {
  const roomId = crypto.randomUUID();
  const room: RoomState = {
    id: roomId,
    users: [socketA.id, socketB.id],
    clientIds: {
      [socketA.id]: clientA,
      [socketB.id]: clientB,
    },
    faculties: {
      [socketA.id]: facultyA,
      [socketB.id]: facultyB,
    },
    counts: {
      [socketA.id]: 0,
      [socketB.id]: 0,
    },
    messages: [],
    pairToken: null,
    savedBy: new Set<string>(),
    createdAt: Date.now(),
  };

  activeRooms.set(roomId, room);
  socketToRoom.set(socketA.id, roomId);
  socketToRoom.set(socketB.id, roomId);
  recordMatch();

  socketA.join(roomId);
  socketB.join(roomId);

  socketA.emit('match:found', {
    roomId,
    partnerFaculty: facultyB,
    isFriendReconnect,
  });

  socketB.emit('match:found', {
    roomId,
    partnerFaculty: facultyA,
    isFriendReconnect,
  });
}

function findCompatibleMatchIndex(
  seekerSocketId: string,
  seekerClientId: string,
  seekerFaculty: FacultyTag
): number {
  if (seekerFaculty === 'Any') {
    return waitingQueue.findIndex(
      (entry) => entry.socketId !== seekerSocketId && entry.clientId !== seekerClientId
    );
  }

  // Exact faculty match first
  const exactIdx = waitingQueue.findIndex(
    (entry) =>
      entry.socketId !== seekerSocketId &&
      entry.clientId !== seekerClientId &&
      entry.faculty === seekerFaculty
  );
  if (exactIdx !== -1) return exactIdx;

  // Otherwise match someone waiting with 'Any'
  return waitingQueue.findIndex(
    (entry) =>
      entry.socketId !== seekerSocketId &&
      entry.clientId !== seekerClientId &&
      entry.faculty === 'Any'
  );
}

async function bootstrap() {
  const app = express();
  const httpServer = createServer(app);
  const io = new Server(httpServer, {
    cors: {
      origin: '*',
    },
    pingInterval: 20000,
    pingTimeout: 15000,
  });

  if (redis) {
    try {
      const storedPeak = Number(await redis.get<number | string>(REDIS_KEYS.peakOnline)) || 0;
      if (storedPeak > analytics.peakOnline) {
        analytics.peakOnline = storedPeak;
      }
    } catch (err) {
      handleRedisError('startup peak_online read', err);
    }
  }

  const broadcastOnlineCount = () => {
    const count = io.of('/').sockets.size;
    maybeBumpPeakOnline(count);
    io.emit('online_count', count);
  };

  const onlineHeartbeat = setInterval(broadcastOnlineCount, 15000);
  onlineHeartbeat.unref?.();

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      online: io.of('/').sockets.size,
    });
  });

  app.get('/admin-stats', async (req, res) => {
   const adminKey = (process.env.ADMIN_SECRET || '').trim();
const providedKey = String(req.query.key || req.headers['x-admin-key'] || '').trim();
if (!adminKey || providedKey !== adminKey) {
  res.status(403).type('text/plain').send('Forbidden');
  return;
}

    const onlineNow = io.of('/').sockets.size;
    let totalVisits = analytics.totalVisits;
    let totalMatches = analytics.totalMatches;
    let totalMessages = analytics.totalMessages;
    let peakOnline = Math.max(analytics.peakOnline, onlineNow);
    let persistenceLabel = redisFallbackNotice || 'In-memory counters only';

    if (redis) {
      try {
        const [visitsRaw, matchesRaw, messagesRaw, peakRaw] = await redis.mget<
          [
            number | string | null,
            number | string | null,
            number | string | null,
            number | string | null,
          ]
        >(
          REDIS_KEYS.totalVisits,
          REDIS_KEYS.totalMatches,
          REDIS_KEYS.totalMessages,
          REDIS_KEYS.peakOnline
        );

        totalVisits = Number(visitsRaw) || 0;
        totalMatches = Number(matchesRaw) || 0;
        totalMessages = Number(messagesRaw) || 0;

        const storedPeak = Number(peakRaw) || 0;
        if (onlineNow > storedPeak) {
          peakOnline = onlineNow;
          await redis.set(REDIS_KEYS.peakOnline, onlineNow);
        } else {
          peakOnline = storedPeak;
        }
        analytics.peakOnline = Math.max(analytics.peakOnline, peakOnline);
        persistenceLabel = 'All-time totals persisted in Upstash Redis';
      } catch (err) {
        handleRedisError('/admin-stats fetch', err);
        persistenceLabel = redisFallbackNotice || persistenceLabel;
        analytics.peakOnline = peakOnline;
      }
    } else {
      analytics.peakOnline = peakOnline;
    }

    const statsPayload = {
      totalVisits,
      onlineNow,
      waitingInQueue: waitingQueue.length,
      activeChats: activeRooms.size,
      totalMatches,
      totalMessages,
      peakOnline,
      uptimeSeconds: Math.floor((Date.now() - analytics.startedAt) / 1000),
      updatedAt: new Date().toISOString(),
    };

    if (req.query.format === 'json') {
      res.setHeader('Cache-Control', 'no-store');
      res.json(statsPayload);
      return;
    }

    res.setHeader('Cache-Control', 'no-store');
    res.type('html').send(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>MBSTU Strangers — Live Stats</title>
  <style>
    :root { color-scheme: dark; }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      background: #0b1118;
      color: #f1f5f9;
      min-height: 100dvh;
      padding: 20px 16px;
    }
    .wrap { max-width: 720px; margin: 0 auto; }
    .top {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      justify-content: space-between;
      gap: 8px;
      padding-bottom: 16px;
      margin-bottom: 20px;
      border-bottom: 1px solid #1e293b;
    }
    h1 { font-size: 18px; font-weight: 700; color: #2dd4bf; }
    .meta { font-size: 12px; color: #94a3b8; font-variant-numeric: tabular-nums; }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
      gap: 12px;
    }
    .card {
      background: #131c26;
      border: 1px solid #1e293b;
      border-radius: 14px;
      padding: 16px;
    }
    .label { font-size: 12px; color: #94a3b8; margin-bottom: 8px; }
    .val {
      font-size: 28px;
      font-weight: 700;
      color: #f8fafc;
      font-variant-numeric: tabular-nums;
      line-height: 1.1;
    }
    .val.accent { color: #2dd4bf; }
    .foot {
      margin-top: 20px;
      font-size: 12px;
      color: #64748b;
      display: flex;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 8px;
    }
  </style>
</head>
<body>
  <div class="wrap">
    <div class="top">
      <h1>MBSTU Strangers · Admin Stats</h1>
      <div class="meta">Auto-refresh: 5s · <span id="updatedAt">${statsPayload.updatedAt}</span></div>
    </div>
    <div class="grid">
      <div class="card"><div class="label">Online Now</div><div class="val accent" id="onlineNow">${statsPayload.onlineNow}</div></div>
      <div class="card"><div class="label">Peak Online</div><div class="val" id="peakOnline">${statsPayload.peakOnline}</div></div>
      <div class="card"><div class="label">Waiting in Queue</div><div class="val" id="waitingInQueue">${statsPayload.waitingInQueue}</div></div>
      <div class="card"><div class="label">Active Chats</div><div class="val" id="activeChats">${statsPayload.activeChats}</div></div>
      <div class="card"><div class="label">Total Visits</div><div class="val" id="totalVisits">${statsPayload.totalVisits}</div></div>
      <div class="card"><div class="label">Total Matches</div><div class="val" id="totalMatches">${statsPayload.totalMatches}</div></div>
      <div class="card"><div class="label">Total Messages</div><div class="val" id="totalMessages">${statsPayload.totalMessages}</div></div>
      <div class="card"><div class="label">Uptime (sec)</div><div class="val" id="uptimeSeconds">${statsPayload.uptimeSeconds}</div></div>
    </div>
    <div class="foot">
      <span>${persistenceLabel} · Live rooms in memory · No private chat data stored</span>
    </div>
  </div>
  <script>
    (function () {
      var keys = ['onlineNow','peakOnline','waitingInQueue','activeChats','totalVisits','totalMatches','totalMessages','uptimeSeconds','updatedAt'];
      setInterval(function () {
        fetch('/admin-stats?key=' + encodeURIComponent('NaimmM.MBSTU#') + '&format=json', { cache: 'no-store' })
          .then(function (r) { return r.ok ? r.json() : null; })
          .then(function (data) {
            if (!data) return;
            keys.forEach(function (k) {
              var el = document.getElementById(k);
              if (el && data[k] !== undefined) el.textContent = String(data[k]);
            });
          })
          .catch(function () {});
      }, 5000);
    })();
  </script>
</body>
</html>`);
  });

  io.on('connection', (socket) => {
    const sessionId =
      typeof socket.handshake.auth?.sessionId === 'string'
        ? socket.handshake.auth.sessionId.slice(0, 64)
        : '';

    if (sessionId) {
      if (!countedSessions.has(sessionId)) {
        if (countedSessions.size > 50000) {
          countedSessions.clear();
        }
        countedSessions.add(sessionId);
        recordVisit();
      }
    } else {
      recordVisit();
    }

    broadcastOnlineCount();

    socket.on('get_online_count', () => {
      socket.emit('online_count', io.of('/').sockets.size);
    });

    socket.on('client:hello', (payload: { clientId?: string; savedTokens?: string[] }) => {
      const clientId =
        typeof payload?.clientId === 'string' && payload.clientId.length >= 6
          ? payload.clientId.slice(0, 64)
          : socket.id;
      socketToClientId.set(socket.id, clientId);

      if (Array.isArray(payload?.savedTokens)) {
        const cleanSet = new Set(
          payload.savedTokens
            .filter((t): t is string => typeof t === 'string' && t.length >= 8 && t.length <= 128)
            .slice(0, 50)
        );
        socketSavedTokens.set(socket.id, cleanSet);
        broadcastFriendPresence(io);
      }
      socket.emit('online_count', io.of('/').sockets.size);
    });

    socket.on('friends:register', (payload: { savedTokens?: string[] }) => {
      if (Array.isArray(payload?.savedTokens)) {
        const cleanSet = new Set(
          payload.savedTokens
            .filter((t): t is string => typeof t === 'string' && t.length >= 8 && t.length <= 128)
            .slice(0, 50)
        );
        socketSavedTokens.set(socket.id, cleanSet);
        broadcastFriendPresence(io);
      }
    });

    socket.on('queue:join', (payload: { faculty?: FacultyTag; clientId?: string }) => {
      const faculty: FacultyTag = isValidFaculty(payload?.faculty) ? payload.faculty : 'Any';
      const clientId =
        typeof payload?.clientId === 'string' && payload.clientId.length >= 6
          ? payload.clientId.slice(0, 64)
          : socketToClientId.get(socket.id) || socket.id;

      socketToClientId.set(socket.id, clientId);
      socketToFaculty.set(socket.id, faculty);

      // Clean up any prior room or queue entry
      const existingRoomId = socketToRoom.get(socket.id);
      if (existingRoomId) {
        destroyRoom(io, existingRoomId, socket.id, 'self_skipped', 'partner_skipped');
      }
      removeFromQueue(socket.id);
      clearPendingTokenWaitersForSocket(socket.id);

      const matchIdx = findCompatibleMatchIndex(socket.id, clientId, faculty);
      if (matchIdx !== -1) {
        const [partnerEntry] = waitingQueue.splice(matchIdx, 1);
        const partnerSocket = io.sockets.sockets.get(partnerEntry.socketId);
        if (partnerSocket && partnerSocket.connected) {
          createRoom(
            io,
            socket,
            clientId,
            faculty,
            partnerSocket,
            partnerEntry.clientId,
            partnerEntry.faculty
          );
          return;
        }
      }

      waitingQueue.push({
        socketId: socket.id,
        clientId,
        faculty,
        joinedAt: Date.now(),
      });
      socket.emit('queue:waiting', { faculty });
    });

    socket.on('queue:leave', () => {
      removeFromQueue(socket.id);
      clearPendingTokenWaitersForSocket(socket.id);
      socket.emit('queue:left');
    });

    socket.on(
      'chat:message',
      (payload: {
        text?: string;
        tempId?: string;
        replyTo?: { id?: string; sender?: 'me' | 'stranger'; text?: string };
      }) => {
        const roomId = socketToRoom.get(socket.id);
        if (!roomId) return;
        const room = activeRooms.get(roomId);
        if (!room) return;

        const rawText = typeof payload?.text === 'string' ? payload.text : '';
        const { maskedText, hadMasked } = maskSensitiveContent(rawText);
        if (!maskedText) return;

        const tempId =
          typeof payload?.tempId === 'string' && payload.tempId.length > 0
            ? payload.tempId.slice(0, 64)
            : undefined;

        let senderReplyTo: { id: string; sender: 'me' | 'stranger'; text: string } | undefined;
        let partnerReplyTo: { id: string; sender: 'me' | 'stranger'; text: string } | undefined;

        if (
          payload?.replyTo &&
          typeof payload.replyTo.id === 'string' &&
          payload.replyTo.id.length > 0 &&
          typeof payload.replyTo.text === 'string'
        ) {
          const replyId = payload.replyTo.id.slice(0, 64);
          const replyRawText = payload.replyTo.text.slice(0, 200);
          const { maskedText: maskedReplyText } = maskSensitiveContent(replyRawText);
          if (maskedReplyText) {
            const senderVal: 'me' | 'stranger' =
              payload.replyTo.sender === 'me' ? 'me' : 'stranger';
            senderReplyTo = {
              id: replyId,
              sender: senderVal,
              text: maskedReplyText,
            };
            partnerReplyTo = {
              id: replyId,
              sender: senderVal === 'me' ? 'stranger' : 'me',
              text: maskedReplyText,
            };
          }
        }

        const message: ServerMessagePayload = {
          id: crypto.randomUUID(),
          tempId,
          senderClientId: room.clientIds[socket.id],
          text: maskedText,
          timestamp: Date.now(),
          status: 'sent',
          masked: hadMasked,
          replyTo: senderReplyTo,
          reactions: {},
        };

        // Keep only last 20 messages in memory solely for report safety review
        room.messages.push(message);
        if (room.messages.length > 20) {
          room.messages.shift();
        }

        room.counts[socket.id] = (room.counts[socket.id] || 0) + 1;
        recordMessage();

        const [u1, u2] = room.users;
        const partnerId = u1 === socket.id ? u2 : u1;

        socket.emit('chat:message', {
          ...message,
          sender: 'me',
          status: 'sent',
          replyTo: senderReplyTo,
        });

        const partnerSocket = io.sockets.sockets.get(partnerId);
        if (partnerSocket && partnerSocket.connected) {
          message.status = 'delivered';
          partnerSocket.emit('chat:message', {
            ...message,
            sender: 'stranger',
            status: 'delivered',
            replyTo: partnerReplyTo,
          });
          socket.emit('message_delivered', {
            messageId: message.id,
            tempId,
          });
        }

      const myCount = room.counts[socket.id] || 0;
      const partnerCount = room.counts[partnerId] || 0;
      const unlocked = myCount >= 10 && partnerCount >= 10;

      if (unlocked && !room.pairToken) {
        room.pairToken = crypto.randomBytes(16).toString('hex');
      }

      socket.emit('friend:gate_update', {
        myCount,
        partnerCount,
        unlocked,
        pairToken: unlocked ? room.pairToken : null,
        partnerSaved: room.savedBy.has(partnerId),
        iSaved: room.savedBy.has(socket.id),
      });

      if (partnerSocket) {
        partnerSocket.emit('friend:gate_update', {
          myCount: partnerCount,
          partnerCount: myCount,
          unlocked,
          pairToken: unlocked ? room.pairToken : null,
          partnerSaved: room.savedBy.has(socket.id),
          iSaved: room.savedBy.has(partnerId),
        });
      }
    });

    socket.on('chat:typing', (payload: { isTyping?: boolean }) => {
      const roomId = socketToRoom.get(socket.id);
      if (!roomId) return;
      const room = activeRooms.get(roomId);
      if (!room) return;

      const [u1, u2] = room.users;
      const partnerId = u1 === socket.id ? u2 : u1;
      const partnerSocket = io.sockets.sockets.get(partnerId);
      if (partnerSocket) {
        partnerSocket.emit('chat:typing', { isTyping: Boolean(payload?.isTyping) });
      }
    });

    socket.on('mark_seen', (payload?: { messageIds?: string[] }) => {
      const roomId = socketToRoom.get(socket.id);
      if (!roomId) return;
      const room = activeRooms.get(roomId);
      if (!room) return;

      const [u1, u2] = room.users;
      const partnerId = u1 === socket.id ? u2 : u1;
      const partnerClientId = room.clientIds[partnerId];
      const requestedIds = Array.isArray(payload?.messageIds)
        ? new Set(payload.messageIds.filter((id): id is string => typeof id === 'string'))
        : null;

      const newlySeenIds: string[] = [];
      for (const msg of room.messages) {
        if (
          msg.senderClientId === partnerClientId &&
          msg.status !== 'seen' &&
          (!requestedIds || requestedIds.has(msg.id))
        ) {
          msg.status = 'seen';
          newlySeenIds.push(msg.id);
        }
      }

      if (newlySeenIds.length > 0) {
        const partnerSocket = io.sockets.sockets.get(partnerId);
        if (partnerSocket) {
          partnerSocket.emit('messages_seen', { messageIds: newlySeenIds });
        }
      }
    });

    socket.on('chat:reaction', (payload: { messageId?: string; emoji?: ReactionEmoji }) => {
      const roomId = socketToRoom.get(socket.id);
      if (!roomId) return;
      const room = activeRooms.get(roomId);
      if (!room) return;

      if (typeof payload?.messageId !== 'string' || !isValidReaction(payload?.emoji)) {
        return;
      }

      const targetMsg = room.messages.find((m) => m.id === payload.messageId);
      if (!targetMsg) return;

      const clientId = room.clientIds[socket.id];
      const current = targetMsg.reactions[clientId] || [];
      const exists = current.includes(payload.emoji);
      targetMsg.reactions[clientId] = exists
        ? current.filter((e) => e !== payload.emoji)
        : [...current, payload.emoji];

      io.to(roomId).emit('chat:reaction_update', {
        messageId: targetMsg.id,
        reactions: targetMsg.reactions,
      });
    });

    socket.on('friend:save', () => {
      const roomId = socketToRoom.get(socket.id);
      if (!roomId) return;
      const room = activeRooms.get(roomId);
      if (!room || !room.pairToken) return;

      const [u1, u2] = room.users;
      const partnerId = u1 === socket.id ? u2 : u1;

      if ((room.counts[socket.id] || 0) < 10 || (room.counts[partnerId] || 0) < 10) {
        return;
      }

      room.savedBy.add(socket.id);

      const currentTokens = socketSavedTokens.get(socket.id) || new Set<string>();
      currentTokens.add(room.pairToken);
      socketSavedTokens.set(socket.id, currentTokens);

      socket.emit('friend:gate_update', {
        myCount: room.counts[socket.id] || 0,
        partnerCount: room.counts[partnerId] || 0,
        unlocked: true,
        pairToken: room.pairToken,
        partnerSaved: room.savedBy.has(partnerId),
        iSaved: true,
      });

      const partnerSocket = io.sockets.sockets.get(partnerId);
      if (partnerSocket) {
        partnerSocket.emit('friend:gate_update', {
          myCount: room.counts[partnerId] || 0,
          partnerCount: room.counts[socket.id] || 0,
          unlocked: true,
          pairToken: room.pairToken,
          partnerSaved: true,
          iSaved: room.savedBy.has(partnerId),
        });
      }

      broadcastFriendPresence(io);
    });

    socket.on('friend:reconnect', (payload: { token?: string; faculty?: FacultyTag }) => {
      const token = typeof payload?.token === 'string' ? payload.token.trim() : '';
      if (!token) return;
      const myFaculty: FacultyTag = isValidFaculty(payload?.faculty) ? payload.faculty : 'Any';
      const myClientId = socketToClientId.get(socket.id) || socket.id;

      // Leave any existing room or queue
      const existingRoomId = socketToRoom.get(socket.id);
      if (existingRoomId) {
        destroyRoom(io, existingRoomId, socket.id, 'self_skipped', 'partner_skipped');
      }
      removeFromQueue(socket.id);
      clearPendingTokenWaitersForSocket(socket.id);

      // Check if friend is already waiting on this token
      const waiter = pendingTokenWaiters.get(token);
      if (waiter && waiter.socketId !== socket.id) {
        const friendSocket = io.sockets.sockets.get(waiter.socketId);
        pendingTokenWaiters.delete(token);
        if (friendSocket && friendSocket.connected && !socketToRoom.has(friendSocket.id)) {
          createRoom(
            io,
            socket,
            myClientId,
            myFaculty,
            friendSocket,
            waiter.clientId,
            waiter.faculty,
            true
          );
          return;
        }
      }

      // Otherwise register as waiting & ping any online socket holding this token
      pendingTokenWaiters.set(token, {
        token,
        socketId: socket.id,
        clientId: myClientId,
        faculty: myFaculty,
        createdAt: Date.now(),
      });

      let pinged = false;
      for (const [otherId, otherTokens] of socketSavedTokens.entries()) {
        if (otherId !== socket.id && otherTokens.has(token) && !socketToRoom.has(otherId)) {
          const otherSocket = io.sockets.sockets.get(otherId);
          if (otherSocket) {
            otherSocket.emit('friend:reconnect_invite', {
              token,
              fromSocketId: socket.id,
              faculty: myFaculty,
            });
            pinged = true;
            break;
          }
        }
      }

      socket.emit('friend:reconnect_waiting', { token, friendOnline: pinged });
    });

    socket.on('friend:accept_reconnect', (payload: { token?: string; faculty?: FacultyTag }) => {
      const token = typeof payload?.token === 'string' ? payload.token.trim() : '';
      if (!token) return;
      const waiter = pendingTokenWaiters.get(token);
      if (!waiter || waiter.socketId === socket.id) {
        socket.emit('friend:reconnect_expired', { token });
        return;
      }

      const waiterSocket = io.sockets.sockets.get(waiter.socketId);
      pendingTokenWaiters.delete(token);
      if (!waiterSocket || !waiterSocket.connected) {
        socket.emit('friend:reconnect_expired', { token });
        return;
      }

      const existingRoomId = socketToRoom.get(socket.id);
      if (existingRoomId) {
        destroyRoom(io, existingRoomId, socket.id, 'self_skipped', 'partner_skipped');
      }
      removeFromQueue(socket.id);

      const myFaculty: FacultyTag = isValidFaculty(payload?.faculty) ? payload.faculty : 'Any';
      const myClientId = socketToClientId.get(socket.id) || socket.id;

      createRoom(
        io,
        waiterSocket,
        waiter.clientId,
        waiter.faculty,
        socket,
        myClientId,
        myFaculty,
        true
      );
    });

    socket.on('friend:cancel_reconnect', (payload: { token?: string }) => {
      const token = typeof payload?.token === 'string' ? payload.token.trim() : '';
      if (token) {
        const waiter = pendingTokenWaiters.get(token);
        if (waiter && waiter.socketId === socket.id) {
          pendingTokenWaiters.delete(token);
        }
      }
    });

    socket.on('chat:skip', () => {
      const roomId = socketToRoom.get(socket.id);
      if (roomId) {
        destroyRoom(io, roomId, socket.id, 'self_skipped', 'partner_skipped');
      }
    });

    socket.on('chat:report', () => {
      const roomId = socketToRoom.get(socket.id);
      if (!roomId) return;
      const room = activeRooms.get(roomId);
      if (!room) return;

      const [u1, u2] = room.users;
      const partnerId = u1 === socket.id ? u2 : u1;

      pruneExpiredReports();
      temporaryReportLogs.push({
        id: crypto.randomUUID(),
        reportedAt: Date.now(),
        reporterFaculty: room.faculties[socket.id] || 'Any',
        partnerFaculty: room.faculties[partnerId] || 'Any',
        messages: room.messages.slice(-20).map((m) => ({ ...m })),
      });

      destroyRoom(io, roomId, socket.id, 'reported_by_self', 'reported_by_partner');
    });

    socket.on('disconnect', () => {
      removeFromQueue(socket.id);
      clearPendingTokenWaitersForSocket(socket.id);
      socketSavedTokens.delete(socket.id);
      socketToClientId.delete(socket.id);
      socketToFaculty.delete(socket.id);

      const roomId = socketToRoom.get(socket.id);
      if (roomId) {
        destroyRoom(io, roomId, socket.id, 'disconnected', 'partner_left');
      }

      broadcastOnlineCount();
      broadcastFriendPresence(io);
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`MBSTU Strangers running on http://0.0.0.0:${PORT}`);
  });
}

bootstrap().catch((err) => {
  console.error('Failed to start MBSTU Strangers server:', err);
  process.exit(1);
});
