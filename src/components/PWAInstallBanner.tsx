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
        <div
          className="inline-flex items-center gap-1 rounded-full border pl-1.5 pr-1 py-1 theme-surface-card"
          style={{ borderColor: 'var(--accent-border)' }}
        >
          <button
            type="button"
            onClick={() => {
              if (isInstallable) {
                void install();
              } else {
                setShowIOSGuide(true);
              }
            }}
            className="min-h-[32px] px-3 py-1 rounded-full text-xs font-semibold inline-flex items-center gap-1.5 theme-btn-ghost whitespace-nowrap"
            style={{ color: 'var(--text-primary)' }}
          >
            <Download className="w-3.5 h-3.5" style={{ color: 'var(--accent)' }} />
            <span>Install App</span>
          </button>
          <button
            type="button"
            onClick={dismiss}
            className="min-h-[30px] min-w-[30px] rounded-full inline-flex items-center justify-center theme-btn-ghost"
            aria-label="Dismiss install prompt"
            title="Dismiss"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {showIOSGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 backdrop-blur-sm p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="ios-install-title"
          onClick={() => setShowIOSGuide(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl border p-6 space-y-4 theme-surface-elevated"
          >
            <div className="flex items-start justify-between gap-3">
              <h3
                id="ios-install-title"
                className="text-base font-semibold"
                style={{ color: 'var(--text-primary)' }}
              >
                Install MBSTU Strangers on iOS
              </h3>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="min-h-[32px] min-w-[32px] rounded-lg flex items-center justify-center theme-btn-ghost"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p
              className="text-xs sm:text-sm leading-relaxed"
              style={{ color: 'var(--text-secondary)' }}
            >
              Add MBSTU Strangers to your home screen for quick full-screen access:
            </p>
            <ol
              className="text-xs sm:text-sm space-y-2 list-decimal list-inside"
              style={{ color: 'var(--text-primary)' }}
            >
              <li className="leading-relaxed">
                Tap the{' '}
                <Share
                  className="inline w-3.5 h-3.5 mx-0.5"
                  style={{ color: 'var(--accent)' }}
                />{' '}
                <strong>Share</strong> button in Safari.
              </li>
              <li className="leading-relaxed">
                Scroll down and choose <strong>Add to Home Screen</strong>.
              </li>
            </ol>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="w-full min-h-[42px] px-4 py-2 rounded-xl text-sm font-semibold theme-btn-primary"
            >
              Got it
            </button>
          </div>
        </div>
      )}
    </>
  );
}
