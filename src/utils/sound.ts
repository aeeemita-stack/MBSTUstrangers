let audioCtx: AudioContext | null = null;
let titleInterval: ReturnType<typeof setInterval> | null = null;
let unreadCount = 0;

const BASE_TITLE = 'MBSTU Strangers — Anonymous Campus Chat';

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (AudioCtx) {
      audioCtx = new AudioCtx();
    }
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

export function playMessageSound(kind: 'message' | 'match' = 'message') {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    if (kind === 'match') {
      osc.frequency.setValueAtTime(523.25, now);
      osc.frequency.exponentialRampToValueAtTime(659.25, now + 0.09);
      gain.gain.setValueAtTime(0.06, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.24);
    } else {
      osc.frequency.setValueAtTime(587.33, now);
      osc.frequency.exponentialRampToValueAtTime(783.99, now + 0.06);
      gain.gain.setValueAtTime(0.045, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.16);
    }
  } catch {
    // Ignore audio context restrictions
  }
}

export function triggerTabAlert(label = 'New message') {
  if (typeof document === 'undefined' || !document.hidden) return;
  unreadCount += 1;

  if (titleInterval) {
    clearInterval(titleInterval);
  }

  let showAlert = true;
  document.title = `(${unreadCount}) ${label} — MBSTU Strangers`;

  titleInterval = setInterval(() => {
    if (!document.hidden) {
      clearTabAlert();
      return;
    }
    showAlert = !showAlert;
    document.title = showAlert
      ? `(${unreadCount}) ${label} — MBSTU Strangers`
      : BASE_TITLE;
  }, 1400);
}

export function clearTabAlert() {
  unreadCount = 0;
  if (titleInterval) {
    clearInterval(titleInterval);
    titleInterval = null;
  }
  if (typeof document !== 'undefined') {
    document.title = BASE_TITLE;
  }
}
