'use client';

import { useState, useCallback, useEffect } from 'react';
import { motion } from 'framer-motion';

import { BetControls } from '@/components/games/BetControls';
import { GamePanel } from '@/components/games/GamePanel';
import { ResultBanner } from '@/components/games/ResultBanner';
import { BalanceBadge } from '@/components/games/BalanceBadge';
import { PayoutTable, useGameConfig } from '@/components/games/PayoutTable';
import { useToast } from '@/components/ui/Toast';
import { useBalance } from '@/hooks/use-balance';

const DICE_FACES = ['⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];

type Direction = 'over' | 'under';

export default function DicePage() {
  const { balance, setBalance } = useBalance(0);
  const {
    config: gameConfig,
    error: gameConfigError,
    minBet: configuredMinBet,
    maxBet: configuredMaxBet,
  } = useGameConfig('dice');
  const { error: toastError } = useToast();
  const [direction, setDirection] = useState<Direction>('over');
  const [target, setTarget] = useState(3);
  const minBet = configuredMinBet ?? 100;
  const maxBet = configuredMaxBet ?? 1000;
  const diceSettings = (gameConfig ?? {}) as { diceCount?: number; sides?: number };
  const diceCount = diceSettings.diceCount ?? 2;
  const diceSides = diceSettings.sides ?? 6;
  const minSum = diceCount;
  const maxSum = diceCount * diceSides;
  const targetRange = direction === 'over'
    ? { min: minSum, max: maxSum - 1 }
    : { min: minSum + 1, max: maxSum };

  useEffect(() => {
    if (target < targetRange.min || target > targetRange.max) {
      setTarget(targetRange.min);
    }
  }, [target, targetRange.max, targetRange.min]);
  const [amount, setAmount] = useState(100);
  const [loading, setLoading] = useState(false);
  const [rolling, setRolling] = useState(false);
  const [result, setResult] = useState<{ dice: number[]; sum: number; won: boolean; payout: number; multiplier: number } | null>(null);

  const roll = useCallback(async () => {
    setLoading(true);
    setRolling(true);
    setResult(null);

    const key = `dice-${Date.now()}-${Math.random().toString(36).slice(2)}`;

    try {
      const res = await fetch('/api/games/dice/roll', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ direction, target, amount, idempotencyKey: key }),
      });
      const data = await res.json();

      if (!res.ok) {
        toastError('Roll failed', data.message ?? data.error ?? 'Something went wrong.');
        setRolling(false);
        return;
      }

      setTimeout(() => {
        setRolling(false);
        setResult(data);
        setBalance(data.newBalance);
      }, 1000);
    } catch {
      toastError('Network error', 'Could not reach the server.');
      setRolling(false);
    } finally {
      setLoading(false);
    }
  }, [direction, target, amount, setBalance, toastError]);

  const displayDice = result?.dice ?? [1];

  return (
    <div className="mx-auto max-w-lg space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-3xl font-bold text-gold">DICE ROLL</h1>
        <BalanceBadge balance={balance} />
      </div>

      {/* Dice display */}
      <div className="flex justify-center gap-4 py-8">
        {displayDice.map((face, i) => (
          <motion.div
            key={i}
            animate={rolling ? { rotate: [0, 180, 360, 540, 720], scale: [1, 1.2, 0.9, 1.1, 1] } : { rotate: 0 }}
            transition={{ duration: 1, ease: 'easeOut', delay: i * 0.1 }}
            className="flex h-20 w-20 items-center justify-center rounded-xl border-2 border-gold bg-gold/10 text-5xl shadow-lg"
          >
            {face >= 1 && face <= 6 ? DICE_FACES[face - 1] : face}
          </motion.div>
        ))}
      </div>

      <GamePanel title="Bet Configuration">
        <div className="mb-4 grid grid-cols-2 gap-3">
          {(['over', 'under'] as Direction[]).map((d) => (
            <button
              key={d}
              onClick={() => setDirection(d)}
              className={`rounded-xl border py-3 font-bold capitalize transition-all ${
                direction === d
                  ? 'border-gold bg-gold/20 text-gold'
                  : 'border-white/20 text-white/60 hover:border-white/40'
              }`}
            >
              {d === 'over' ? '↑ Over' : '↓ Under'}
            </button>
          ))}
        </div>

        <div className="mb-4">
          <label className="mb-2 block text-sm text-white/60">
            Target: <span className="font-bold text-gold">{target}</span>
          </label>
          <input
            type="range"
            min={targetRange.min}
            max={targetRange.max}
            value={target}
            onChange={(e) => setTarget(parseInt(e.target.value))}
            className="w-full accent-gold"
          />
          <p className="mt-1 text-xs text-white/40">
            Roll {direction} {target} on {diceSettings.diceCount ?? 2}d{diceSettings.sides ?? 6}
          </p>
        </div>

        <BetControls
          amount={amount}
          onAmountChange={setAmount}
          minBet={minBet}
          maxBet={maxBet}
          disabled={loading || rolling}
          onSubmit={roll}
          submitLabel="Roll Dice"
        />
      </GamePanel>

      {result && (
        <div className="rounded-xl border border-white/10 bg-white/5 p-4 text-sm">
          <p className="text-white/60">
            Sum: <span className="font-bold text-white">{result.sum}</span> |{' '}
            Multiplier: <span className="font-bold text-gold">{result.multiplier}×</span>
          </p>
        </div>
      )}

      <PayoutTable
        gameSlug="dice"
        config={gameConfig}
        configError={gameConfigError}
        diceContext={{ target, direction }}
      />

      <ResultBanner
        won={result?.won ?? null}
        message={result ? (result.won ? `You won! Rolled ${result.sum}` : `You lost. Rolled ${result.sum}`) : ''}
        payout={result?.payout}
      />
    </div>
  );
}
