import { Moon, Sun, Users, Volume2, VolumeX } from 'lucide-react';
import type { ChatPhase } from '../types/chat';

interface HeaderProps {
  phase: ChatPhase;
  theme: 'light' | 'dark';
  soundEnabled: boolean;
  onlineCount: number;
  isConnected: boolean;
  friendsCount: number;
  onlineFriendsCount: number;
  onToggleTheme: () => void;
  onToggleSound: () => void;
  onOpenFriends: () => void;
  onGoHome: () => void;
}

export function Header({
  phase,
  theme,
  soundEnabled,
  onlineCount,
  isConnected,
  friendsCount,
  onlineFriendsCount,
  onToggleTheme,
  onToggleSound,
  onOpenFriends,
  onGoHome,
}: HeaderProps) {
  const showChatOnlineBadge = phase === 'chatting' || phase === 'ended';

  return (
    <header className="sticky top-0 z-30 h-14 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-[#131c26]/95 backdrop-blur-sm transition-colors">
      <div className="max-w-5xl mx-auto h-full px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-4">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onGoHome}
            disabled={phase === 'chatting'}
            className="text-sm sm:text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap truncate text-left disabled:cursor-default hover:text-teal-700 dark:hover:text-teal-400 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500 rounded-md px-1"
            title={phase === 'chatting' ? 'MBSTU Strangers' : 'Return to home'}
          >
            MBSTU Strangers
          </button>

          {showChatOnlineBadge && (
            <span
              className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50 dark:bg-emerald-950/60 text-[11px] sm:text-xs font-medium text-emerald-700 dark:text-emerald-300 whitespace-nowrap shrink-0"
              aria-live="polite"
            >
              <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
                {isConnected && (
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                )}
                <span
                  className={`relative inline-flex rounded-full h-2 w-2 ${
                    isConnected ? 'bg-emerald-500' : 'bg-amber-500'
                  }`}
                />
              </span>
              <span key={onlineCount} className="inline-block font-mono-num animate-count-pop">
                {onlineCount}
              </span>
              <span>online</span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-0.5 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenFriends}
            className="min-h-[44px] px-2 sm:px-3 py-2 rounded-lg text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
            aria-label="Saved Friends"
          >
            <Users className="w-4 h-4 text-teal-600 dark:text-teal-400" />
            <span>Friends</span>
            <span className="font-mono-num text-slate-500 dark:text-slate-400">
              ({friendsCount})
            </span>
            {onlineFriendsCount > 0 && (
              <span className="font-mono-num px-1.5 py-0.5 rounded-md bg-teal-50 dark:bg-teal-950/70 text-teal-700 dark:text-teal-400 text-[11px]">
                {onlineFriendsCount} on
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={onToggleSound}
            className="min-h-[44px] min-w-[44px] rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
            aria-label={soundEnabled ? 'Mute message sounds' : 'Unmute message sounds'}
            title={soundEnabled ? 'Sound On' : 'Sound Muted'}
          >
            {soundEnabled ? (
              <Volume2 className="w-4 h-4" />
            ) : (
              <VolumeX className="w-4 h-4 text-slate-400 dark:text-slate-500" />
            )}
          </button>

          <button
            type="button"
            onClick={onToggleTheme}
            className="min-h-[44px] min-w-[44px] rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500"
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            title={theme === 'dark' ? 'Light mode' : 'Dark mode'}
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </div>
    </header>
  );
}
