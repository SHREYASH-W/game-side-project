'use client';

import clsx from 'clsx';

import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { ChevronRight, Lock } from '@/components/ui/Icons';

interface GameCardProps {
  gameSlug: string;
  name: string;
  isEnabled: boolean;
  minBet: number;
  maxBet: number;
  description: string;
  icon: string;
}

/**
 * Per-slug presentation: a distinctive icon container shape plus a unique
 * accent/accent-secondary gradient wash. Every colour channel comes from the
 * theme variables, so switching themes re-skins the whole grid.
 */
const SLUG_STYLE: Record<string, { shape: string; iconBg: string; wash: string }> = {
  roulette: {
    shape: 'rounded-full',
    iconBg: 'radial-gradient(circle at 35% 30%, rgb(var(--accent-rgb)/0.35), rgb(var(--accent-secondary-rgb)/0.2))',
    wash: 'linear-gradient(160deg, rgb(var(--accent-rgb)/0.22), rgb(var(--accent-secondary-rgb)/0.1) 55%, transparent)',
  },
  blackjack: {
    shape: 'rotate-45 rounded-xl',
    iconBg: 'linear-gradient(135deg, rgb(var(--accent-secondary-rgb)/0.35), rgb(var(--accent-rgb)/0.18))',
    wash: 'linear-gradient(205deg, rgb(var(--accent-secondary-rgb)/0.26), rgb(var(--accent-rgb)/0.08) 60%, transparent)',
  },
  slots: {
    shape: 'rounded-3xl',
    iconBg: 'linear-gradient(180deg, rgb(var(--accent-rgb)/0.32), rgb(var(--accent-rgb)/0.1))',
    wash: 'linear-gradient(120deg, rgb(var(--accent-rgb)/0.28), transparent 70%)',
  },
  dice: {
    shape: 'rounded-xl border-2 border-dashed border-[rgb(var(--accent-rgb)/0.5)]',
    iconBg: 'linear-gradient(45deg, rgb(var(--accent-secondary-rgb)/0.22), rgb(var(--accent-rgb)/0.14) 65%, transparent)',
    wash: 'linear-gradient(45deg, rgb(var(--accent-secondary-rgb)/0.2), rgb(var(--accent-rgb)/0.12) 65%, transparent)',
  },
  coinflip: {
    shape: 'rounded-full ring-2 ring-[rgb(var(--accent-rgb)/0.55)]',
    iconBg: 'radial-gradient(circle at 50% 40%, rgb(var(--accent-rgb)/0.38), rgb(var(--accent-secondary-rgb)/0.14))',
    wash: 'radial-gradient(circle at 30% 20%, rgb(var(--accent-rgb)/0.24), rgb(var(--accent-secondary-rgb)/0.1) 60%, transparent)',
  },
  poker: {
    shape: 'rounded-t-full rounded-b-2xl',
    iconBg: 'linear-gradient(200deg, rgb(var(--accent-rgb)/0.3), rgb(var(--accent-secondary-rgb)/0.24))',
    wash: 'linear-gradient(300deg, rgb(var(--accent-secondary-rgb)/0.24), rgb(var(--accent-rgb)/0.14) 55%, transparent)',
  },
  'horse-racing': {
    shape: 'rounded-t-[2rem] rounded-b-xl',
    iconBg: 'linear-gradient(150deg, rgb(var(--accent-rgb)/0.3), rgb(var(--accent-secondary-rgb)/0.28))',
    wash: 'linear-gradient(145deg, rgb(var(--accent-secondary-rgb)/0.26), rgb(var(--accent-rgb)/0.16) 58%, transparent)',
  },
  prediction: {
    shape: 'rounded-2xl ring-1 ring-[rgb(var(--accent-secondary-rgb)/0.4)]',
    iconBg: 'linear-gradient(145deg, rgb(var(--accent-secondary-rgb)/0.34), rgb(var(--accent-rgb)/0.16))',
    wash: 'linear-gradient(135deg, rgb(var(--accent-secondary-rgb)/0.2), rgb(var(--accent-rgb)/0.12) 60%, transparent)',
  },
  crash: {
    shape: 'rounded-2xl rotate-3',
    iconBg: 'radial-gradient(circle at 35% 30%, rgb(var(--accent-rgb)/0.32), rgb(var(--accent-secondary-rgb)/0.24))',
    wash: 'linear-gradient(160deg, rgb(var(--accent-rgb)/0.24), rgb(var(--accent-secondary-rgb)/0.18) 55%, transparent)',
  },
};

const FALLBACK_STYLE = SLUG_STYLE.slots;

export function GameCard({ gameSlug, name, isEnabled, minBet, maxBet, description, icon }: GameCardProps) {
  const style = SLUG_STYLE[gameSlug] ?? FALLBACK_STYLE;

  const content = (
    <>
      {/* Gradient wash */}
      <div className="absolute inset-0" style={{ background: style.wash }} aria-hidden />

      <div className="relative p-6">
        {/* Icon container + status */}
        <div className="mb-5 flex items-start justify-between gap-3">
          <div
            className={clsx(
              'flex h-20 w-20 items-center justify-center border border-[color:var(--border)] bg-[color:var(--bg-secondary)] text-5xl shadow-inner',
              style.shape,
            )}
            style={{ backgroundImage: style.iconBg }}
          >
            <span className={clsx(gameSlug === 'blackjack' && '-rotate-45')}>{icon}</span>
          </div>

          {isEnabled ? (
            <Badge variant="success">
              <span className="h-1.5 w-1.5 rounded-full bg-[color:var(--success)] animate-pulse" />
              Live
            </Badge>
          ) : (
            <Badge variant="danger">
              <Lock size={10} />
              Offline
            </Badge>
          )}
        </div>

        {/* Name + description */}
        <h3 className="text-lg font-bold tracking-wide text-[color:var(--text)]">{name}</h3>
        <p className="mt-1.5 text-sm leading-relaxed text-[color:var(--text-muted)]">{description}</p>

        {/* Stats row */}
        <div className="mt-5 flex items-center gap-3 border-t border-[color:var(--border)] pt-4 text-xs text-[color:var(--text-muted)]">
          <span>Min <span className="font-semibold text-[color:var(--text)]">{minBet.toLocaleString('en-US')}</span></span>
          <span className="text-[color:var(--border)]">|</span>
          <span>Max <span className="font-semibold text-[color:var(--text)]">{maxBet.toLocaleString('en-US')}</span></span>
          {isEnabled && (
            <span className="ml-auto flex h-7 w-7 items-center justify-center rounded-full bg-[rgb(var(--accent-rgb)/0.08)] text-[color:var(--accent)] ring-1 ring-[rgb(var(--accent-rgb)/0.25)] transition group-hover:bg-[rgb(var(--accent-rgb)/0.2)]">
              <ChevronRight size={14} />
            </span>
          )}
        </div>
      </div>
    </>
  );

  return (
    <Card
      variant="game"
      href={isEnabled ? `/casino/${gameSlug}` : undefined}
      className={clsx('group relative overflow-hidden', !isEnabled && 'grayscale opacity-60')}
    >
      {content}
    </Card>
  );
}
