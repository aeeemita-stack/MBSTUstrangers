import html2canvas from 'html2canvas';
import type { SavedFriend } from '../types/chat';

const CLIENT_ID_KEY = 'mbstu_strangers_client_id';
const FRIENDS_KEY = 'mbstu_strangers_friends';
const SOUND_KEY = 'mbstu_strangers_sound';

export function getOrCreateClientId(): string {
  try {
    const existing = localStorage.getItem(CLIENT_ID_KEY);
    if (existing && existing.length >= 6) return existing;
    const generated =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem(CLIENT_ID_KEY, generated);
    return generated;
  } catch {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  }
}

export function loadSavedFriends(): SavedFriend[] {
  try {
    const raw = localStorage.getItem(FRIENDS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is SavedFriend =>
        Boolean(item) &&
        typeof item.token === 'string' &&
        typeof item.alias === 'string' &&
        typeof item.addedAt === 'number'
    );
  } catch {
    return [];
  }
}

export function saveFriendToStorage(friend: SavedFriend): SavedFriend[] {
  const existing = loadSavedFriends();
  const filtered = existing.filter((f) => f.token !== friend.token);
  const updated = [friend, ...filtered].slice(0, 50);
  try {
    localStorage.setItem(FRIENDS_KEY, JSON.stringify(updated));
  } catch {
    // Ignore storage quota errors
  }
  return updated;
}

export function removeFriendFromStorage(token: string): SavedFriend[] {
  const updated = loadSavedFriends().filter((f) => f.token !== token);
  try {
    localStorage.setItem(FRIENDS_KEY, JSON.stringify(updated));
  } catch {
    // Ignore storage errors
  }
  return updated;
}

export function renameFriendInStorage(token: string, alias: string): SavedFriend[] {
  const cleanAlias = alias.trim().slice(0, 40) || 'MBSTU Friend';
  const updated = loadSavedFriends().map((f) =>
    f.token === token ? { ...f, alias: cleanAlias } : f
  );
  try {
    localStorage.setItem(FRIENDS_KEY, JSON.stringify(updated));
  } catch {
    // Ignore storage errors
  }
  return updated;
}

export function loadSoundPreference(): boolean {
  try {
    const saved = localStorage.getItem(SOUND_KEY);
    if (saved === 'false') return false;
  } catch {
    // Ignore
  }
  return true;
}

export function saveSoundPreference(enabled: boolean) {
  try {
    localStorage.setItem(SOUND_KEY, String(enabled));
  } catch {
    // Ignore
  }
}

interface ExportPalette {
  bg: string;
  text: string;
  secondary: string;
  border: string;
  accent: string;
  icebreakerBg: string;
  icebreakerBorder: string;
  bubbleMeBg: string;
  bubbleMeBorder: string;
  bubbleMeText: string;
  bubbleStrangerBg: string;
  bubbleStrangerBorder: string;
  bubbleStrangerText: string;
  quoteMeBg: string;
  quoteStrangerBg: string;
}

const EXPORT_PALETTES: Record<string, ExportPalette> = {
  'midnight-sage': {
    bg: '#0D1117',
    text: '#E6EDF3',
    secondary: '#8B949E',
    border: '#21262D',
    accent: '#4FD1C5',
    icebreakerBg: '#161B22',
    icebreakerBorder: '#2C5F63',
    bubbleMeBg: '#1A3C40',
    bubbleMeBorder: '#2C5F63',
    bubbleMeText: '#E6EDF3',
    bubbleStrangerBg: '#1C2128',
    bubbleStrangerBorder: '#2D333B',
    bubbleStrangerText: '#E6EDF3',
    quoteMeBg: 'rgba(13, 17, 23, 0.36)',
    quoteStrangerBg: 'rgba(255, 255, 255, 0.06)',
  },
  'night-lavender': {
    bg: '#100E1B',
    text: '#EDE9FE',
    secondary: '#A198B8',
    border: '#26203B',
    accent: '#A78BFA',
    icebreakerBg: '#181428',
    icebreakerBorder: '#433470',
    bubbleMeBg: '#2D2350',
    bubbleMeBorder: '#4C3D7A',
    bubbleMeText: '#EDE9FE',
    bubbleStrangerBg: '#1D192D',
    bubbleStrangerBorder: '#2E2845',
    bubbleStrangerText: '#EDE9FE',
    quoteMeBg: 'rgba(16, 14, 27, 0.42)',
    quoteStrangerBg: 'rgba(237, 233, 254, 0.06)',
  },
  'warm-charcoal': {
    bg: '#141210',
    text: '#F3ECE4',
    secondary: '#A69B90',
    border: '#2A2520',
    accent: '#E2B887',
    icebreakerBg: '#1E1B18',
    icebreakerBorder: '#5A4733',
    bubbleMeBg: '#3B2F23',
    bubbleMeBorder: '#5A4733',
    bubbleMeText: '#F3ECE4',
    bubbleStrangerBg: '#211D1A',
    bubbleStrangerBorder: '#332D28',
    bubbleStrangerText: '#F3ECE4',
    quoteMeBg: 'rgba(20, 18, 16, 0.42)',
    quoteStrangerBg: 'rgba(243, 236, 228, 0.06)',
  },
  'daylight-mist': {
    bg: '#F4F6F5',
    text: '#1F2933',
    secondary: '#52606D',
    border: '#DCE3E0',
    accent: '#2C7A7B',
    icebreakerBg: '#FFFFFF',
    icebreakerBorder: '#B7DDD7',
    bubbleMeBg: '#D9F0EC',
    bubbleMeBorder: '#B7DDD7',
    bubbleMeText: '#1F2933',
    bubbleStrangerBg: '#FFFFFF',
    bubbleStrangerBorder: '#DCE3E0',
    bubbleStrangerText: '#1F2933',
    quoteMeBg: 'rgba(44, 122, 123, 0.10)',
    quoteStrangerBg: 'rgba(31, 41, 51, 0.05)',
  },
};

