'use client';

import { useEffect } from 'react';

import { Minus, Plus, Zap } from '@/components/ui/Icons';
import { Button } from '@/components/ui/Button';

interface BetControlsProps {
  amount: number;
  onAmountChange: (amount: number) => void;
  minBet: number;
  maxBet: number;
  disabled?: boolean;
  onSubmit: () => void;
  submitLabel?: string;
}

const CHIP_VALUES = [10, 25, 50, 100, 250, 500, 1000];

export function BetControls({
  amount,
  onAmountChange,
  minBet,
  maxBet,
  disabled = false,
  onSubmit,
  submitLabel = 'Place Bet',
}: BetControlsProps) {
  const clamp = (v: number) => Math.max(minBet, Math.min(maxBet, v));

  const chips = CHIP_VALUES.filter((b) => b >= minBet && b <= maxBet);

  useEffect(() => {
    const normalized = Math.max(minBet, Math.min(maxBet, amount));
    if (normalized !== amount) onAmountChange(normalized);
  }, [amount, maxBet, minBet, onAmountChange]);

  return (
    <div className="space-y-5">
      {/* Amount row */}
      <div className="flex items-center gap-3">
        <button
          onClick={() => onAmountChange(clamp(amount - (amount > 100 ? 100 : 10)))}
          disabled={disabled || amount <= minBet}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[color:var(--border)] bg-[rgb(var(--surface-rgb)/0.6)] text-[color:var(--text-muted)] transition hover:border-[color:var(--accent)] hover:text-[color:var(--accent)] active:scale-90 disabled:opacity-30"
        >
          <Minus size={14} />
        </button>

        <div className="relative flex-1">
          <input
            type="number"
            value={amount}
            onChange={(e) => onAmountChange(clamp(parseInt(e.target.value) || minBet))}
            min={minBet}
            max={maxBet}
            disabled={disabled}
            className="w-full rounded-xl border border-[color:var(--border)] bg-[rgb(var(--bg-rgb)/0.6)] py-2.5 text-center text-xl font-bold text-[color:var(--accent)] tabular-nums shadow-inner focus:border-[rgb(var(--accent-rgb)/0.7)] focus:outline-none focus:ring-1 focus:ring-[rgb(var(--accent-rgb)/0.25)] disabled:opacity-40"
          />
          <span className="pointer-events-none absolute bottom-0.5 right-3 text-xs text-[rgb(var(--text-muted-rgb)/0.6)] tabular-nums">
            cr
          </span>
        </div>

        <button
          onClick={() => onAmountChange(clamp(amount + (amount >= 100 ? 100 : 10)))}
          disabled={disabled || amount >= maxBet}
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[color:var(--border)] bg-[rgb(var(--surface-rgb)/0.6)] text-[color:var(--text-muted)] transition hover:border-[color:var(--accent)] hover:text-[color:var(--accent)] active:scale-90 disabled:opacity-30"
        >
          <Plus size={14} />
        </button>
      </div>

      {/* Chip row */}
      <div className="flex flex-wrap gap-2">
        {chips.map((v) => (
          <button
            key={v}
            onClick={() => onAmountChange(v)}
            disabled={disabled}
            className={`chip-btn text-xs ${amount === v ? 'active' : ''}`}
          >
            {v.toLocaleString('en-US')}
          </button>
        ))}
        <button
          onClick={() => onAmountChange(clamp(amount * 2))}
          disabled={disabled}
          className="chip-btn text-xs"
        >
          2×
        </button>
        <button
          onClick={() => onAmountChange(maxBet)}
          disabled={disabled}
          className="chip-btn text-xs"
        >
          Max
        </button>
      </div>

      {/* Min/max hint */}
      <p className="text-center text-xs text-[rgb(var(--text-muted-rgb)/0.7)]">
        Min <span className="text-[color:var(--text-muted)]">{minBet.toLocaleString('en-US')}</span>
        {' · '}
        Max <span className="text-[color:var(--text-muted)]">{maxBet.toLocaleString('en-US')}</span>
      </p>

      {/* Submit */}
      <Button
        variant="primary"
        size="lg"
        className="w-full"
        onClick={onSubmit}
        disabled={disabled || amount < minBet || amount > maxBet}
      >
        <Zap size={16} className="transition group-hover:animate-pulse" />
        {submitLabel}
      </Button>
    </div>
  );
}
