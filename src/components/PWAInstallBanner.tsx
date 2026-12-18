import { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallBanner() {
  const { isInstallable, isInstalled, isIOS, isDismissed, install, dismiss } =
    usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled || isDismissed) return null;
  if (!isInstallable && !isIOS) return null;

  return (
    <>
      <div className="flex justify-center mb-5 sm:mb-6">
        <div className="inline-flex items-center gap-1 rounded-full border border-teal-300/80 dark:border-teal-400/25 bg-teal-50/85 dark:bg-[#0f2421]/85 backdrop-blur-md pl-1.5 pr-1 py-1 shadow-xs">
          <button
            type="button"
            onClick={() => {
              if (isInstallable) {
                void install();
              } else {
                setShowIOSGuide(true);
              }
            }}
            className="min-h-[32px] px-3 py-1 rounded-full hover:bg-teal-100/80 dark:hover:bg-teal-500/20 text-xs font-semibold text-teal-900 dark:text-teal-100 inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5 text-teal-600 dark:text-teal-300" />
            <span>Install App</span>
          </button>
          <button
            type="button"
            onClick={dismiss}
            className="min-h-[30px] min-w-[30px] rounded-full text-teal-700/70 dark:text-teal-300/70 hover:text-teal-950 dark:hover:text-teal-100 hover:bg-teal-100/80 dark:hover:bg-teal-500/20 inline-flex items-center justify-center transition-colors"
            aria-label="Dismiss install prompt"
            title="Dismiss"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {showIOSGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-xs p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ios-install-title"
          onClick={() => setShowIOSGuide(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl border border-teal-400/25 bg-white/90 dark:bg-[#0f201e]/92 backdrop-blur-md p-6 shadow-xl space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <h3
                id="ios-install-title"
                className="text-base font-semibold text-slate-900 dark:text-slate-100"
              >
                Install MBSTU Strangers on iOS
              </h3>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="min-h-[32px] min-w-[32px] rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 flex items-center justify-center"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-teal-50/85 leading-relaxed">
              Add MBSTU Strangers to your home screen for quick full-screen access:
            </p>
            <ol className="text-xs sm:text-sm text-slate-700 dark:text-slate-200 space-y-2 list-decimal list-inside">
              <li className="leading-relaxed">
                Tap the <Share className="inline w-3.5 h-3.5 mx-0.5 text-teal-600 dark:text-teal-300" />{' '}
                <strong>Share</strong> button in Safari.
              </li>
              <li className="leading-relaxed">
                Scroll down and choose <strong>Add to Home Screen</strong>.
              </li>
            </ol>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="w-full min-h-[42px] px-4 py-2 rounded-xl bg-teal-700 hover:bg-teal-800 dark:bg-teal-500 dark:hover:bg-teal-400 text-white dark:text-slate-950 text-sm font-semibold transition-colors"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
}
