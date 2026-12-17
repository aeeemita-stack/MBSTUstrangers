import { Moon, Sun, Users, Volume2, VolumeX } from 'lucide-react';
import type { ChatPhase } from '../types/chat';

interface HeaderProps {
  phase: ChatPhase;
  theme: 'light' | 'dark';
  soundEnabled: boolean;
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
  friendsCount,
  onlineFriendsCount,
  onToggleTheme,
  onToggleSound,
  onOpenFriends,
  onGoHome,
}: HeaderProps) {
  return (
    <header className="sticky top-0 z-30 h-14 border-b border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-[#0b1118]/90 backdrop-blur-md">
      <div className="max-w-5xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-4">
        <button
          type="button"
          onClick={onGoHome}
          disabled={phase === 'chatting'}
          className="text-base sm:text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0 text-left disabled:cursor-default hover:text-teal-700 dark:hover:text-teal-400 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 rounded-md px-1"
          title={phase === 'chatting' ? 'MBSTU Strangers' : 'Return to home'}
        >
          MBSTU Strangers
        </button>

        <div className="flex items-center gap-1 sm:gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenFriends}
            className="min-h-[44px] px-3 py-2 rounded-lg text-xs sm:text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
            aria-label="Saved Friends"
          >
            <Users className="w-4 h-4 text-teal-700 dark:text-teal-400" />
            <span>Friends</span>
            <span className="font-mono-num text-slate-500 dark:text-slate-400">
              ({friendsCount}
              {onlineFriendsCount > 0 ? ` · ${onlineFriendsCount} on` : ''})
            </span>
          </button>

          <button
            type="button"
            onClick={onToggleSound}
            className="min-h-[44px] min-w-[44px] rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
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
            className="min-h-[44px] min-w-[44px] rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors flex items-center justify-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
            title={theme === 'dark' ? 'Light mode' : 'Dark mode'}
          >
            {theme === 'dark' ? (
              <Sun className="w-4 h-4 text-amber-400" />
            ) : (
              <Moon className="w-4 h-4" />
            )}
          </button>
        </div>
      </div>
    </header>
  );
}
