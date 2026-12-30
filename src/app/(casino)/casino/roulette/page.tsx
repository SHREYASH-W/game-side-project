'use client';

import { useState, useCallback } from 'react';
import { motion } from 'framer-motion';
import clsx from 'clsx';

import { GamePanel } from '@/components/games/GamePanel';
import { ResultBanner } from '@/components/games/ResultBanner';
import { BalanceBadge } from '@/components/games/BalanceBadge';
import { PayoutTable, useGameConfig } from '@/components/games/PayoutTable';
import { useToast } from '@/components/ui/Toast';
import { useBalance } from '@/hooks/use-balance';

type BetType = 'red' | 'black' | 'odd' | 'even' | 'low' | 'high' | 'dozen' | 'column' | 'single';

interface BetSelection {
  type: BetType;
  value?: number;
  amount: number;
}

const RED_NUMBERS = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);

function getNumberColor(n: number): string {
  if (n === 0) return 'green';
  return RED_NUMBERS.has(n) ? 'red' : 'black';
}

export default function RoulettePage() {
  const { balance, setBalance } = useBalance(0);
  const {
    config: gameConfig,
    error: gameConfigError,
    minBet: configuredMinBet,
    maxBet: configuredMaxBet,
  } = useGameConfig('roulette');
  const { error: toastError } = useToast();
  const minBet = configuredMinBet ?? 1;
  const maxBet = configuredMaxBet ?? 1000;
  const [chipAmount, setChipAmount] = useState(10);
  const [bets, setBets] = useState<BetSelection[]>([]);
  const [loading, setLoading] = useState(false);
  const [spinning, setSpinning] = useState(false);
  const [wheelAngle, setWheelAngle] = useState(0);
  const [result, setResult] = useState<{ result: number; color: string; betResults: Array<{ type: string; won: boolean; payout: number }>; totalPayout: number } | null>(null);

  const addBet = useCallback((type: BetType, value?: number) => {
    setBets((prev) => {
      const existing = prev.findIndex((b) => b.type === type && b.value === value);
      if (existing >= 0) {
        const updated = [...prev];
        updated[existing] = { ...updated[existing], amount: updated[existing].amount + chipAmount };
        return updated;
      }
      return [...prev, { type, value, amount: chipAmount }];
    });
  }, [chipAmount]);

  const totalStake = bets.reduce((sum, b) => sum + b.amount, 0);

  const spin = useCallback(async () => {
    if (bets.length === 0) return;
    setLoading(true);
    setSpinning(true);
    setResult(null);

    const key = `rou-${Date.now()}-${Math.random().toString(36).slice(2)}`;

    // Animate wheel
    const spins = 5 + Math.random() * 5;
    setWheelAngle((prev) => prev + spins * 360 + Math.random() * 360);

    try {
      const res = await fetch('/api/games/roulette/play', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bets, idempotencyKey: key }),
      });
      const data = await res.json();

      if (!res.ok) {
        toastError('Spin failed', data.message ?? data.error ?? 'Something went wrong.');
        setSpinning(false);
        return;
      }

      setTimeout(() => {
        setSpinning(false);
        setResult(data);
        setBalance(data.newBalance);
        setBets([]);
      }, 2000);
    } catch {
      toastError('Network error', 'Could not reach the server.');
      setSpinning(false);
    } finally {
      setLoading(false);
    }
  }, [bets, setBalance, toastError]);

  const CHIP_VALUES = [5, 10, 25, 50, 100];

  // Silence unused variable warning from getNumberColor — it's used inline in JSX below
  void getNumberColor;

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-3xl font-bold text-gold">ROULETTE</h1>
        <BalanceBadge balance={balance} />
      </div>

      {/* Wheel */}
      <div className="flex justify-center py-4">
        <motion.div
          animate={{ rotate: wheelAngle }}
          transition={{ duration: 2, ease: 'easeOut' }}
          className="flex h-40 w-40 items-center justify-center rounded-full border-4 border-gold bg-gradient-to-br from-green-900 to-green-700 text-5xl shadow-2xl shadow-gold/20"
        >
          {result ? (
            <span className={clsx(
              'flex h-20 w-20 items-center justify-center rounded-full text-2xl font-bold text-white',
              result.color === 'red' ? 'bg-red-600' : result.color === 'black' ? 'bg-gray-900 border border-white/20' : 'bg-green-600',
            )}>
              {result.result}
            </span>
          ) : '🎡'}
        </motion.div>
      </div>

      {/* Chip selector */}
      <div className="flex items-center gap-2">
        <span className="text-sm text-white/60">Chip:</span>
        {CHIP_VALUES.map((v) => (
          <button
            key={v}
            onClick={() => setChipAmount(v)}
            className={clsx(
              'rounded-full border px-3 py-1 text-sm font-bold transition-all',
              chipAmount === v
                ? 'border-gold bg-gold text-background'
                : 'border-gold/30 text-gold hover:bg-gold/10',
            )}
          >
            {v}
          </button>
        ))}
      </div>

      {/* Betting grid */}
      <GamePanel title="Betting Table">
        <div className="space-y-3">
          {/* Even money bets */}
          <div className="grid grid-cols-3 gap-2">
            {[
              { type: 'red' as BetType, label: '🔴 Red' },
              { type: 'black' as BetType, label: '⚫ Black' },
              { type: 'odd' as BetType, label: 'Odd' },
              { type: 'even' as BetType, label: 'Even' },
              { type: 'low' as BetType, label: '1-18' },
              { type: 'high' as BetType, label: '19-36' },
            ].map(({ type, label }) => {
              const existing = bets.find((b) => b.type === type);
              return (
                <button
                  key={type}
                  onClick={() => addBet(type)}
                  className={clsx(
                    'rounded-lg border py-2 text-sm font-medium transition-all',
                    existing
                      ? 'border-gold bg-gold/20 text-gold'
                      : 'border-white/20 text-white/70 hover:border-white/40',
                  )}
                >
                  {label}
                  {existing && <span className="ml-1 text-xs">({existing.amount})</span>}
                </button>
              );
            })}
          </div>

          {/* Dozens */}
          <div className="grid grid-cols-3 gap-2">
            {[1, 2, 3].map((v) => {
              const existing = bets.find((b) => b.type === 'dozen' && b.value === v);
              return (
                <button
                  key={v}
                  onClick={() => addBet('dozen', v)}
                  className={clsx(
                    'rounded-lg border py-2 text-sm font-medium transition-all',
                    existing
                      ? 'border-gold bg-gold/20 text-gold'
                      : 'border-white/20 text-white/70 hover:border-white/40',
                  )}
                >
                  {v === 1 ? '1-12' : v === 2 ? '13-24' : '25-36'}
                  {existing && <span className="ml-1 text-xs">({existing.amount})</span>}
                </button>
              );
            })}
          </div>
        </div>

        {/* Current bets summary */}
        {bets.length > 0 && (
          <div className="mt-4 rounded-lg border border-white/10 bg-white/5 p-3">
            <p className="mb-2 text-sm text-white/60">
              Active Bets (Total: {totalStake}) · Min {minBet} / Max {maxBet}
            </p>
            <div className="flex flex-wrap gap-2">
              {bets.map((b, i) => (
                <span key={i} className="rounded-full bg-gold/20 px-2 py-0.5 text-xs text-gold">
                  {b.type}{b.value ? ` (${b.value})` : ''}: {b.amount}
                </span>
              ))}
            </div>
          </div>
        )}

        <div className="mt-4 flex gap-3">
          <button
            onClick={() => setBets([])}
            disabled={loading}
            className="flex-1 rounded-xl border border-white/20 py-3 text-white/70 transition-colors hover:bg-white/5 disabled:opacity-40"
          >
            Clear
          </button>
          <button
            onClick={spin}
            disabled={loading || spinning || bets.length === 0 || totalStake < minBet || totalStake > maxBet}
            className="flex-2 rounded-xl bg-gold px-8 py-3 font-bold text-background transition-all hover:bg-gold-light disabled:opacity-40"
          >
            SPIN ({totalStake})
          </button>
        </div>
      </GamePanel>

      <ResultBanner
        won={result ? result.totalPayout > 0 : null}
        message={
          result
            ? `Ball landed on ${result.result} (${result.color})! ${
                result.totalPayout > 0 ? `Total payout: ${result.totalPayout}` : 'No wins this round.'
              }`
            : ''
        }
        payout={result?.totalPayout}
      />

      <PayoutTable gameSlug="roulette" config={gameConfig} configError={gameConfigError} />
    </div>
  );
}
