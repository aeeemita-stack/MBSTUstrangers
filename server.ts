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
  OTP_MAX_ATTEMPTS,
  OTP_SEND_COOLDOWN_SECONDS,
  OTP_TTL_SECONDS,
  OTP_VERIFY_MAX_PER_IP,
  OTP_VERIFY_WINDOW_SECONDS,
  VERIFIED_COOKIE_NAME,
  buildVerifiedCookieHeader,
  constantTimeEqualHex,
  extractBearerToken,
  generateSixDigitOtp,
  normalizeMbstuEmail,
  parseCookieValue,
  sendOtpEmailViaBrevo,
  sha256Salted,
  signAnonymousJwt,
  verifyAnonymousJwt,
} from './server/auth.ts';
import { pickRandomIcebreaker } from './src/data/icebreakers.ts';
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
  reportedBy: Set<string>;
  lastIcebreakerText: string | null;
  createdAt: number;
}

interface PendingReconnectWaiter {
  token: string;
  socketId: string;
  clientId: string;
  faculty: FacultyTag;
  createdAt: number;
}

interface MemoryReportBucket {
  reporters: Set<string>;
  expiresAt: number;
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const REPORT_WINDOW_SECONDS = 600; // 10 minutes
const REPORT_THRESHOLD = 3;
const TIMEOUT_DURATION_SECONDS = 1800; // 30 minutes
const TIMEOUT_MESSAGE =
  'You have been temporarily restricted for 30 minutes due to multiple reports.';
const REPORT_CONFIRM_MESSAGE = 'Stranger reported. Finding someone new...';
const ICEBREAKER_COOLDOWN_MS = 3000;

const waitingQueue: WaitingEntry[] = [];
const activeRooms = new Map<string, RoomState>();
const socketToRoom = new Map<string, string>();
const socketToClientId = new Map<string, string>();
const socketToClientHash = new Map<string, string>();
const socketToFaculty = new Map<string, FacultyTag>();
const socketSavedTokens = new Map<string, Set<string>>();
const socketIcebreakerLastAt = new Map<string, number>();
const pendingTokenWaiters = new Map<string, PendingReconnectWaiter>();
const countedSessions = new Set<string>();
const memoryReports = new Map<string, MemoryReportBucket>();
const memoryTimeouts = new Map<string, number>();

const FALLBACK_HASH_SALT = crypto.randomBytes(32).toString('hex');
const FALLBACK_JWT_SECRET = crypto.randomBytes(32).toString('hex');

interface MemoryOtpEntry {
  otpHash: string;
  attempts: number;
  expiresAt: number;
}

interface MemoryRateBucket {
  count: number;
  expiresAt: number;
}

const memoryOtps = new Map<string, MemoryOtpEntry>();
const memoryOtpSendRl = new Map<string, number>();
const memoryOtpVerifyRl = new Map<string, MemoryRateBucket>();

const REDIS_KEYS = {
  totalVisits: 'stats:total_visits',
  totalMatches: 'stats:total_matches',
  totalMessages: 'stats:total_messages',
  peakOnline: 'stats:peak_online',
  totalReports: 'stats:total_reports',
  totalTimeouts: 'stats:total_timeouts',
} as const;

const DAILY_STAT_TTL_SECONDS = 30 * 24 * 60 * 60; // 30 days

function getDhakaDateKey(date: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Dhaka' }).format(date);
}

function getDailyRedisKeys(dateKey: string) {
  return {
    visits: `stats:visits:${dateKey}`,
    matches: `stats:matches:${dateKey}`,
    messages: `stats:messages:${dateKey}`,
  };
}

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
  totalReports: 0,
  totalTimeouts: 0,
  peakOnline: 0,
  startedAt: Date.now(),
};

const dailyMemoryStats = new Map<
  string,
  { visits: number; matches: number; messages: number }
>();

function getOrCreateDailyBucket(dateKey: string) {
  let bucket = dailyMemoryStats.get(dateKey);
  if (!bucket) {
    // Keep memory lightweight by retaining only the latest 35 days
    if (dailyMemoryStats.size > 35) {
      const sortedKeys = Array.from(dailyMemoryStats.keys()).sort();
      while (sortedKeys.length > 35) {
        const oldest = sortedKeys.shift();
        if (oldest) dailyMemoryStats.delete(oldest);
      }
    }
    bucket = { visits: 0, matches: 0, messages: 0 };
    dailyMemoryStats.set(dateKey, bucket);
  }
  return bucket;
}

function getClientHash(socket: Socket): string {
  const existing = socketToClientHash.get(socket.id);
  if (existing) return existing;

  const forwardedHeader = socket.handshake.headers['x-forwarded-for'];
  const forwardedRaw = Array.isArray(forwardedHeader)
    ? forwardedHeader[0]
    : forwardedHeader;
  const rawIp =
    (typeof forwardedRaw === 'string' && forwardedRaw.split(',')[0]?.trim()) ||
    socket.handshake.address ||
    socket.id;

  const salt = cleanEnvValue(process.env.ADMIN_SECRET) || FALLBACK_HASH_SALT;
  const hash = crypto
    .createHash('sha256')
    .update(`${salt}:${rawIp}`)
    .digest('hex');

  socketToClientHash.set(socket.id, hash);
  return hash;
}

