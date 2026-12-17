import { useEffect, useState } from 'react';
import { Loader2, RefreshCw, X } from 'lucide-react';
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
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131c26] p-6 sm:p-8 shadow-sm">
        <div className="flex items-center justify-between gap-4 pb-5 border-b border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-teal-50 dark:bg-teal-950/60 border border-teal-200/70 dark:border-teal-800/60 flex items-center justify-center shrink-0">
              <Loader2 className="w-5 h-5 text-teal-700 dark:text-teal-400 animate-spin" />
            </div>
            <div>
              <h1 className="text-base sm:text-lg font-semibold text-slate-900 dark:text-slate-100">
                {reconnectTargetAlias
                  ? `Pinging ${reconnectTargetAlias}...`
                  : 'Finding a fellow MBSTU student...'}
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {reconnectTargetAlias ? (
                  'Waiting for your saved friend to accept'
                ) : (
                  <>
                    <span>Filter: {selectedFaculty}</span>
                    <span aria-hidden="true"> · </span>
                    <span className="font-mono-num">{onlineCount} online</span>
                  </>
                )}
              </p>
            </div>
          </div>
        </div>

        <div className="py-6">
          <div className="flex items-center justify-between gap-2 mb-3">
            <span className="text-xs font-medium text-teal-700 dark:text-teal-400">
              Campus Icebreaker
            </span>
            <button
              type="button"
              onClick={() =>
                setIcebreakerIndex((prev) => (prev + 1) % MBSTU_ICEBREAKERS.length)
              }
              className="min-h-[36px] px-2.5 py-1 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Next</span>
            </button>
          </div>

          <div className="rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-800 p-4 sm:p-5 space-y-2">
            <p className="text-base sm:text-lg font-medium text-slate-900 dark:text-slate-100 leading-snug">
              “{current.en}”
            </p>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              {current.bn}
            </p>
          </div>
        </div>

        <div className="pt-2 flex justify-end">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[44px] w-full sm:w-auto px-5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors inline-flex items-center justify-center gap-2 whitespace-nowrap"
          >
            <X className="w-4 h-4" />
            <span>Cancel Search</span>
          </button>
        </div>
      </div>
    </main>
  );
}