function buildExportHexCss(palette: ExportPalette): string {
  return `
    * { box-sizing: border-box; }
    body { margin: 0; padding: 0; font-family: "Plus Jakarta Sans", "Hind Siliguri", sans-serif; }
    .png-export-shell {
      width: 680px;
      padding: 28px;
      background-color: ${palette.bg};
      color: ${palette.text};
      font-family: "Plus Jakarta Sans", "Hind Siliguri", sans-serif;
      border: 1px solid ${palette.border};
      border-radius: 20px;
    }
    .png-export-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding-bottom: 16px;
      margin-bottom: 18px;
      border-bottom: 1px solid ${palette.border};
    }
    .png-export-brand {
      font-size: 18px;
      font-weight: 700;
      color: ${palette.accent};
      letter-spacing: -0.02em;
    }
    .png-export-meta { font-size: 12px; color: ${palette.secondary}; }
    .png-export-messages { display: flex; flex-direction: column; gap: 10px; }
    .png-export-row { display: flex; flex-direction: column; }
    .png-export-row.is-me { align-items: flex-end; }
    .png-export-row.is-stranger { align-items: flex-start; }
    .png-export-row.is-icebreaker { align-items: center; margin: 4px 0; }
    .png-export-icebreaker {
      max-width: 86%;
      padding: 10px 16px;
      border-radius: 14px;
      background-color: ${palette.icebreakerBg};
      border: 1px solid ${palette.icebreakerBorder};
      color: ${palette.text};
      font-size: 13px;
      line-height: 1.45;
      text-align: center;
    }
    .png-export-icebreaker-label {
      font-size: 10px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: ${palette.accent};
      margin-bottom: 3px;
    }
    .png-export-bubble {
      max-width: 78%;
      padding: 10px 14px;
      border-radius: 16px;
      font-size: 14px;
      line-height: 1.5;
      word-break: break-word;
      white-space: pre-wrap;
    }
    .png-export-bubble.is-me {
      background-color: ${palette.bubbleMeBg};
      border: 1px solid ${palette.bubbleMeBorder};
      color: ${palette.bubbleMeText};
      border-bottom-right-radius: 6px;
    }
    .png-export-bubble.is-stranger {
      background-color: ${palette.bubbleStrangerBg};
      border: 1px solid ${palette.bubbleStrangerBorder};
      color: ${palette.bubbleStrangerText};
      border-bottom-left-radius: 6px;
    }
    .png-export-quote {
      margin-bottom: 6px;
      padding: 5px 8px;
      border-radius: 8px;
      border-left: 2px solid ${palette.accent};
      background-color: ${palette.quoteStrangerBg};
      font-size: 11px;
      line-height: 1.35;
    }
    .png-export-bubble.is-me .png-export-quote {
      background-color: ${palette.quoteMeBg};
    }
    .png-export-quote-sender { font-weight: 700; margin-bottom: 2px; }
    .png-export-time { font-size: 10px; margin-top: 4px; color: ${palette.secondary}; }
    .png-export-reactions { display: flex; gap: 4px; margin-top: 4px; font-size: 12px; }
    .png-export-footer {
      margin-top: 20px;
      padding-top: 14px;
      border-top: 1px solid ${palette.border};
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 12px;
      color: ${palette.secondary};
    }
    .png-export-watermark { font-weight: 700; color: ${palette.accent}; letter-spacing: 0.02em; }
  `;
}

export async function exportChatSnapshotAsPng(
  element: HTMLElement,
  themeId: string
): Promise<void> {
  const palette = EXPORT_PALETTES[themeId] || EXPORT_PALETTES['midnight-sage'];
  const css = buildExportHexCss(palette);

  const canvas = await html2canvas(element, {
    scale: 2,
    useCORS: true,
    backgroundColor: palette.bg,
    logging: false,
    onclone: (clonedDoc) => {
      clonedDoc
        .querySelectorAll('style, link[rel="stylesheet"]')
        .forEach((node) => node.remove());
      const styleEl = clonedDoc.createElement('style');
      styleEl.textContent = css;
      clonedDoc.head.appendChild(styleEl);

      const target = clonedDoc.querySelector('.png-export-shell') as HTMLElement | null;
      if (target) {
        target.style.position = 'static';
        target.style.left = '0';
        target.style.visibility = 'visible';
      }
    },
  });

  const dataUrl = canvas.toDataURL('image/png');
  const link = document.createElement('a');
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
  link.download = `mbstu-strangers-${stamp}.png`;
  link.href = dataUrl;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
