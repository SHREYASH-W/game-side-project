import { redirect } from 'next/navigation';
import type { CSSProperties } from 'react';

import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { ThemeSwitcher } from '@/components/ui/ThemeSwitcher';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { hexToRgbChannels, themes, type ThemeName, type ThemeTokens } from '@/styles/themes';

import ApplyThemeButtons from './ApplyThemeButtons';

const THEME_TITLES: Record<ThemeName, string> = {
  obsidian: 'Design A — Obsidian Reserve',
  emerald: 'Design B — Royal Emerald',
  sapphire: 'Design C — Midnight Sapphire',
  royale: 'Design D — The Grand Royale',
};

const TOKEN_LABELS: Array<[keyof ThemeTokens, string]> = [
  ['bg', 'Background'],
  ['bgSecondary', 'Secondary bg'],
  ['surface', 'Surface'],
  ['accent', 'Accent'],
  ['accentSecondary', 'Secondary accent'],
  ['text', 'Text'],
  ['textMuted', 'Muted text'],
  ['border', 'Border'],
];

export default async function DesignPreviewPage() {
  const session = await auth();
  if (!session?.user?.id) redirect('/login');

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { role: true },
  });
  if (!user || (user.role !== 'OWNER' && user.role !== 'ADMIN')) redirect('/login');

  return (
    <div className="min-h-screen bg-[color:var(--bg)] px-6 py-10 text-[color:var(--text)]">
      <header className="mx-auto max-w-6xl">
        <p className="text-xs font-semibold uppercase tracking-[0.3em] text-[color:var(--text-muted)]">
          Design comparison
        </p>
        <h1 className="mt-2 text-3xl font-bold tracking-wide text-gradient-gold">
          PARLAMENTUM CASINO — Theme Preview
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[color:var(--text-muted)]">
          Four complete visual directions rendered against the same layout, palette, typography,
          component and lobby-card samples. Apply a direction to preview it across the live app.
        </p>
        <div className="mt-6">
          <ApplyThemeButtons />
        </div>
      </header>

      <div className="mx-auto mt-10 grid max-w-6xl grid-cols-1 gap-8 xl:grid-cols-2">
        {(Object.keys(themes) as ThemeName[]).map((name) => {
          const tokens = themes[name];
          return (
            <section key={name}>
              <h2 className="mb-3 text-sm font-semibold uppercase tracking-widest text-[color:var(--text-muted)]">
                {THEME_TITLES[name]}
              </h2>
              <div className="h-[620px] overflow-hidden rounded-2xl border border-[rgb(var(--border-rgb)/0.6)]">
                <div
                  className="w-[166.6667%] origin-top-left scale-[0.6] bg-[color:var(--bg)] p-10"
                  style={buildScopedVars(tokens)}
                >
                  {/* Palette */}
                  <div className="grid grid-cols-4 gap-3">
                    {TOKEN_LABELS.map(([token, label]) => (
                      <div
                        key={token}
                        className="rounded-xl border border-[color:var(--border)] bg-[color:var(--surface)] p-3"
                      >
                        <div
                          className="h-8 w-full rounded-md border border-[color:var(--border)]"
                          style={{ backgroundColor: tokens[token] }}
                        />
                        <p className="mt-2 text-xs font-semibold text-[color:var(--text)]">{label}</p>
                        <p className="text-[10px] uppercase tracking-wider text-[color:var(--text-muted)]">
                          {tokens[token]}
                        </p>
                      </div>
                    ))}
                  </div>

                  {/* Mock casino lobby card */}
                  <div className="mt-6 rounded-2xl border border-[color:var(--border)] bg-[color:var(--surface)] p-6">
                    <div className="flex items-start justify-between">
                      <span className="flex h-16 w-16 items-center justify-center rounded-2xl border border-[color:var(--border)] bg-[color:var(--bg)] text-4xl">
                        🎡
                      </span>
                      <Badge variant="gold">Live</Badge>
                    </div>
                    <h3 className="mt-4 text-lg font-bold tracking-wide text-[color:var(--accent)]">
                      European Roulette
                    </h3>
                    <p className="mt-1 text-sm leading-relaxed text-[color:var(--text-muted)]">
                      Spin the 3D wheel, place your chips and chase the champagne payouts.
                    </p>
                    <div className="mt-5 flex items-center gap-3 border-t border-[rgb(var(--border-rgb)/0.6)] pt-4 text-xs text-[color:var(--text-muted)]">
                      <span>
                        Min{' '}
                        <span className="font-semibold text-[color:var(--text)]">10</span>
                      </span>
                      <span className="text-[color:var(--text-muted)]">|</span>
                      <span>
                        Max{' '}
                        <span className="font-semibold text-[color:var(--text)]">5,000</span>
                      </span>
                      <span className="ml-auto text-[color:var(--accent-secondary)]">
                        <Button size="sm">Play now</Button>
                      </span>
                    </div>
                  </div>

                  {/* Typography samples */}
                  <div className="mt-6 space-y-2">
                    <p className="text-2xl font-bold tracking-wide text-[color:var(--accent)]">
                      Parlamentum Casino
                    </p>
                    <p className="text-sm leading-relaxed text-[color:var(--text)]">
                      An exclusive private gaming club for the Parlamentum community — refined
                      tables, cinematic artwork and restrained metallic details.
                    </p>
                    <p className="text-xs uppercase tracking-[0.25em] text-[color:var(--text-muted)]">
                      Members only · Est. MMXXV
                    </p>
                  </div>
                </div>
              </div>
            </section>
          );
        })}
      </div>

      <ThemeSwitcher />
    </div>
  );
}

/** Builds the scoped variable set (hex + rgb twins) for a preview card. */
function buildScopedVars(tokens: ThemeTokens): CSSProperties {
  const hex: Record<string, string> = {
    '--bg': tokens.bg,
    '--bg-secondary': tokens.bgSecondary,
    '--surface': tokens.surface,
    '--accent': tokens.accent,
    '--accent-secondary': tokens.accentSecondary,
    '--text': tokens.text,
    '--text-muted': tokens.textMuted,
    '--border': tokens.border,
  };
  const vars: Record<string, string> = { ...hex };
  for (const [name, value] of Object.entries(hex)) {
    vars[`${name}-rgb`] = hexToRgbChannels(value);
  }
  return vars as CSSProperties;
}
