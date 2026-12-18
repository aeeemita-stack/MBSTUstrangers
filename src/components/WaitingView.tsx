import { useEffect, useState } from 'react';
import { Radio, RefreshCw, X } from 'lucide-react';
import { MBSTU_ICEBREAKERS } from '../data/icebreakers';
import type { FacultyTag } from '../types/chat';

interface WaitingViewProps {
  selectedFaculty: FacultyTag;
  onlineCount: number;
  reconnectTargetAlias: string | null;
  onCancel: () => void;
}

export function WaitingView({
  selectedFaculty,
  onlineCount,
  reconnectTargetAlias,
  onCancel,
}: WaitingViewProps) {
  const [icebreakerIndex, setIcebreakerIndex] = useState(() =>
    Math.floor(Math.random() * MBSTU_ICEBREAKERS.length)
  );

  useEffect(() => {
    const timer = setInterval(() => {
      setIcebreakerIndex((prev) => (prev + 1) % MBSTU_ICEBREAKERS.length);
    }, 5500);
    return () => clearInterval(timer);
  }, []);

  const current = MBSTU_ICEBREAKERS[icebreakerIndex];

  return (
    <main className="flex-1 flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-lg rounded-2xl border p-6 sm:p-8 theme-surface-card">
        <div
          className="flex flex-col items-center text-center pb-6 border-b theme-transition"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          {/* Calm Concentric Pulsing Halo wired to --accent */}
          <div className="relative w-20 h-20 flex items-center justify-center mb-4">
            <span
              className="animate-halo-ring absolute inset-2 rounded-full border"
              style={{
                borderColor: 'var(--accent-border)',
                backgroundColor: 'var(--accent-soft)',
              }}
              aria-hidden="true"
            />
            <span
              className="animate-halo-ring-delayed absolute inset-2 rounded-full border"
              style={{ borderColor: 'var(--accent-border)' }}
              aria-hidden="true"
            />
            <div
              className="relative w-12 h-12 rounded-full border flex items-center justify-center shadow-sm theme-transition"
              style={{
                borderColor: 'var(--accent-border)',
                backgroundColor: 'var(--bubble-me)',
              }}
            >
              <Radio className="w-5 h-5" style={{ color: 'var(--accent)' }} />
            </div>
          </div>

          <h1
            className="text-base sm:text-lg font-semibold theme-transition"
            style={{ color: 'var(--text-primary)' }}
          >
            {reconnectTargetAlias
              ? `Pinging ${reconnectTargetAlias}...`
              : 'Finding a fellow MBSTU student...'}
          </h1>
          <p
            className="text-xs mt-1 font-mono-num"
            style={{ color: 'var(--text-secondary)' }}
          >
            {reconnectTargetAlias
              ? 'Waiting for your saved friend to accept'
              : `Filter: ${selectedFaculty} · ${onlineCount} online`}
          </p>
        </div>

        <div className="py-6">
          <div className="flex items-center justify-between gap-2 mb-3">
            <span className="text-xs font-medium" style={{ color: 'var(--accent)' }}>
              Campus Icebreaker
            </span>
            <button
              type="button"
              onClick={() =>
                setIcebreakerIndex((prev) => (prev + 1) % MBSTU_ICEBREAKERS.length)
              }
              className="min-h-[36px] px-2.5 py-1 rounded-xl text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap theme-btn-ghost"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Next</span>
            </button>
          </div>

          <div
            className="rounded-xl border p-4 sm:p-5 space-y-2 animate-msg-enter theme-transition"
            style={{
              backgroundColor: 'var(--surface-input)',
              borderColor: 'var(--border-subtle)',
            }}
            key={icebreakerIndex}
          >
            <p
              className="text-base sm:text-lg font-medium leading-snug"
              style={{ color: 'var(--text-primary)' }}
            >
              “{current.en}”
            </p>
            <p
              className="text-sm leading-relaxed"
              style={{ color: 'var(--text-secondary)' }}
            >
              {current.bn}
            </p>
          </div>
        </div>

        <div className="pt-2 flex justify-center sm:justify-end">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[44px] w-full sm:w-auto px-5 py-2.5 rounded-xl border text-sm font-medium active:scale-[0.98] inline-flex items-center justify-center gap-2 whitespace-nowrap theme-btn-outline"
          >
            <X className="w-4 h-4" />
            <span>Cancel Search</span>
          </button>
        </div>
      </div>
    </main>
  );
}
