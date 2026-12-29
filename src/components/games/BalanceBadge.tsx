'use client';

interface BalanceBadgeProps {
  balance: number;
}

export function BalanceBadge({ balance }: BalanceBadgeProps) {
  return (
    <div className="flex items-center gap-2 rounded-full border border-gold/30 bg-gold/10 px-4 py-1.5">
      <span className="text-xs text-gold/70">CREDITS</span>
      <span className="font-bold text-gold">{balance.toLocaleString()}</span>
    </div>
  );
}
