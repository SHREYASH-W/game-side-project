'use client';

import { useState, useCallback } from 'react';
import { motion } from 'framer-motion';

import { GamePanel } from '@/components/games/GamePanel';
import { ResultBanner } from '@/components/games/ResultBanner';
import { BalanceBadge } from '@/components/games/BalanceBadge';
import { PayoutTable, useGameConfig } from '@/components/games/PayoutTable';
import { useToast } from '@/components/ui/Toast';
import { useBalance } from '@/hooks/use-balance';
import { Roulette3DScene } from '@/components/games/roulette/Roulette3D';

type BetType = 'red' | 'black' | 'odd' | 'even' | 'low' | 'high' | 'dozen' | 'column' | 'single';

interface BetSelection {
  type: BetType;
  value?: number;
  amount: number;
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
  const [chipDenomination, setChipDenomination] = useState(10);
  const [bets, setBets] = useState<BetSelection[]>([]);
  const [loading, setLoading] = useState(false);
  const [spinning, setSpinning] = useState(false);
  const [winningNumber, setWinningNumber] = useState<number | null>(null);
  const [result, setResult] = useState<{
    result: number;
    color: string;
    betResults: Array<{ type: string; won: boolean; payout: number }>;
    totalPayout: number;
    newBalance: number;
  } | null>(null);

  const totalStake = bets.reduce((sum, b) => sum + b.amount, 0);

  const addBet = useCallback((type: string, value?: number) => {
    setBets((prev) => {
      const existing = prev.findIndex((b) => b.type === type && b.value === value);
      if (existing >= 0) {
        const updated = [...prev];
        updated[existing] = { ...updated[existing], amount: updated[existing].amount + chipDenomination };
        return updated;
      }
      return [...prev, { type: type as BetType, value, amount: chipDenomination }];
    });
  }, [chipDenomination]);

  const removeBet = useCallback((index: number) => {
    setBets((prev) => prev.filter((_, i) => i !== index));
  }, []);

  const clearBets = useCallback(() => {
    setBets([]);
  }, []);

  const spin = useCallback(async () => {
    if (bets.length === 0 || spinning) return;
    setLoading(true);
    setSpinning(true);
    setResult(null);
    setWinningNumber(null);

    const key = `rou-${Date.now()}-${Math.random().toString(36).slice(2)}`;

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

      // Backend determines the winning number - feed it to the 3D animation
      setWinningNumber(data.result);
      setResult(data);
      setBalance(data.newBalance);

      // Wait for the 3D animation to complete, then clear bets
      const waitForAnimation = () => {
        // Animation runs ~4 seconds; clear bets after it settles
        setTimeout(() => {
          setBets([]);
          setSpinning(false);
          setLoading(false);
        }, 4200);
      };
      waitForAnimation();
    } catch {
      toastError('Network error', 'Could not reach the server.');
      setSpinning(false);
      setLoading(false);
    }
  }, [bets, spinning, toastError]);

  const CHIP_VALUES = [1, 5, 10, 25, 50, 100, 500, 1000];

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-4xl font-bold tracking-widest text-gold">ROULETTE</h1>
        <BalanceBadge balance={balance} />
      </div>

      {gameConfigError && (
        <div className="rounded-lg border border-red-500/40 bg-red-500/10 p-4 text-red-400">
          {gameConfigError}
        </div>
      )}

      {/* 3D Roulette Scene */}
      <Roulette3DScene
        bets={bets}
        chipDenomination={chipDenomination}
        onPlaceBet={addBet}
        onRemoveBet={removeBet}
        onClearBets={clearBets}
        winningNumber={winningNumber}
        onSpin={spin}
        spinning={spinning}
        balance={balance}
        totalStake={totalStake}
      />

      {result && (
        <ResultBanner
          won={result.totalPayout > 0}
          message={
            result.totalPayout > 0
              ? `Ball landed on ${result.result}! You won ${result.totalPayout} credits!`
              : `Ball landed on ${result.result}. No wins this round.`
          }
          payout={result.totalPayout}
        />
      )}

      <PayoutTable gameSlug="roulette" config={gameConfig} configError={gameConfigError} />
    </div>
  );
}
