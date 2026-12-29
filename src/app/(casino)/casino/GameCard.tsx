'use client';

import Link from 'next/link';
import { motion } from 'framer-motion';
import { ChevronRight, Lock } from '@/components/ui/Icons';
import clsx from 'clsx';

interface GameCardProps {
  gameSlug: string;
  name: string;
  isEnabled: boolean;
  minBet: number;
  maxBet: number;
  description: string;
  icon: string;
}

// Unique gradient + accent per game
const GAME_THEME: Record<string, { gradient: string; glow: string; accent: string }> = {
  roulette:  { gradient: 'from-red-900/60 via-red-950/40 to-transparent',   glow: 'group-hover:shadow-red-500/20',   accent: 'text-red-400'   },
  blackjack: { gradient: 'from-emerald-900/60 via-emerald-950/40 to-transparent', glow: 'group-hover:shadow-emerald/20', accent: 'text-emerald' },
  slots:     { gradient: 'from-gold/30 via-gold/10 to-transparent',         glow: 'group-hover:shadow-gold/25',      accent: 'text-gold'      },
  dice:      { gradient: 'from-blue-900/60 via-blue-950/40 to-transparent', glow: 'group-hover:shadow-blue-400/20',  accent: 'text-blue-400'  },
  coinflip:  { gradient: 'from-purple-900/60 via-purple-950/40 to-transparent', glow: 'group-hover:shadow-purple-400/20', accent: 'text-purple-400' },
  poker:     { gradient: 'from-orange-900/60 via-orange-950/40 to-transparent', glow: 'group-hover:shadow-orange-400/20', accent: 'text-orange-400' },
};

export function GameCard({ gameSlug, name, isEnabled, minBet, maxBet, description, icon }: GameCardProps) {
  const theme = GAME_THEME[gameSlug] ?? GAME_THEME.slots;

  const inner = (
    <motion.div
      whileHover={isEnabled ? { y: -6, scale: 1.015 } : {}}
      transition={{ type: 'spring', stiffness: 300, damping: 22 }}
      className={clsx(
        'group glass-panel relative overflow-hidden transition-shadow duration-300',
        isEnabled ? `cursor-pointer hover:shadow-xl ${theme.glow}` : 'opacity-50 grayscale',
      )}
    >
      {/* Gradient wash */}
      <div className={clsx('absolute inset-0 bg-gradient-to-br opacity-80', theme.gradient)} />

      {/* Offline badge */}
      {!isEnabled && (
        <span className="absolute right-3 top-3 z-10 flex items-center gap-1 rounded-full bg-black/60 px-2.5 py-0.5 text-xs text-red-400 ring-1 ring-red-500/30">
          <Lock size={10} /> Offline
        </span>
      )}

      {/* Content */}
      <div className="relative p-6">
        {/* Icon */}
        <div className="mb-5 flex items-start justify-between">
          <span className="flex h-16 w-16 items-center justify-center rounded-2xl border border-white/10 bg-black/30 text-5xl shadow-inner backdrop-blur">
            {icon}
          </span>
          {isEnabled && (
            <span className={clsx('mt-1 flex h-7 w-7 items-center justify-center rounded-full bg-white/5 ring-1 ring-white/10 transition group-hover:ring-gold/40', theme.accent)}>
              <ChevronRight size={14} />
            </span>
          )}
        </div>

        {/* Name + description */}
        <h3 className={clsx('text-lg font-bold tracking-wide', theme.accent)}>{name}</h3>
        <p className="mt-1.5 text-sm leading-relaxed text-white/50">{description}</p>

        {/* Stats row */}
        <div className="mt-5 flex items-center gap-3 border-t border-white/[0.06] pt-4 text-xs text-white/35">
          <span>Min <span className="font-semibold text-white/60">{minBet.toLocaleString('en-US')}</span></span>
          <span className="text-white/20">|</span>
          <span>Max <span className="font-semibold text-white/60">{maxBet.toLocaleString('en-US')}</span></span>
          {isEnabled && (
            <span className="ml-auto flex items-center gap-1 text-emerald">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald animate-pulse" />
              Live
            </span>
          )}
        </div>
      </div>
    </motion.div>
  );

  if (!isEnabled) return inner;
  return <Link href={`/casino/${gameSlug}`}>{inner}</Link>;
}
