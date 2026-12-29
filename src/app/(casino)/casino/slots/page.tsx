'use client';

import { useState, useCallback } from 'react';
import { motion } from 'framer-motion';

import { BetControls } from '@/components/games/BetControls';
import { GamePanel } from '@/components/games/GamePanel';
import { ResultBanner } from '@/components/games/ResultBanner';
import { BalanceBadge } from '@/components/games/BalanceBadge';
import { useBalance } from '@/hooks/use-balance';

const DEFAULT_SYMBOLS = ['🍒', '🍋', '🔔', '⭐', '💎'];

export default function SlotsPage() {
  const { balance, setBalance } = useBalance(0);
  const [amount, setAmount] = useState(10);
  const [loading, setLoading] = useState(false);
  const [spinning, setSpinning] = useState(false);
  const [reels, setReels] = useState<[string, string, string]>(['🍒', '🍒', '🍒']);
  const [result, setResult] = useState<{ payout: number; jackpotHit: boolean; newJackpot: number | null } | null>(null);
  const [jackpot, setJackpot] = useState<number | null>(null);

  const spinSlots = useCallback(async () => {
    setLoading(true);
    setSpinning(true);
    setResult(null);

    const key = `slots-${Date.now()}-${Math.random().toString(36).slice(2)}`;

    try {
      const res = await fetch('/api/games/slots/spin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ amount, idempotencyKey: key }),
      });
      const data = await res.json();

      if (!res.ok) {
        alert(data.message ?? data.error ?? 'Error');
        setSpinning(false);
        return;
      }

      // Animate reels stopping one by one
      const serverReels = data.reels as [string, string, string];
      setTimeout(() => setReels([serverReels[0], reels[1], reels[2]]), 600);
      setTimeout(() => setReels([serverReels[0], serverReels[1], reels[2]]), 1000);
      setTimeout(() => {
        setReels(serverReels);
        setSpinning(false);
        setResult({ payout: data.payout, jackpotHit: data.jackpotHit, newJackpot: data.newJackpot });
        setBalance(data.newBalance);
        if (data.newJackpot !== null) setJackpot(data.newJackpot);
      }, 1400);
    } catch {
      alert('Network error');
      setSpinning(false);
    } finally {
      setLoading(false);
    }
  }, [amount, reels, setBalance]);

  return (
    <div className="mx-auto max-w-lg space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-3xl font-bold text-gold">SLOTS</h1>
        <BalanceBadge balance={balance} />
      </div>

      {/* Jackpot display */}
      {jackpot !== null && (
        <div className="rounded-xl border border-gold/40 bg-gold/10 py-3 text-center">
          <p className="text-xs text-gold/60">JACKPOT</p>
          <p className="text-2xl font-bold text-gold">{jackpot.toLocaleString()}</p>
        </div>
      )}

      {/* Reels */}
      <div className="flex justify-center gap-4 rounded-2xl border border-gold/20 bg-black/40 py-10">
        {reels.map((symbol, i) => (
          <motion.div
            key={i}
            animate={
              spinning
                ? {
                    y: [0, -20, 20, -15, 15, -10, 10, 0],
                    opacity: [1, 0.6, 1, 0.6, 1, 0.8, 1],
                  }
                : { y: 0 }
            }
            transition={{
              duration: 0.4 + i * 0.2,
              repeat: spinning ? Infinity : 0,
              repeatType: 'loop',
            }}
            className="flex h-24 w-24 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-5xl"
          >
            {symbol}
          </motion.div>
        ))}
      </div>

      <GamePanel title="Place Your Bet">
        <BetControls
          amount={amount}
          onAmountChange={setAmount}
          minBet={1}
          maxBet={500}
          disabled={loading || spinning}
          onSubmit={spinSlots}
          submitLabel="SPIN"
        />
      </GamePanel>

      <ResultBanner
        won={result ? result.payout > 0 : null}
        message={
          result
            ? result.jackpotHit
              ? '🎉 JACKPOT! 🎉'
              : result.payout > 0
              ? `You won!`
              : 'No match. Try again!'
            : ''
        }
        payout={result?.payout}
      />
    </div>
  );
}
