import html2canvas from 'html2canvas';
import type { SavedFriend } from '../types/chat';

const CLIENT_ID_KEY = 'mbstu_strangers_client_id';
const FRIENDS_KEY = 'mbstu_strangers_friends';
const THEME_KEY = 'mbstu_strangers_theme';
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

export function loadThemePreference(): 'light' | 'dark' {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved === 'dark' || saved === 'light') return saved;
  } catch {
    // Ignore
  }
  return 'light';
}

export function saveThemePreference(theme: 'light' | 'dark') {
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Ignore
  }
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

const EXPORT_HEX_CSS = `
  * { box-sizing: border-box; }
  body { margin: 0; padding: 0; font-family: "Plus Jakarta Sans", "Hind Siliguri", sans-serif; }
  .png-export-shell {
    width: 680px;
    padding: 28px;
    background-color: #ffffff;
    color: #0f172a;
    font-family: "Plus Jakarta Sans", "Hind Siliguri", sans-serif;
    border: 1px solid #e2e8f0;
    border-radius: 20px;
  }
  .png-export-shell.is-dark {
    background-color: #0f172a;
    color: #f1f5f9;
    border: 1px solid #1e293b;
  }
  .png-export-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding-bottom: 16px;
    margin-bottom: 18px;
    border-bottom: 1px solid #e2e8f0;
  }
  .png-export-shell.is-dark .png-export-header { border-bottom-color: #1e293b; }
  .png-export-brand {
    font-size: 18px;
    font-weight: 700;
    color: #0f766e;
    letter-spacing: -0.02em;
  }
  .png-export-shell.is-dark .png-export-brand { color: #2dd4bf; }
  .png-export-meta { font-size: 12px; color: #64748b; }
  .png-export-shell.is-dark .png-export-meta { color: #94a3b8; }
  .png-export-messages { display: flex; flex-direction: column; gap: 10px; }
  .png-export-row { display: flex; flex-direction: column; }
  .png-export-row.is-me { align-items: flex-end; }
  .png-export-row.is-stranger { align-items: flex-start; }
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
    background-color: #0f766e;
    color: #ffffff;
    border-bottom-right-radius: 4px;
  }
  .png-export-shell.is-dark .png-export-bubble.is-me {
    background-color: #14b8a6;
    color: #0f172a;
  }
  .png-export-bubble.is-stranger {
    background-color: #f1f5f9;
    color: #0f172a;
    border-bottom-left-radius: 4px;
  }
  .png-export-shell.is-dark .png-export-bubble.is-stranger {
    background-color: #1e293b;
    color: #f1f5f9;
  }
  .png-export-quote {
    margin-bottom: 6px;
    padding: 5px 8px;
    border-radius: 8px;
    border-left: 2px solid #0d9488;
    background-color: rgba(15, 23, 42, 0.06);
    font-size: 11px;
    line-height: 1.35;
  }
  .png-export-bubble.is-me .png-export-quote {
    background-color: rgba(0, 0, 0, 0.16);
    border-left-color: #99f6e4;
  }
  .png-export-shell.is-dark .png-export-bubble.is-me .png-export-quote {
    background-color: rgba(15, 23, 42, 0.14);
    border-left-color: #0f172a;
  }
  .png-export-shell.is-dark .png-export-bubble.is-stranger .png-export-quote {
    background-color: rgba(255, 255, 255, 0.07);
  }
  .png-export-quote-sender { font-weight: 700; margin-bottom: 2px; }
  .png-export-time { font-size: 10px; margin-top: 4px; color: #94a3b8; }
  .png-export-reactions { display: flex; gap: 4px; margin-top: 4px; font-size: 12px; }
  .png-export-footer {
    margin-top: 20px;
    padding-top: 14px;
    border-top: 1px solid #e2e8f0;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 12px;
    color: #64748b;
  }
  .png-export-shell.is-dark .png-export-footer { border-top-color: #1e293b; color: #94a3b8; }
  .png-export-watermark { font-weight: 700; color: #0f766e; letter-spacing: 0.02em; }
  .png-export-shell.is-dark .png-export-watermark { color: #2dd4bf; }
`;

export async function exportChatSnapshotAsPng(
  element: HTMLElement,
  isDark: boolean
): Promise<void> {
  const canvas = await html2canvas(element, {
    scale: 2,
    useCORS: true,
    backgroundColor: isDark ? '#0f172a' : '#ffffff',
    logging: false,
    onclone: (clonedDoc) => {
      clonedDoc
        .querySelectorAll('style, link[rel="stylesheet"]')
        .forEach((node) => node.remove());
      const styleEl = clonedDoc.createElement('style');
      styleEl.textContent = EXPORT_HEX_CSS;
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