function timingSafeEqualString(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function incrAllTimeAndDaily(
  allTimeKey: string,
  dailyKey: string,
  context: string
) {
  if (!redis) return;
  const pipeline = redis.pipeline();
  pipeline.incr(allTimeKey);
  pipeline.incr(dailyKey);
  pipeline.expire(dailyKey, DAILY_STAT_TTL_SECONDS);
  void pipeline.exec().catch((err) => {
    handleRedisError(`incr ${context}`, err);
  });
}

function recordVisit() {
  const todayKey = getDhakaDateKey();
  analytics.totalVisits += 1;
  getOrCreateDailyBucket(todayKey).visits += 1;
  incrAllTimeAndDaily(
    REDIS_KEYS.totalVisits,
    getDailyRedisKeys(todayKey).visits,
    'visits'
  );
}

function recordMatch() {
  const todayKey = getDhakaDateKey();
  analytics.totalMatches += 1;
  getOrCreateDailyBucket(todayKey).matches += 1;
  incrAllTimeAndDaily(
    REDIS_KEYS.totalMatches,
    getDailyRedisKeys(todayKey).matches,
    'matches'
  );
}

function recordMessage() {
  const todayKey = getDhakaDateKey();
  analytics.totalMessages += 1;
  getOrCreateDailyBucket(todayKey).messages += 1;
  incrAllTimeAndDaily(
    REDIS_KEYS.totalMessages,
    getDailyRedisKeys(todayKey).messages,
    'messages'
  );
}

function recordReportStat() {
  analytics.totalReports += 1;
  if (redis) {
    void redis.incr(REDIS_KEYS.totalReports).catch((err) => {
      handleRedisError('incr total_reports', err);
    });
  }
}

function recordTimeoutStat() {
  analytics.totalTimeouts += 1;
  if (redis) {
    void redis.incr(REDIS_KEYS.totalTimeouts).catch((err) => {
      handleRedisError('incr total_timeouts', err);
    });
  }
}

function pruneMemoryModeration() {
  const now = Date.now();
  for (const [key, bucket] of memoryReports.entries()) {
    if (bucket.expiresAt <= now) {
      memoryReports.delete(key);
    }
  }
  for (const [key, expiresAt] of memoryTimeouts.entries()) {
    if (expiresAt <= now) {
      memoryTimeouts.delete(key);
    }
  }
}

async function getTimeoutStatus(clientHash: string): Promise<{
  restricted: boolean;
  remainingMinutes: number;
  expiresAt: number;
}> {
  pruneMemoryModeration();
  const timeoutKey = `timeout:${clientHash}`;

  if (redis) {
    try {
      const ttl = await redis.ttl(timeoutKey);
      if (typeof ttl === 'number' && ttl > 0) {
        const expiresAt = Date.now() + ttl * 1000;
        memoryTimeouts.set(clientHash, expiresAt);
        return {
          restricted: true,
          remainingMinutes: Math.max(1, Math.ceil(ttl / 60)),
          expiresAt,
        };
      }
      memoryTimeouts.delete(clientHash);
      return { restricted: false, remainingMinutes: 0, expiresAt: 0 };
    } catch (err) {
      handleRedisError('ttl timeout check', err);
    }
  }

  const expiresAt = memoryTimeouts.get(clientHash) || 0;
  if (expiresAt > Date.now()) {
    return {
      restricted: true,
      remainingMinutes: Math.max(1, Math.ceil((expiresAt - Date.now()) / 60000)),
      expiresAt,
    };
  }
  memoryTimeouts.delete(clientHash);
  return { restricted: false, remainingMinutes: 0, expiresAt: 0 };
}

async function recordUniqueReport(
  targetHash: string,
  reporterHash: string
): Promise<number> {
  pruneMemoryModeration();
  const reportKey = `reports:${targetHash}`;

  if (redis) {
    try {
      await redis.sadd(reportKey, reporterHash);
      await redis.expire(reportKey, REPORT_WINDOW_SECONDS);
      const count = await redis.scard(reportKey);
      return Number(count) || 1;
    } catch (err) {
      handleRedisError('record unique report', err);
    }
  }

  const now = Date.now();
  let bucket = memoryReports.get(targetHash);
  if (!bucket || bucket.expiresAt <= now) {
    bucket = {
      reporters: new Set<string>(),
      expiresAt: now + REPORT_WINDOW_SECONDS * 1000,
    };
    memoryReports.set(targetHash, bucket);
  }
  bucket.reporters.add(reporterHash);
  bucket.expiresAt = now + REPORT_WINDOW_SECONDS * 1000;
  return bucket.reporters.size;
}

async function triggerTargetTimeout(targetHash: string): Promise<number> {
  const expiresAt = Date.now() + TIMEOUT_DURATION_SECONDS * 1000;
  memoryTimeouts.set(targetHash, expiresAt);
  memoryReports.delete(targetHash);
  recordTimeoutStat();

  if (redis) {
    try {
      await redis.set(`timeout:${targetHash}`, '1', { ex: TIMEOUT_DURATION_SECONDS });
      await redis.del(`reports:${targetHash}`);
    } catch (err) {
      handleRedisError('set timeout', err);
    }
  }

  return expiresAt;
}

function emitTimeoutNotice(
  socket: Socket,
  remainingMinutes: number,
  expiresAt: number,
  message = TIMEOUT_MESSAGE
) {
  socket.emit('chat_timeout', {
    message,
    remainingMinutes: Math.max(1, remainingMinutes),
    expiresAt,
  });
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
    reportedBy: new Set<string>(),
    lastIcebreakerText: null,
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
  const ipSalt =
    cleanEnvValue(process.env.IP_SALT) ||
    cleanEnvValue(process.env.ADMIN_SECRET) ||
    FALLBACK_HASH_SALT;
  const jwtSecret = cleanEnvValue(process.env.JWT_SECRET) || FALLBACK_JWT_SECRET;
  const brevoApiKey = cleanEnvValue(process.env.BREVO_API_KEY);
  const senderEmail = cleanEnvValue(process.env.SENDER_EMAIL);
  const brevoConfigured = brevoApiKey.length > 0 && senderEmail.length > 0;

  const pruneMemoryAuth = () => {
    const now = Date.now();
    for (const [k, v] of memoryOtps.entries()) {
      if (v.expiresAt <= now) memoryOtps.delete(k);
    }
    for (const [k, exp] of memoryOtpSendRl.entries()) {
      if (exp <= now) memoryOtpSendRl.delete(k);
    }
    for (const [k, bucket] of memoryOtpVerifyRl.entries()) {
      if (bucket.expiresAt <= now) memoryOtpVerifyRl.delete(k);
    }
  };

  const getReqIpHash = (req: express.Request): string => {
    const forwardedHeader = req.headers['x-forwarded-for'];
    const forwardedRaw = Array.isArray(forwardedHeader)
      ? forwardedHeader[0]
      : forwardedHeader;
    const rawIp =
      (typeof forwardedRaw === 'string' && forwardedRaw.split(',')[0]?.trim()) ||
      req.socket.remoteAddress ||
      'unknown';
    return sha256Salted(rawIp, ipSalt);
  };

  const getRequestVerifiedStatus = (req: express.Request) => {
    const bearer = extractBearerToken(req.headers.authorization);
    const cookieToken = parseCookieValue(req.headers.cookie, VERIFIED_COOKIE_NAME);
    const candidate = bearer || cookieToken;
    return verifyAnonymousJwt(candidate, jwtSecret);
  };

  const checkAndSetSendCooldown = async (
    key: string
  ): Promise<{ allowed: boolean; retryAfterSeconds: number }> => {
    pruneMemoryAuth();
    const now = Date.now();

    if (redis) {
      try {
        const res = await redis.set(key, '1', {
          nx: true,
          ex: OTP_SEND_COOLDOWN_SECONDS,
        });
        if (res === 'OK') {
          memoryOtpSendRl.set(key, now + OTP_SEND_COOLDOWN_SECONDS * 1000);
          return { allowed: true, retryAfterSeconds: 0 };
        }
        const ttl = await redis.ttl(key);
        return {
          allowed: false,
          retryAfterSeconds: Math.max(1, Number(ttl) || OTP_SEND_COOLDOWN_SECONDS),
        };
      } catch (err) {
        handleRedisError('otp send cooldown', err);
      }
    }

    const existingExp = memoryOtpSendRl.get(key) || 0;
    if (existingExp > now) {
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil((existingExp - now) / 1000)),
      };
    }
    memoryOtpSendRl.set(key, now + OTP_SEND_COOLDOWN_SECONDS * 1000);
    return { allowed: true, retryAfterSeconds: 0 };
  };

  const clearSendCooldown = async (key: string) => {
    memoryOtpSendRl.delete(key);
    if (redis) {
      try {
        await redis.del(key);
      } catch (err) {
        handleRedisError('otp clear cooldown', err);
      }
    }
  };

  const checkVerifyRateLimit = async (ipHash: string): Promise<boolean> => {
    pruneMemoryAuth();
    const rlKey = `otp_verify_rl:${ipHash}`;
    if (redis) {
      try {
        const count = Number(await redis.incr(rlKey)) || 1;
        if (count === 1) {
          await redis.expire(rlKey, OTP_VERIFY_WINDOW_SECONDS);
        }
        return count <= OTP_VERIFY_MAX_PER_IP;
      } catch (err) {
        handleRedisError('otp verify rl', err);
      }
    }
    const now = Date.now();
    let bucket = memoryOtpVerifyRl.get(rlKey);
    if (!bucket || bucket.expiresAt <= now) {
      bucket = { count: 0, expiresAt: now + OTP_VERIFY_WINDOW_SECONDS * 1000 };
      memoryOtpVerifyRl.set(rlKey, bucket);
    }
    bucket.count += 1;
    return bucket.count <= OTP_VERIFY_MAX_PER_IP;
  };

  const storeOtpEntry = async (emailHash: string, otpHash: string) => {
    const key = `otp:${emailHash}`;
    const attemptsKey = `otp_attempts:${emailHash}`;
    const entry: MemoryOtpEntry = {
      otpHash,
      attempts: 0,
      expiresAt: Date.now() + OTP_TTL_SECONDS * 1000,
    };
    memoryOtps.set(key, entry);
    if (redis) {
      try {
        await Promise.all([
          redis.set(key, JSON.stringify({ h: otpHash, a: 0 }), { ex: OTP_TTL_SECONDS }),
          redis.del(attemptsKey),
        ]);
      } catch (err) {
        handleRedisError('otp store', err);
      }
    }
  };

  const loadOtpEntry = async (
    emailHash: string
  ): Promise<{ otpHash: string; attempts: number; ttlSeconds: number } | null> => {
    pruneMemoryAuth();
    const key = `otp:${emailHash}`;
    const attemptsKey = `otp_attempts:${emailHash}`;
    if (redis) {
      try {
        const [raw, ttl, atomicAttempts] = await Promise.all([
          redis.get<string | { h?: string; a?: number }>(key),
          redis.ttl(key),
          redis.get<number | string>(attemptsKey),
        ]);
        if (!raw) return null;
        const parsed =
          typeof raw === 'string'
            ? (JSON.parse(raw) as { h?: string; a?: number })
            : raw;
        if (typeof parsed?.h !== 'string') return null;
        const attempts = Math.max(Number(parsed.a) || 0, Number(atomicAttempts) || 0);
        return {
          otpHash: parsed.h,
          attempts,
          ttlSeconds: Math.max(1, Number(ttl) || OTP_TTL_SECONDS),
        };
      } catch (err) {
        handleRedisError('otp load', err);
      }
    }
    const local = memoryOtps.get(key);
    if (!local || local.expiresAt <= Date.now()) {
      memoryOtps.delete(key);
      return null;
    }
    return {
      otpHash: local.otpHash,
      attempts: local.attempts,
      ttlSeconds: Math.max(1, Math.ceil((local.expiresAt - Date.now()) / 1000)),
    };
  };

  const deleteOtpEntry = async (emailHash: string) => {
    const key = `otp:${emailHash}`;
    const attemptsKey = `otp_attempts:${emailHash}`;
    memoryOtps.delete(key);
    if (redis) {
      try {
        await Promise.all([redis.del(key), redis.del(attemptsKey)]);
      } catch (err) {
        handleRedisError('otp delete', err);
      }
    }
  };

  const incrementOtpAttempts = async (
    emailHash: string,
    ttlSeconds: number
  ): Promise<number> => {
    const key = `otp:${emailHash}`;
    const attemptsKey = `otp_attempts:${emailHash}`;
    const existing = memoryOtps.get(key);
    let localCount = 1;
    if (existing) {
      existing.attempts += 1;
      localCount = existing.attempts;
    }
    if (redis) {
      try {
        const count = Number(await redis.incr(attemptsKey)) || localCount;
        if (count === 1) {
          await redis.expire(attemptsKey, Math.max(1, ttlSeconds));
        }
        return count;
      } catch (err) {
        handleRedisError('otp incr attempts', err);
      }
    }
    return localCount;
  };

  const PRODUCTION_ORIGIN = 'https://mbstustrangers.onrender.com';
  const isProductionEnv =
    process.env.NODE_ENV === 'production' || process.env.RENDER === 'true';

  const app = express();
  app.use('/api', express.json({ limit: '16kb' }));
  const httpServer = createServer(app);
  const io = new Server(httpServer, {
    cors: {
      origin: PRODUCTION_ORIGIN,
      methods: ['GET', 'POST'],
      credentials: true,
    },
    allowRequest: (req, callback) => {
      const origin = req.headers.origin;
      if (!origin) {
        callback(null, true);
        return;
      }
      if (origin === PRODUCTION_ORIGIN) {
        callback(null, true);
        return;
      }
      if (isProductionEnv) {
        callback(null, false);
        return;
      }
      try {
        const originHost = new URL(origin).host;
        const forwardedHost = Array.isArray(req.headers['x-forwarded-host'])
          ? req.headers['x-forwarded-host'][0]
          : req.headers['x-forwarded-host'];
        const expectedHost = (forwardedHost || req.headers.host || '').split(',')[0]?.trim();
        callback(null, Boolean(expectedHost) && originHost === expectedHost);
      } catch {
        callback(null, false);
      }
    },
    pingInterval: 20000,
    pingTimeout: 15000,
  });

  io.use((socket, next) => {
    const authToken =
      typeof socket.handshake.auth?.token === 'string'
        ? socket.handshake.auth.token
        : null;
    const bearer = extractBearerToken(
      typeof socket.handshake.headers.authorization === 'string'
        ? socket.handshake.headers.authorization
        : undefined
    );
    const cookieToken = parseCookieValue(
      socket.handshake.headers.cookie,
      VERIFIED_COOKIE_NAME
    );

    const check = verifyAnonymousJwt(authToken || bearer || cookieToken, jwtSecret);
    if (!check.valid) {
      socket.data.verified = false;
      next(new Error('AUTH_REQUIRED'));
      return;
    }

    socket.data.verified = true;
    next();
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

  app.get('/api/auth/status', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const verified = getRequestVerifiedStatus(req);
    res.json({
      verified: verified.valid,
      expiresAt: verified.valid ? verified.expiresAt : null,
      emailConfigured: brevoConfigured,
      online: io.of('/').sockets.size,
    });
  });

  app.post('/api/auth/send-otp', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');

    const normalizedEmail = normalizeMbstuEmail(req.body?.email);
    if (!normalizedEmail) {
      res.status(400).json({
        error: 'Only valid @mbstu.ac.bd student email addresses are allowed.',
      });
      return;
    }

    if (!brevoConfigured) {
      res.status(503).json({
        error:
          'Email verification service is not configured yet. Please set BREVO_API_KEY and SENDER_EMAIL on the server.',
      });
      return;
    }

    const emailHash = sha256Salted(normalizedEmail, ipSalt);
    const ipHash = getReqIpHash(req);
    const emailRlKey = `otp_rl:email:${emailHash}`;
    const ipRlKey = `otp_rl:ip:${ipHash}`;

    const ipCheck = await checkAndSetSendCooldown(ipRlKey);
    if (!ipCheck.allowed) {
      res.status(429).json({
        error: `Please wait ${ipCheck.retryAfterSeconds}s before requesting another code.`,
        retryAfterSeconds: ipCheck.retryAfterSeconds,
      });
      return;
    }

    const emailCheck = await checkAndSetSendCooldown(emailRlKey);
    if (!emailCheck.allowed) {
      res.status(429).json({
        error: `Please wait ${emailCheck.retryAfterSeconds}s before requesting another code.`,
        retryAfterSeconds: emailCheck.retryAfterSeconds,
      });
      return;
    }

    const otp = generateSixDigitOtp();
    const otpHash = sha256Salted(otp, jwtSecret);
    await storeOtpEntry(emailHash, otpHash);

    const delivery = await sendOtpEmailViaBrevo({
      apiKey: brevoApiKey,
      senderEmail,
      to: normalizedEmail,
      otp,
    });

    if (!delivery.ok) {
      await deleteOtpEntry(emailHash);
      await clearSendCooldown(emailRlKey);
      await clearSendCooldown(ipRlKey);
      res.status(delivery.status).json({ error: delivery.message });
      return;
    }

    res.json({ ok: true, expiresInSeconds: OTP_TTL_SECONDS });
  });

  app.post('/api/auth/verify-otp', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');

    const ipHash = getReqIpHash(req);
    const allowedIp = await checkVerifyRateLimit(ipHash);
    if (!allowedIp) {
      res.status(429).json({
        error: 'Too many verification attempts. Please wait a few minutes and try again.',
      });
      return;
    }

    const normalizedEmail = normalizeMbstuEmail(req.body?.email);
    const rawOtp = typeof req.body?.otp === 'string' ? req.body.otp.trim() : '';
    if (!normalizedEmail || !/^\d{6}$/.test(rawOtp)) {
      res.status(400).json({ error: 'Invalid or expired verification code.' });
      return;
    }

    const emailHash = sha256Salted(normalizedEmail, ipSalt);
    const stored = await loadOtpEntry(emailHash);
    if (!stored) {
      res.status(400).json({ error: 'Invalid or expired verification code.' });
      return;
    }

    if (stored.attempts >= OTP_MAX_ATTEMPTS) {
      await deleteOtpEntry(emailHash);
      res.status(429).json({
        error: 'Too many wrong attempts. Please request a new verification code.',
      });
      return;
    }

    const providedOtpHash = sha256Salted(rawOtp, jwtSecret);
    if (!constantTimeEqualHex(providedOtpHash, stored.otpHash)) {
      const nextAttempts = await incrementOtpAttempts(emailHash, stored.ttlSeconds);
      if (nextAttempts >= OTP_MAX_ATTEMPTS) {
        await deleteOtpEntry(emailHash);
        res.status(429).json({
          error: 'Too many wrong attempts. Please request a new verification code.',
        });
        return;
      }
      res.status(400).json({ error: 'Invalid or expired verification code.' });
      return;
    }

    // Immediately erase the one-time code and issue an anonymous 14-day JWT ({ verified: true })
    await deleteOtpEntry(emailHash);
    const { token, expiresAt } = signAnonymousJwt(jwtSecret);
    res.setHeader('Set-Cookie', buildVerifiedCookieHeader(token));
    res.json({ token, expiresAt });
  });

  app.get('/admin-stats', async (req, res) => {
    const adminKey = cleanEnvValue(process.env.ADMIN_SECRET);
    const providedKey = String(req.query.key || req.headers['x-admin-key'] || '').trim();
    if (!adminKey || !timingSafeEqualString(providedKey, adminKey)) {
      res.status(403).type('text/plain').send('Forbidden');
      return;
    }

    const onlineNow = io.of('/').sockets.size;
    const todayKey = getDhakaDateKey();
    const dailyKeys = getDailyRedisKeys(todayKey);
    const todayBucket = dailyMemoryStats.get(todayKey) || {
      visits: 0,
      matches: 0,
      messages: 0,
    };

    let totalVisits = analytics.totalVisits;
    let totalMatches = analytics.totalMatches;
    let totalMessages = analytics.totalMessages;
    let todayVisits = todayBucket.visits;
    let todayMatches = todayBucket.matches;
    let todayMessages = todayBucket.messages;
    let totalReports = analytics.totalReports;
    let totalTimeouts = analytics.totalTimeouts;
    let peakOnline = Math.max(analytics.peakOnline, onlineNow);
    let persistenceLabel = redisFallbackNotice || 'In-memory counters only';

    if (redis) {
      try {
        const [
          visitsRaw,
          matchesRaw,
          messagesRaw,
          todayVisitsRaw,
          todayMatchesRaw,
          todayMessagesRaw,
          peakRaw,
          reportsRaw,
          timeoutsRaw,
        ] = await redis.mget<
          [
            number | string | null,
            number | string | null,
            number | string | null,
            number | string | null,
            number | string | null,
            number | string | null,
            number | string | null,
            number | string | null,
            number | string | null,
          ]
        >(
          REDIS_KEYS.totalVisits,
          REDIS_KEYS.totalMatches,
          REDIS_KEYS.totalMessages,
          dailyKeys.visits,
          dailyKeys.matches,
          dailyKeys.messages,
          REDIS_KEYS.peakOnline,
          REDIS_KEYS.totalReports,
          REDIS_KEYS.totalTimeouts
        );

        totalVisits = Number(visitsRaw) || 0;
        totalMatches = Number(matchesRaw) || 0;
        totalMessages = Number(messagesRaw) || 0;
        todayVisits = Number(todayVisitsRaw) || 0;
        todayMatches = Number(todayMatchesRaw) || 0;
        todayMessages = Number(todayMessagesRaw) || 0;
        totalReports = Number(reportsRaw) || 0;
        totalTimeouts = Number(timeoutsRaw) || 0;

        const storedPeak = Number(peakRaw) || 0;
        if (onlineNow > storedPeak) {
          peakOnline = onlineNow;
          await redis.set(REDIS_KEYS.peakOnline, onlineNow);
        } else {
          peakOnline = storedPeak;
        }
        analytics.peakOnline = Math.max(analytics.peakOnline, peakOnline);
        persistenceLabel = 'Persisted in Upstash Redis (daily keys auto-expire in 30d)';
      } catch (err) {
        handleRedisError('/admin-stats fetch', err);
        persistenceLabel = redisFallbackNotice || persistenceLabel;
        analytics.peakOnline = peakOnline;
      }
    } else {
      analytics.peakOnline = peakOnline;
    }

    const statsPayload = {
      todayKey,
      todayVisits,
      todayMatches,
      todayMessages,
      totalVisits,
      onlineNow,
      waitingInQueue: waitingQueue.length,
      activeChats: activeRooms.size,
      totalMatches,
      totalMessages,
      totalReports,
      totalTimeouts,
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
      background: #071412;
      color: #f1f5f9;
      min-height: 100dvh;
      padding: 20px 16px 32px;
    }
    .wrap { max-width: 780px; margin: 0 auto; }
    .top {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      justify-content: space-between;
      gap: 8px;
      padding-bottom: 16px;
      margin-bottom: 22px;
      border-bottom: 1px solid #16302b;
    }
    h1 { font-size: 18px; font-weight: 700; color: #2dd4bf; }
    .meta { font-size: 12px; color: #94a3b8; font-variant-numeric: tabular-nums; }
    .section-title {
      font-size: 12px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: #5eead4;
      margin: 20px 0 10px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .section-title span.sub {
      font-weight: 500;
      text-transform: none;
      letter-spacing: 0;
      color: #94a3b8;
      font-variant-numeric: tabular-nums;
    }
    .compare-grid {
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 12px;
    }
    @media (max-width: 480px) {
      .compare-grid { grid-template-columns: 1fr; }
    }
    .compare-card {
      background: rgba(15, 32, 30, 0.85);
      border: 1px solid rgba(45, 212, 191, 0.18);
      border-radius: 14px;
      padding: 16px;
    }
    .compare-head {
      font-size: 12px;
      color: #94a3b8;
      margin-bottom: 12px;
      font-weight: 500;
    }
    .compare-row {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
      align-items: end;
    }
    .metric-col + .metric-col {
      border-left: 1px solid #1e3531;
      padding-left: 12px;
    }
    .sublabel {
      font-size: 11px;
      color: #94a3b8;
      margin-bottom: 4px;
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
      gap: 12px;
    }
    .card {
      background: rgba(15, 32, 30, 0.85);
      border: 1px solid #1e3531;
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
    .val.warn { color: #fbbf24; }
    .foot {
      margin-top: 22px;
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

    <div class="section-title">
      <span>Live Now</span>
    </div>
    <div class="grid">
      <div class="card"><div class="label">Online Now</div><div class="val accent" id="onlineNow">${statsPayload.onlineNow}</div></div>
      <div class="card"><div class="label">Peak Online</div><div class="val" id="peakOnline">${statsPayload.peakOnline}</div></div>
      <div class="card"><div class="label">Waiting in Queue</div><div class="val" id="waitingInQueue">${statsPayload.waitingInQueue}</div></div>
      <div class="card"><div class="label">Active Chats</div><div class="val" id="activeChats">${statsPayload.activeChats}</div></div>
    </div>

    <div class="section-title">
      <span>Daily vs. All-Time</span>
      <span class="sub">BD Date (UTC+6): <strong id="todayKey">${statsPayload.todayKey}</strong></span>
    </div>
    <div class="compare-grid">
      <div class="compare-card" style="grid-column: 1 / -1;">
        <div class="compare-head">Visits</div>
        <div class="compare-row">
          <div class="metric-col">
            <div class="sublabel">Today's Visits (BD Time)</div>
            <div class="val accent" id="todayVisits">${statsPayload.todayVisits}</div>
          </div>
          <div class="metric-col">
            <div class="sublabel">All-Time Visits</div>
            <div class="val" id="totalVisits">${statsPayload.totalVisits}</div>
          </div>
        </div>
      </div>

      <div class="compare-card">
        <div class="compare-head">Matches</div>
        <div class="compare-row">
          <div class="metric-col">
            <div class="sublabel">Today (BD)</div>
            <div class="val accent" id="todayMatches">${statsPayload.todayMatches}</div>
          </div>
          <div class="metric-col">
            <div class="sublabel">All-Time</div>
            <div class="val" id="totalMatches">${statsPayload.totalMatches}</div>
          </div>
        </div>
      </div>

      <div class="compare-card">
        <div class="compare-head">Messages</div>
        <div class="compare-row">
          <div class="metric-col">
            <div class="sublabel">Today (BD)</div>
            <div class="val accent" id="todayMessages">${statsPayload.todayMessages}</div>
          </div>
          <div class="metric-col">
            <div class="sublabel">All-Time</div>
            <div class="val" id="totalMessages">${statsPayload.totalMessages}</div>
          </div>
        </div>
      </div>
    </div>

    <div class="section-title">
      <span>Moderation &amp; Server</span>
    </div>
    <div class="grid">
      <div class="card"><div class="label">Total Reports</div><div class="val warn" id="totalReports">${statsPayload.totalReports}</div></div>
      <div class="card"><div class="label">Total Timeouts</div><div class="val warn" id="totalTimeouts">${statsPayload.totalTimeouts}</div></div>
      <div class="card"><div class="label">Uptime (sec)</div><div class="val" id="uptimeSeconds">${statsPayload.uptimeSeconds}</div></div>
    </div>

    <div class="foot">
      <span>${persistenceLabel} · Live rooms in memory · No private chat data or raw IPs stored</span>
    </div>
  </div>
  <script>
    (function () {
      var keys = ['todayKey','todayVisits','todayMatches','todayMessages','onlineNow','peakOnline','waitingInQueue','activeChats','totalVisits','totalMatches','totalMessages','totalReports','totalTimeouts','uptimeSeconds','updatedAt'];
      var currentKey = new URLSearchParams(window.location.search).get('key') || '';
      setInterval(function () {
        fetch('/admin-stats?key=' + encodeURIComponent(currentKey) + '&format=json', { cache: 'no-store' })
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
    const clientHash = getClientHash(socket);

    void getTimeoutStatus(clientHash).then((status) => {
      if (status.restricted && socket.connected) {
        emitTimeoutNotice(
          socket,
          status.remainingMinutes,
          status.expiresAt,
          `You are temporarily restricted for ${status.remainingMinutes} more minute${status.remainingMinutes === 1 ? '' : 's'} due to multiple reports.`
        );
      }
    });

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

    socket.on('queue:join', async (payload: { faculty?: FacultyTag; clientId?: string }) => {
      if (!socket.data.verified) {
        socket.emit('auth:required');
        return;
      }
      const timeoutStatus = await getTimeoutStatus(clientHash);
      if (timeoutStatus.restricted) {
        removeFromQueue(socket.id);
        clearPendingTokenWaitersForSocket(socket.id);
        emitTimeoutNotice(
          socket,
          timeoutStatus.remainingMinutes,
          timeoutStatus.expiresAt,
          `You are temporarily restricted for ${timeoutStatus.remainingMinutes} more minute${timeoutStatus.remainingMinutes === 1 ? '' : 's'} due to multiple reports.`
        );
        return;
      }

      if (!socket.connected) return;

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
        if (!socket.data.verified) {
          socket.emit('auth:required');
          return;
        }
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

    socket.on('chat:icebreaker', () => {
      if (!socket.data.verified) {
        socket.emit('auth:required');
        return;
      }
      const roomId = socketToRoom.get(socket.id);
      if (!roomId) return;
      const room = activeRooms.get(roomId);
      if (!room) return;

      const now = Date.now();
      const lastSentAt = socketIcebreakerLastAt.get(socket.id) || 0;
      if (now - lastSentAt < ICEBREAKER_COOLDOWN_MS) return;
      socketIcebreakerLastAt.set(socket.id, now);

      const picked = pickRandomIcebreaker(room.lastIcebreakerText);
      room.lastIcebreakerText = picked.en;

      const icebreakerMsg: ServerMessagePayload = {
        id: crypto.randomUUID(),
        senderClientId: 'system',
        type: 'icebreaker',
        text: picked.en,
        timestamp: now,
        masked: false,
        reactions: {},
      };

      // Broadcast curated plain-text question to both matched strangers
      // Intentionally excluded from report/abuse checks and friend-gate message counts
      io.to(roomId).emit('chat:message', {
        ...icebreakerMsg,
        sender: 'system',
      });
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

    socket.on('friend:reconnect', async (payload: { token?: string; faculty?: FacultyTag }) => {
      if (!socket.data.verified) {
        socket.emit('auth:required');
        return;
      }
      const timeoutStatus = await getTimeoutStatus(clientHash);
      if (timeoutStatus.restricted) {
        removeFromQueue(socket.id);
        clearPendingTokenWaitersForSocket(socket.id);
        emitTimeoutNotice(
          socket,
          timeoutStatus.remainingMinutes,
          timeoutStatus.expiresAt,
          `You are temporarily restricted for ${timeoutStatus.remainingMinutes} more minute${timeoutStatus.remainingMinutes === 1 ? '' : 's'} due to multiple reports.`
        );
        return;
      }

      if (!socket.connected) return;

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

    socket.on(
      'friend:accept_reconnect',
      async (payload: { token?: string; faculty?: FacultyTag }) => {
        if (!socket.data.verified) {
          socket.emit('auth:required');
          return;
        }
        const timeoutStatus = await getTimeoutStatus(clientHash);
        if (timeoutStatus.restricted) {
          emitTimeoutNotice(
            socket,
            timeoutStatus.remainingMinutes,
            timeoutStatus.expiresAt,
            `You are temporarily restricted for ${timeoutStatus.remainingMinutes} more minute${timeoutStatus.remainingMinutes === 1 ? '' : 's'} due to multiple reports.`
          );
          return;
        }

        if (!socket.connected) return;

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

    const handleReportStranger = async () => {
      const roomId = socketToRoom.get(socket.id);
      if (!roomId) return;
      const room = activeRooms.get(roomId);
      if (!room) return;

      // Allow reporting a matched partner at most once per match
      if (room.reportedBy.has(socket.id)) return;
      room.reportedBy.add(socket.id);

      const [u1, u2] = room.users;
      const partnerId = u1 === socket.id ? u2 : u1;
      const partnerSocket = io.sockets.sockets.get(partnerId);
      const targetHash = partnerSocket
        ? getClientHash(partnerSocket)
        : socketToClientHash.get(partnerId) || room.clientIds[partnerId] || partnerId;

      recordReportStat();
      const uniqueReportCount = await recordUniqueReport(targetHash, clientHash);
      const shouldTimeout = uniqueReportCount >= REPORT_THRESHOLD;

      let timeoutExpiresAt = 0;
      if (shouldTimeout) {
        timeoutExpiresAt = await triggerTargetTimeout(targetHash);
      }

      // Immediately end the match without persisting any messages or raw IPs
      destroyRoom(
        io,
        roomId,
        socket.id,
        'reported_by_self',
        shouldTimeout ? 'restricted' : 'reported_by_partner'
      );

      socket.emit('report_confirmed', { message: REPORT_CONFIRM_MESSAGE });

      if (shouldTimeout && partnerSocket && partnerSocket.connected) {
        removeFromQueue(partnerSocket.id);
        clearPendingTokenWaitersForSocket(partnerSocket.id);
        emitTimeoutNotice(partnerSocket, 30, timeoutExpiresAt, TIMEOUT_MESSAGE);
      }
    };

    socket.on('report_stranger', () => {
      void handleReportStranger();
    });

    socket.on('chat:report', () => {
      void handleReportStranger();
    });

    socket.on('disconnect', () => {
      removeFromQueue(socket.id);
      clearPendingTokenWaitersForSocket(socket.id);
      socketSavedTokens.delete(socket.id);
      socketToClientId.delete(socket.id);
      socketToClientHash.delete(socket.id);
      socketToFaculty.delete(socket.id);
      socketIcebreakerLastAt.delete(socket.id);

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
