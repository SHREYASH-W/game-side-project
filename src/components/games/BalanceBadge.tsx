'use client';

import { Coins } from '@/components/ui/Icons';

interface BalanceBadgeProps {
  balance: number;
  size?: 'sm' | 'md';
}

export function BalanceBadge({ balance, size = 'md' }: BalanceBadgeProps) {
  return (
    <div className={`flex items-center gap-2 rounded-full border border-gold/25 bg-gold/[0.08] shadow-inner ${
      size === 'sm' ? 'px-2.5 py-1' : 'px-3 py-1.5'
    }`}>
      <Coins size={size === 'sm' ? 12 : 14} className="text-gold/60 shrink-0" />
      <span className={`font-bold tabular-nums text-gold ${size === 'sm' ? 'text-xs' : 'text-sm'}`}>
        {balance.toLocaleString('en-US')}
      </span>
    </div>
  );
}
