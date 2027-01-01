'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';

import { hexToRgbChannels, themes, type ThemeName, type ThemeTokens } from './themes';

const STORAGE_KEY = 'pc-theme';

/** Token key -> CSS custom property name (hex value). */
const HEX_VARS: Record<keyof ThemeTokens, string> = {
  bg: '--bg',
  bgSecondary: '--bg-secondary',
  surface: '--surface',
  accent: '--accent',
  accentSecondary: '--accent-secondary',
  text: '--text',
  textMuted: '--text-muted',
  border: '--border',
};

interface ThemeContextValue {
  theme: ThemeName;
  setTheme: (name: ThemeName) => void;
  themes: typeof themes;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function isThemeName(value: string | null): value is ThemeName {
  return value !== null && value in themes;
}

function applyTheme(name: ThemeName) {
  if (typeof document === 'undefined') return;
  const tokens = themes[name];
  const rootStyle = document.documentElement.style;
  for (const [token, cssVar] of Object.entries(HEX_VARS)) {
    const hex = tokens[token as keyof ThemeTokens];
    rootStyle.setProperty(cssVar, hex);
    rootStyle.setProperty(`${cssVar}-rgb`, hexToRgbChannels(hex));
  }
  // Semantic success colour follows each theme's secondary accent green.
  rootStyle.setProperty('--success', tokens.accentSecondary);
  rootStyle.setProperty('--success-rgb', hexToRgbChannels(tokens.accentSecondary));
}

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setThemeState] = useState<ThemeName>('obsidian');

  // Restore the persisted theme on mount (client only).
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const stored = window.localStorage.getItem(STORAGE_KEY);
      if (isThemeName(stored)) setThemeState(stored);
    } catch {
      // localStorage unavailable (private mode, SSR) — keep default.
    }
  }, []);

  // Apply CSS variables and persist on every theme change.
  useEffect(() => {
    applyTheme(theme);
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(STORAGE_KEY, theme);
    } catch {
      // Ignore persistence failures.
    }
  }, [theme]);

  const setTheme = useCallback((name: ThemeName) => {
    setThemeState(isThemeName(name) ? name : 'obsidian');
  }, []);

  const value = useMemo<ThemeContextValue>(
    () => ({ theme, setTheme, themes }),
    [theme, setTheme],
  );

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useTheme must be used inside <ThemeProvider>');
  }
  return ctx;
}
