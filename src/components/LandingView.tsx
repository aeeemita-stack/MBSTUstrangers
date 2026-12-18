import { ArrowRight, Clock, Lock, MessageSquare, ShieldCheck, UserCheck } from 'lucide-react';
import { EmailVerificationCard } from './EmailVerificationCard';
import { PWAInstallBanner } from './PWAInstallBanner';
import type { ChatTimeoutPayload, SavedFriend } from '../types/chat';

interface LandingViewProps {
  onlineCount: number;
  isConnected: boolean;
  hasConnectedOnce?: boolean;
  isSlowColdStart?: boolean;
  authStatus?: 'checking' | 'unverified' | 'verified';
  emailConfigured?: boolean;
  onVerified?: (token: string, expiresAt: number) => void;
  savedFriends: SavedFriend[];
  onlineFriendTokens: Set<string>;
  timeoutInfo?: ChatTimeoutPayload | null;
  onStartChat: () => void;
  onReconnectFriend: (friend: SavedFriend) => void;
  onOpenFriendsDrawer: () => void;
}

export function LandingView({
  onlineCount,
  isConnected,
  hasConnectedOnce = true,
  isSlowColdStart = false,
  authStatus = 'verified',
  emailConfigured = true,
  onVerified,
  savedFriends,
  onlineFriendTokens,
  timeoutInfo = null,
  onStartChat,
  onReconnectFriend,
  onOpenFriendsDrawer,
}: LandingViewProps) {
  const isTimedOut = Boolean(timeoutInfo && timeoutInfo.remainingMinutes > 0);
  const isVerified = authStatus === 'verified';
  const showConnectingState = isVerified && !isConnected && !hasConnectedOnce;
  return (
    <main className="flex-1 px-4 sm:px-6 py-6 sm:py-10">
      <div className="max-w-5xl mx-auto">
        {/* Centered MBSTU Crest */}
        <div className="flex flex-col items-center justify-center mb-5 sm:mb-6">
          <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-2xl bg-white border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden flex items-center justify-center">
            <img
              src="/assets/aistudio/Logo_cd53652b.png"
              alt="Mawlana Bhashani Science and Technology University (MBSTU) Logo"
              className="w-full h-full object-contain scale-[1.85]"
              referrerPolicy="no-referrer"
            />
          </div>
        </div>

        <PWAInstallBanner />

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-stretch">
          {/* Primary Matching Card */}
        <section className="lg:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131c26] p-6 sm:p-8 flex flex-col justify-between shadow-xs">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mb-4">
              <span className="inline-flex items-center gap-1.5 font-medium text-teal-700 dark:text-teal-400">
                <span
                  className={`w-2 h-2 rounded-full ${
                    isConnected || (!isVerified && onlineCount >= 0)
                      ? 'bg-emerald-500'
                      : 'bg-amber-500 animate-pulse'
                  }`}
                  aria-hidden="true"
                />
                {showConnectingState ? (
                  <span>
                    {isSlowColdStart ? 'Waking server...' : 'Connecting...'}
                  </span>
                ) : (
                  <>
                    <span
                      key={onlineCount}
                      className="inline-block font-mono-num animate-count-pop"
                    >
                      {onlineCount}
                    </span>
                    <span>Students Online</span>
                  </>
                )}
              </span>
              <span aria-hidden="true">·</span>
              <span>@mbstu.ac.bd Only</span>
              <span aria-hidden="true">·</span>
              <span>Text Only</span>
            </div>

            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-slate-100 text-balance leading-tight">
              Anonymous 1-on-1 campus chat for MBSTU students.
            </h1>

            <p className="mt-3 text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed">
              মাভাবিপ্রবির শিক্ষার্থীদের জন্য সম্পূর্ণ পরিচয়হীন আড্ডার জায়গা। কোনো অ্যাকাউন্ট ছাড়াই
              সরাসরি চ্যাট শুরু করুন—চ্যাট শেষ হলে সবকিছু মেমোরি থেকে মুছে যায়।
            </p>
          </div>

          <div className="mt-8 pt-5 border-t border-slate-100 dark:border-slate-800">
            {authStatus === 'checking' ? (
              <div className="py-3 text-center text-xs text-slate-500 dark:text-slate-400">
                Checking verification status...
              </div>
            ) : !isVerified && onVerified ? (
              <EmailVerificationCard
                emailConfigured={emailConfigured}
                onVerified={onVerified}
              />
            ) : isTimedOut && timeoutInfo ? (
              <div
                role="status"
                aria-live="polite"
                className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/80 dark:bg-amber-950/30 px-4 py-3.5 flex items-start gap-3"
              >
                <Clock className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium text-amber-900 dark:text-amber-200 leading-snug">
                    {timeoutInfo.message}
                  </p>
                  <p className="text-xs text-amber-700/90 dark:text-amber-300/90 mt-1 font-mono-num">
                    Try again in {timeoutInfo.remainingMinutes}{' '}
                    {timeoutInfo.remainingMinutes === 1 ? 'minute' : 'minutes'}.
                  </p>
                </div>
              </div>
            ) : (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Phone numbers, emails, links, and abusive words are automatically masked.
                </p>
                <button
                  type="button"
                  onClick={onStartChat}
                  disabled={!isConnected}
                  className="min-h-[48px] px-6 py-3 rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-500 dark:hover:bg-teal-400 text-white dark:text-slate-950 font-semibold text-sm inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
                >
                  <span>{isConnected ? 'Start Chat' : 'Connecting...'}</span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            )}
          </div>
        </section>

        {/* Secondary Column: Reconnect Friends + Safety Highlights */}
        <aside className="lg:col-span-5 flex flex-col gap-6">
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131c26] p-6 shadow-xs">
            <div className="flex items-center justify-between gap-2 mb-4">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Saved Friends (Browser Only)
              </h2>
              {savedFriends.length > 0 && (
                <button
                  type="button"
                  onClick={onOpenFriendsDrawer}
                  className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline whitespace-nowrap"
                >
                  Manage all ({savedFriends.length})
                </button>
              )}
            </div>

            {savedFriends.length === 0 ? (
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                Once both you and a stranger send at least{' '}
                <strong className="font-semibold text-slate-800 dark:text-slate-100">
                  10 messages
                </strong>
                , an Add Friend button unlocks to save a private reconnection token in your browser.
              </p>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                {savedFriends.slice(0, 3).map((friend) => {
                  const isOnline = onlineFriendTokens.has(friend.token);
                  return (
                    <li
                      key={friend.token}
                      className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                          {friend.alias}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          <span>{friend.faculty}</span>
                          <span aria-hidden="true"> · </span>
                          <span
                            className={
                              isOnline
                                ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                                : 'text-slate-400 dark:text-slate-500'
                            }
                          >
                            {isOnline ? 'Online now' : 'Offline'}
                          </span>
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={() => onReconnectFriend(friend)}
                        disabled={!isVerified || !isConnected || isTimedOut}
                        className="min-h-[40px] px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 disabled:cursor-not-allowed"
                      >
                        Reconnect
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131c26] p-6 shadow-xs flex-1">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 mb-4">
              Built for Safe Campus Conversations
            </h2>
            <ul className="space-y-3.5 text-xs sm:text-sm text-slate-600 dark:text-slate-300">
              <li className="flex items-start gap-3">
                <Lock className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0 mt-0.5" />
                <span>
                  Ephemeral memory: no accounts, no chat history database, cleared immediately on skip or exit.
                </span>
              </li>
              <li className="flex items-start gap-3">
                <ShieldCheck className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0 mt-0.5" />
                <span>
                  Server-side privacy mask blocks phone numbers (01X / ০১৭), emails, links, and abusive words.
                </span>
              </li>
              <li className="flex items-start gap-3">
                <UserCheck className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0 mt-0.5" />
                <span>
                  10-message friend gate, emoji reactions, and 1-click PNG chat memory export.
                </span>
              </li>
              <li className="flex items-start gap-3">
                <MessageSquare className="w-4 h-4 text-teal-600 dark:text-teal-400 shrink-0 mt-0.5" />
                <span>
                  Full Bangla and English typing support across mobile and desktop browsers.
                </span>
              </li>
            </ul>
          </div>
        </aside>
        </div>
      </div>
    </main>
  );
}
