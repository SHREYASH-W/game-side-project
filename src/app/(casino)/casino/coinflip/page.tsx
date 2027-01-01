'use client';

import { useState, useCallback } from 'react';
import { motion } from 'framer-motion';

import { BetControls } from '@/components/games/BetControls';
import { GamePageHeader } from '@/components/games/GamePageHeader';
import { GamePanel } from '@/components/games/GamePanel';
import { ResultBanner } from '@/components/games/ResultBanner';
import { PayoutTable, useGameConfig } from '@/components/games/PayoutTable';
import { useToast } from '@/components/ui/Toast';
import { useBalance } from '@/hooks/use-balance';
import { useAudio } from '@/components/audio/AudioProvider';

type CoinSide = 'heads' | 'tails';

export default function CoinflipPage() {
  const { setBalance } = useBalance(0);
  const {
    config: gameConfig,
    error: gameConfigError,
    minBet: configuredMinBet,
    maxBet: configuredMaxBet,
  } = useGameConfig('coinflip');
  const { error: toastError } = useToast();
  const { play: playAudio } = useAudio();
  const minBet = configuredMinBet ?? 1;
  const maxBet = configuredMaxBet ?? 1000;
  const [choice, setChoice] = useState<CoinSide>('heads');
  const [amount, setAmount] = useState(100);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<{ outcome: CoinSide; won: boolean; payout: number } | null>(null);
  const [flipping, setFlipping] = useState(false);

  const flip = useCallback(async () => {
    setLoading(true);
    setResult(null);
    setFlipping(true);
    playAudio('coinflip', 'flip');

    const key = `cf-${Date.now()}-${Math.random().toString(36).slice(2)}`;

    try {
      const res = await fetch('/api/games/coinflip/flip', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ choice, amount, idempotencyKey: key }),
      });
      const data = await res.json();

      if (!res.ok) {
        toastError('Flip failed', data.message ?? data.error ?? 'Something went wrong.');
        setFlipping(false);
        return;
      }

      setTimeout(() => {
        setFlipping(false);
        setResult({ outcome: data.outcome, won: data.won, payout: data.payout });
        setBalance(data.newBalance);
        playAudio('coinflip', data.won ? 'win' : 'lose');
      }, 1200);
    } catch {
      toastError('Network error', 'Could not reach the server.');
      setFlipping(false);
    } finally {
      setLoading(false);
    }
  }, [choice, amount, setBalance, toastError, playAudio]);

  return (
    <div className="mx-auto max-w-lg space-y-6">
      <GamePageHeader emoji="🪙" title="Coin Flip" breadcrumb="Coin Flip" />

      {/* Coin animation */}
      <div className="flex justify-center py-8">
        <motion.div
          animate={
            flipping
              ? { rotateY: [0, 360, 720, 1080, 1440, 1800], scale: [1, 1.1, 1] }
              : { rotateY: 0 }
          }
          transition={{ duration: 1.2, ease: 'easeOut' }}
          className="flex h-32 w-32 items-center justify-center rounded-full border-4 border-[color:var(--accent)] bg-[rgb(var(--accent-rgb)/0.2)] text-6xl shadow-xl shadow-[rgb(var(--accent-rgb)/0.2)]"
        >
          {result ? (result.outcome === 'heads' ? '👑' : '🦅') : choice === 'heads' ? '👑' : '🦅'}
        </motion.div>
      </div>

      <GamePanel title="Your Choice">
        <div className="mb-6 grid grid-cols-2 gap-4">
          {(['heads', 'tails'] as CoinSide[]).map((side) => (
            <button
              key={side}
              onClick={() => {
                setChoice(side);
                playAudio('coinflip', 'click');
              }}
              className={`rounded-xl border py-4 text-lg font-bold capitalize transition-all ${
                choice === side
                  ? 'border-[color:var(--accent)] bg-[rgb(var(--accent-rgb)/0.2)] text-[color:var(--accent)]'
                  : 'border-[color:var(--border)] text-[color:var(--text-muted)] hover:border-[color:var(--accent)]'
              }`}
            >
              {side === 'heads' ? '👑 Heads' : '🦅 Tails'}
            </button>
          ))}
        </div>

        <BetControls
          amount={amount}
          onAmountChange={setAmount}
          minBet={minBet}
          maxBet={maxBet}
          disabled={loading || flipping}
          onSubmit={flip}
          submitLabel="Flip Coin"
        />
      </GamePanel>

      <PayoutTable gameSlug="coinflip" config={gameConfig} configError={gameConfigError} />

      <ResultBanner
        won={result?.won ?? null}
        message={
          result
            ? result.won
              ? `You won! It was ${result.outcome}!`
              : `You lost! It was ${result.outcome}.`
            : ''
        }
        payout={result?.payout}
      />
    </div>
  );
}
