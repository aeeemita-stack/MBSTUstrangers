/**
 * Safe wrapper around the Web Vibration API for subtle mobile haptic feedback.
 * Silently no-ops on unsupported browsers (e.g., iOS Safari, desktop) without throwing.
 */
export function triggerHaptic(pattern: number | number[]): void {
  if (typeof navigator === 'undefined') return;
  if (typeof navigator.vibrate !== 'function') return;
  try {
    navigator.vibrate(pattern);
  } catch {
    // Ignore vibration errors (e.g., autoplay/gesture policies)
  }
}
