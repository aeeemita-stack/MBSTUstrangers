import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';

export type ThemeId =
  | 'midnight-sage'
  | 'night-lavender'
  | 'warm-charcoal'
  | 'daylight-mist';

export interface ThemeOption {
  id: ThemeId;
  name: string;
  description: string;
  isDark: boolean;
  metaColor: string;
  swatches: {
    bg: string;
    surface: string;
    accent: string;
  };
}

export const THEME_STORAGE_KEY = 'mbstu_theme';
export const DEFAULT_THEME: ThemeId = 'midnight-sage';

export const THEME_OPTIONS: readonly ThemeOption[] = [
  {
    id: 'midnight-sage',
    name: 'Midnight Sage',
    description: 'Calm slate & sage teal',
    isDark: true,
    metaColor: '#0D1117',
    swatches: {
      bg: '#0D1117',
      surface: '#1A3C40',
      accent: '#4FD1C5',
    },
  },
  {
    id: 'night-lavender',
    name: 'Night Lavender',
    description: 'Soft violet & rose aurora',
    isDark: true,
    metaColor: '#100E1B',
    swatches: {
      bg: '#100E1B',
      surface: '#2D2350',
      accent: '#A78BFA',
    },
  },
  {
    id: 'warm-charcoal',
    name: 'Warm Charcoal',
    description: 'Cozy dark & amber glow',
    isDark: true,
    metaColor: '#141210',
    swatches: {
      bg: '#141210',
      surface: '#3B2F23',
      accent: '#E2B887',
    },
  },
  {
    id: 'daylight-mist',
    name: 'Daylight Mist',
    description: 'Airy sage light mode',
    isDark: false,
    metaColor: '#F4F6F5',
    swatches: {
      bg: '#F4F6F5',
      surface: '#D9F0EC',
      accent: '#2C7A7B',
    },
  },
] as const;

export function isValidThemeId(value: unknown): value is ThemeId {
  return (
    value === 'midnight-sage' ||
    value === 'night-lavender' ||
    value === 'warm-charcoal' ||
    value === 'daylight-mist'
  );
}

export function getThemeOption(id: ThemeId): ThemeOption {
  return THEME_OPTIONS.find((item) => item.id === id) ?? THEME_OPTIONS[0];
}

export function readStoredTheme(): ThemeId {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (isValidThemeId(saved)) return saved;
  } catch {
    // Ignore storage access errors
  }
  return DEFAULT_THEME;
}

export function applyThemeToDocument(theme: ThemeId) {
  const option = getThemeOption(theme);
  const root = document.documentElement;
  root.setAttribute('data-theme', theme);
  if (option.isDark) {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', option.metaColor);
  }
}

interface ThemeContextValue {
  theme: ThemeId;
  themeOption: ThemeOption;
  isDark: boolean;
  setTheme: (theme: ThemeId) => void;
  themes: readonly ThemeOption[];
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<ThemeId>(() => {
    const initial = readStoredTheme();
    if (typeof document !== 'undefined') {
      applyThemeToDocument(initial);
    }
    return initial;
  });

  useEffect(() => {
    applyThemeToDocument(theme);
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme);
    } catch {
      // Ignore storage quota or private mode errors
    }
  }, [theme]);

  const setTheme = useCallback((next: ThemeId) => {
    if (!isValidThemeId(next)) return;
    setThemeState(next);
  }, []);

  const value = useMemo<ThemeContextValue>(() => {
    const option = getThemeOption(theme);
    return {
      theme,
      themeOption: option,
      isDark: option.isDark,
      setTheme,
      themes: THEME_OPTIONS,
    };
  }, [theme, setTheme]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return ctx;
}
