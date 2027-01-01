/**
 * Design token source of truth for the PARLAMENTUM CASINO redesign.
 *
 * Every theme exposes the same eight tokens; components only ever read the
 * corresponding CSS variables (--bg, --surface, --accent, …) so switching a
 * theme re-skins the whole application without touching any component.
 */
export const themes = {
  /** DESIGN A — Obsidian Reserve */
  obsidian: {
    bg: '#0D100F',
    bgSecondary: '#141A17',
    surface: '#1A211D',
    accent: '#D6B66E',
    accentSecondary: '#176B50',
    text: '#F1EEE5',
    textMuted: '#A2AAA3',
    border: '#2A332E',
  },
  /** DESIGN B — Royal Emerald */
  emerald: {
    bg: '#09251D',
    bgSecondary: '#0D2E23',
    surface: '#124635',
    accent: '#C5A15B',
    accentSecondary: '#91AD9B',
    text: '#E5D9BF',
    textMuted: '#91AD9B',
    border: '#1D5040',
  },
  /** DESIGN C — Midnight Sapphire */
  sapphire: {
    bg: '#0A1120',
    bgSecondary: '#111827',
    surface: '#18243A',
    accent: '#5489D9',
    accentSecondary: '#C0CCDA',
    text: '#EAF0F8',
    textMuted: '#8A9AB5',
    border: '#253554',
  },
  /** DESIGN D — The Grand Royale */
  royale: {
    bg: '#1A0E14',
    bgSecondary: '#1F1118',
    surface: '#27141C',
    accent: '#D5B879',
    accentSecondary: '#B98272',
    text: '#E4CEB7',
    textMuted: '#A08070',
    border: '#3D2030',
  },
} as const;

export type ThemeName = keyof typeof themes;
export type ThemeTokens = (typeof themes)[ThemeName];

/** Converts a '#RRGGBB' token into an 'R G B' channel triplet string. */
export function hexToRgbChannels(hex: string): string {
  const value = hex.replace('#', '');
  const full =
    value.length === 3
      ? value
          .split('')
          .map((c) => c + c)
          .join('')
      : value;
  const int = Number.parseInt(full, 16);
  const r = (int >> 16) & 255;
  const g = (int >> 8) & 255;
  const b = int & 255;
  return `${r} ${g} ${b}`;
}
