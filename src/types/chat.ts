export type FacultyTag =
  | 'Any'
  | 'Engineering'
  | 'Life Science'
  | 'Science'
  | 'Business'
  | 'General';

export const FACULTY_TAGS: readonly FacultyTag[] = [
  'Any',
  'Engineering',
  'Life Science',
  'Science',
  'Business',
  'General',
] as const;

export const REACTION_EMOJIS = ['👍', '❤️', '😂', '😮', '😢', '🔥'] as const;
export type ReactionEmoji = (typeof REACTION_EMOJIS)[number];

export type MessageStatus = 'sent' | 'delivered' | 'seen';

export interface ReplyContext {
  id: string;
  sender: 'me' | 'stranger';
  text: string;
}

export interface ChatMessage {
  id: string;
  sender: 'me' | 'stranger' | 'system';
  type?: 'text' | 'icebreaker';
  text: string;
  timestamp: number;
  status?: MessageStatus;
  masked?: boolean;
  replyTo?: ReplyContext;
  reactions: Record<string, ReactionEmoji[]>;
}

export interface ServerMessagePayload {
  id: string;
  tempId?: string;
  senderClientId: string;
  type?: 'text' | 'icebreaker';
  text: string;
  timestamp: number;
  status?: MessageStatus;
  masked: boolean;
  replyTo?: ReplyContext;
  reactions: Record<string, ReactionEmoji[]>;
}

export interface FriendGateState {
  myCount: number;
  partnerCount: number;
  unlocked: boolean;
  pairToken: string | null;
  partnerSaved: boolean;
  iSaved: boolean;
}

export interface SavedFriend {
  token: string;
  alias: string;
  faculty: FacultyTag;
  addedAt: number;
}

export interface MatchFoundPayload {
  roomId: string;
  partnerFaculty: FacultyTag;
  isFriendReconnect?: boolean;
}

export interface FriendReconnectInvite {
  token: string;
  fromSocketId: string;
  faculty: FacultyTag;
}

export interface ChatTimeoutPayload {
  message: string;
  remainingMinutes: number;
  expiresAt: number;
}

export interface ReportConfirmedPayload {
  message: string;
}

export type ChatPhase = 'landing' | 'waiting' | 'chatting' | 'ended';

export type EndReason =
  | 'partner_left'
  | 'partner_skipped'
  | 'self_skipped'
  | 'reported_by_self'
  | 'reported_by_partner'
  | 'restricted'
  | 'disconnected';
