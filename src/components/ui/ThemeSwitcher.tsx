'use client';

import { ChevronLeft, ChevronRight } from '@/components/ui/Icons';
import { themes, type ThemeName } from '@/styles/themes';
import { useTheme } from '@/styles/theme-context';

interface ThemeSwitcherProps {
  visible?: boolean;
}

const DISPLAY_NAMES: Record<ThemeName, string> = {
  obsidian: 'Obsidian Reserve',
  emerald: 'Royal Emerald',
  sapphire: 'Midnight Sapphire',
  royale: 'The Grand Royale',
};

export function ThemeSwitcher({ visible = true }: ThemeSwitcherProps) {
  const { theme, setTheme } = useTheme();

  if (!visible) return null;

  const names = Object.keys(themes) as ThemeName[];
  const index = names.indexOf(theme);

  const cycle = (dir: 1 | -1) => {
    const next = names[(index + dir + names.length) % names.length];
    setTheme(next);
  };

  return (
    <div className="fixed bottom-6 right-6 z-[80] flex items-center gap-1 rounded-full border border-[rgb(var(--accent-rgb)/0.3)] bg-[rgb(var(--surface-rgb)/0.9)] px-1.5 py-1.5 shadow-lg backdrop-blur-xl">
      <button
        onClick={() => cycle(-1)}
        aria-label="Previous theme"
        className="rounded-full p-1.5 text-[color:var(--text-muted)] transition hover:bg-[rgb(var(--accent-rgb)/0.12)] hover:text-[color:var(--accent)]"
      >
        <ChevronLeft size={14} />
      </button>
      <span className="min-w-[7.5rem] text-center text-xs font-semibold tracking-wide text-[color:var(--text)]">
        {DISPLAY_NAMES[theme] ?? theme}
      </span>
      <button
        onClick={() => cycle(1)}
        aria-label="Next theme"
        className="rounded-full p-1.5 text-[color:var(--text-muted)] transition hover:bg-[rgb(var(--accent-rgb)/0.12)] hover:text-[color:var(--accent)]"
      >
        <ChevronRight size={14} />
      </button>
    </div>
  );
}
