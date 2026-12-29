'use client';

interface BetControlsProps {
  amount: number;
  onAmountChange: (amount: number) => void;
  minBet: number;
  maxBet: number;
  disabled?: boolean;
  onSubmit: () => void;
  submitLabel?: string;
}

const QUICK_BETS = [10, 25, 50, 100, 250, 500];

export function BetControls({
  amount,
  onAmountChange,
  minBet,
  maxBet,
  disabled = false,
  onSubmit,
  submitLabel = 'Place Bet',
}: BetControlsProps) {
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        <label className="text-sm text-white/60">Bet Amount</label>
        <input
          type="number"
          value={amount}
          onChange={(e) => onAmountChange(Math.max(minBet, Math.min(maxBet, parseInt(e.target.value) || minBet)))}
          min={minBet}
          max={maxBet}
          disabled={disabled}
          className="w-28 rounded-lg border border-white/20 bg-white/5 px-3 py-1.5 text-center text-white focus:border-gold focus:outline-none"
        />
        <span className="text-xs text-white/40">
          min {minBet} / max {maxBet}
        </span>
      </div>

      <div className="flex flex-wrap gap-2">
        {QUICK_BETS.filter((b) => b >= minBet && b <= maxBet).map((b) => (
          <button
            key={b}
            onClick={() => onAmountChange(b)}
            disabled={disabled}
            className="rounded-lg border border-gold/30 bg-gold/10 px-3 py-1 text-sm text-gold transition-colors hover:bg-gold/20 disabled:opacity-40"
          >
            {b}
          </button>
        ))}
        <button
          onClick={() => onAmountChange(Math.min(maxBet, amount * 2))}
          disabled={disabled}
          className="rounded-lg border border-white/20 bg-white/5 px-3 py-1 text-sm text-white/70 transition-colors hover:bg-white/10 disabled:opacity-40"
        >
          2×
        </button>
      </div>

      <button
        onClick={onSubmit}
        disabled={disabled || amount < minBet || amount > maxBet}
        className="w-full rounded-xl bg-gold py-3 font-bold text-background transition-all hover:bg-gold-light disabled:opacity-40"
      >
        {submitLabel}
      </button>
    </div>
  );
}
