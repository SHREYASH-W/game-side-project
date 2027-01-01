'use client';

import { Button } from '@/components/ui/Button';
import { themes, type ThemeName } from '@/styles/themes';
import { useTheme } from '@/styles/theme-context';

const DISPLAY_NAMES: Record<ThemeName, string> = {
  obsidian: 'Obsidian Reserve',
  emerald: 'Royal Emerald',
  sapphire: 'Midnight Sapphire',
  royale: 'The Grand Royale',
};

export default function ApplyThemeButtons() {
  const { setTheme } = useTheme();
  const names = Object.keys(themes) as ThemeName[];

  return (
    <div className="flex flex-wrap items-center gap-3">
      {names.map((name) => (
        <Button
          key={name}
          variant="secondary"
          onClick={() => {
            setTheme(name);
            window.location.reload();
          }}
        >
          Apply {DISPLAY_NAMES[name]}
        </Button>
      ))}
    </div>
  );
}
