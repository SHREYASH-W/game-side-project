'use client';

import Link from 'next/link';
import { motion } from 'framer-motion';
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

export function GameCard({ gameSlug, name, isEnabled, minBet, maxBet, description, icon }: GameCardProps) {
  const content = (
    <motion.div
      whileHover={isEnabled ? { y: -4, scale: 1.02 } : {}}
      transition={{ type: 'spring', stiffness: 300, damping: 20 }}
      className={clsx(
        'glass-panel relative overflow-hidden border-gold/20 p-6 transition-shadow',
        isEnabled ? 'cursor-pointer hover:shadow-gold/10 hover:shadow-lg' : 'opacity-60',
      )}
    >
      {!isEnabled && (
        <span className="absolute right-3 top-3 rounded-full bg-red-500/20 px-2 py-0.5 text-xs text-red-400">
          Offline
        </span>
      )}
      <div className="mb-4 text-5xl">{icon}</div>
      <h3 className="text-xl font-bold text-gold">{name}</h3>
      <p className="mt-2 text-sm text-white/60">{description}</p>
      <div className="mt-4 flex items-center gap-3 text-xs text-white/40">
        <span>Min: {minBet}</span>
        <span>•</span>
        <span>Max: {maxBet}</span>
      </div>
    </motion.div>
  );

  if (!isEnabled) return content;

  return <Link href={`/casino/${gameSlug}`}>{content}</Link>;
}
