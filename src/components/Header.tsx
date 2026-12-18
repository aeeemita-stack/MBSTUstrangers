import { useEffect, useRef, useState } from 'react';
import { Check, Palette, Users, Volume2, VolumeX } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';
import type { ChatPhase } from '../types/chat';

interface HeaderProps {
  phase: ChatPhase;
  soundEnabled: boolean;
  onlineCount: number;
  isConnected: boolean;
  friendsCount: number;
  onlineFriendsCount: number;
  onToggleSound: () => void;
  onOpenFriends: () => void;
  onGoHome: () => void;
}

export function Header({
  phase,
  soundEnabled,
  onlineCount,
  isConnected,
  friendsCount,
  onlineFriendsCount,
  onToggleSound,
  onOpenFriends,
  onGoHome,
}: HeaderProps) {
  const { theme, themes, setTheme } = useTheme();
  const [menuOpen, setMenuOpen] = useState(false);
  const pickerRef = useRef<HTMLDivElement | null>(null);
  const showChatOnlineBadge = phase === 'chatting' || phase === 'ended';

  useEffect(() => {
    if (!menuOpen) return;

    const handlePointerDown = (e: PointerEvent) => {
      if (pickerRef.current && !pickerRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenuOpen(false);
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [menuOpen]);

  return (
    <header
      className="sticky top-0 z-30 h-15 border-b backdrop-blur-xl theme-transition"
      style={{
        backgroundColor: 'var(--bg-header)',
        borderColor: 'var(--border-subtle)',
      }}
    >
      <div className="max-w-5xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-2 sm:gap-4">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={onGoHome}
            disabled={phase === 'chatting'}
            className="text-sm sm:text-[17px] font-bold tracking-tight whitespace-nowrap truncate text-left disabled:cursor-default theme-transition theme-focus-ring rounded-lg px-1.5 py-1 hover:opacity-85"
            style={{ color: 'var(--text-primary)' }}
            title={phase === 'chatting' ? 'MBSTU Strangers' : 'Return to home'}
          >
            MBSTU Strangers
          </button>

          {showChatOnlineBadge && (
            <span
              className="inline-flex items-center gap-1.5 text-[11px] sm:text-xs font-medium whitespace-nowrap shrink-0"
              style={{ color: 'var(--accent)' }}
              aria-live="polite"
            >
              <span style={{ color: 'var(--border-strong)' }} aria-hidden="true">
                ·
              </span>
              <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
                {isConnected && (
                  <span
                    className="animate-ping absolute inline-flex h-full w-full rounded-full opacity-60"
                    style={{ backgroundColor: 'var(--accent)' }}
                  />
                )}
                <span
                  className="relative inline-flex rounded-full h-2 w-2"
                  style={{ backgroundColor: isConnected ? 'var(--accent)' : '#FBBF24' }}
                />
              </span>
              <span key={onlineCount} className="inline-block font-mono-num animate-count-pop">
                {onlineCount}
              </span>
              <span style={{ color: 'var(--text-secondary)' }}>online</span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onOpenFriends}
            className="min-h-[42px] px-2.5 sm:px-3 py-2 rounded-xl text-xs sm:text-sm font-medium active:scale-[0.98] theme-btn-ghost theme-focus-ring flex items-center gap-1.5 whitespace-nowrap shrink-0"
            style={{ color: 'var(--text-primary)' }}
            aria-label="Saved Friends"
          >
            <Users className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            <span>Friends</span>
            <span className="font-mono-num" style={{ color: 'var(--text-secondary)' }}>
              ({friendsCount})
            </span>
            {onlineFriendsCount > 0 && (
              <span
                className="font-mono-num px-1.5 py-0.5 rounded-md text-[11px]"
                style={{
                  backgroundColor: 'var(--accent-soft)',
                  color: 'var(--accent)',
                }}
              >
                {onlineFriendsCount} on
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={onToggleSound}
            className="min-h-[42px] min-w-[42px] rounded-xl active:scale-[0.96] theme-btn-ghost theme-focus-ring flex items-center justify-center"
            aria-label={soundEnabled ? 'Mute message sounds' : 'Unmute message sounds'}
            title={soundEnabled ? 'Sound On' : 'Sound Muted'}
          >
            {soundEnabled ? (
              <Volume2 className="w-4 h-4" />
            ) : (
              <VolumeX className="w-4 h-4 opacity-60" />
            )}
          </button>

          <div ref={pickerRef} className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen((prev) => !prev)}
              className="min-h-[42px] min-w-[42px] rounded-xl active:scale-[0.96] theme-btn-ghost theme-focus-ring flex items-center justify-center"
              style={
                menuOpen
                  ? {
                      backgroundColor: 'var(--accent-soft)',
                      color: 'var(--accent)',
                    }
                  : undefined
              }
              aria-label="Choose color theme"
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              title="Theme"
            >
              <Palette className="w-4 h-4" />
            </button>

            {menuOpen && (
              <div
                role="menu"
                aria-label="Select theme"
                className="absolute right-0 mt-2 w-60 rounded-2xl border p-1.5 z-50 theme-surface-elevated animate-count-pop"
              >
                <div
                  className="px-2.5 pt-1.5 pb-1 text-[11px] font-semibold uppercase tracking-wider"
                  style={{ color: 'var(--text-secondary)' }}
                >
                  Theme
                </div>
                <div className="space-y-0.5">
                  {themes.map((item) => {
                    const active = item.id === theme;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        role="menuitemradio"
                        aria-checked={active}
                        onClick={() => {
                          setTheme(item.id);
                          setMenuOpen(false);
                        }}
                        className="w-full px-2.5 py-2 rounded-xl flex items-center gap-2.5 text-left transition-colors"
                        style={{
                          backgroundColor: active ? 'var(--accent-soft)' : 'transparent',
                          color: 'var(--text-primary)',
                        }}
                      >
                        {/* Swatch preview circles */}
                        <span
                          className="relative flex items-center shrink-0"
                          aria-hidden="true"
                        >
                          <span
                            className="w-4 h-4 rounded-full border"
                            style={{
                              backgroundColor: item.swatches.bg,
                              borderColor: 'var(--border-strong)',
                            }}
                          />
                          <span
                            className="w-4 h-4 rounded-full -ml-1.5 border"
                            style={{
                              backgroundColor: item.swatches.surface,
                              borderColor: 'var(--border-strong)',
                            }}
                          />
                          <span
                            className="w-4 h-4 rounded-full -ml-1.5 border"
                            style={{
                              backgroundColor: item.swatches.accent,
                              borderColor: 'var(--border-strong)',
                            }}
                          />
                        </span>

                        <span className="min-w-0 flex-1">
                          <span className="block text-xs font-semibold leading-tight truncate">
                            {item.name}
                          </span>
                          <span
                            className="block text-[11px] leading-tight truncate mt-0.5"
                            style={{ color: 'var(--text-secondary)' }}
                          >
                            {item.description}
                          </span>
                        </span>

                        <span className="w-4 h-4 flex items-center justify-center shrink-0">
                          {active && (
                            <Check className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
