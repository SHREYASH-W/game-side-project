'use client';

import { useState, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Sparkles } from '@/components/ui/Icons';

import { BetControls } from '@/components/games/BetControls';
import { GamePanel } from '@/components/games/GamePanel';
import { ResultBanner } from '@/components/games/ResultBanner';
import { BalanceBadge } from '@/components/games/BalanceBadge';
import { PayoutTable, useGameConfig } from '@/components/games/PayoutTable';
import { useToast } from '@/components/ui/Toast';
import { useBalance } from '@/hooks/use-balance';

const SPIN_SYMBOLS = ['🍒', '🍋', '🔔', '⭐', '💎', '7️⃣'];

export default function SlotsPage() {
  const { balance, setBalance } = useBalance(0);
  const {
    config: gameConfig,
    error: gameConfigError,
    minBet: configuredMinBet,
    maxBet: configuredMaxBet,
  } = useGameConfig('slots');
  const { error: toastError, success: toastSuccess } = useToast();
  const minBet = configuredMinBet ?? 1;
  const maxBet = configuredMaxBet ?? 350;
  const [amount, setAmount] = useState(10);
  const [loading, setLoading] = useState(false);
  const [spinning, setSpinning] = useState(false);
  const [displayReels, setDisplayReels] = useState<[string, string, string]>(['🍒', '🍒', '🍒']);
  const [result, setResult] = useState<{ payout: number; jackpotHit: boolean; newJackpot: number | null } | null>(null);
  const [jackpot, setJackpot] = useState<number | null>(null);
  const [reelDone, setReelDone] = useState([true, true, true]);

  const spinSlots = useCallback(async () => {
    setLoading(true);
    setSpinning(true);
    setResult(null);
    setReelDone([false, false, false]);

    const key = `slots-${Date.now()}-${Math.random().toString(36).slice(2)}`;

    try {
      const res = await fetch('/api/games/slots/spin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ amount, idempotencyKey: key }),
      });
      const data = await res.json();

      if (!res.ok) {
        toastError('Spin failed', data.message ?? data.error ?? 'Something went wrong.');
        setSpinning(false);
        setReelDone([true, true, true]);
        return;
      }

      const serverReels = data.reels as [string, string, string];

      // Staggered reel stops
      setTimeout(() => { setDisplayReels((r) => [serverReels[0], r[1], r[2]]); setReelDone([true, false, false]); }, 900);
      setTimeout(() => { setDisplayReels((r) => [serverReels[0], serverReels[1], r[2]]); setReelDone([true, true, false]); }, 1400);
      setTimeout(() => {
        setDisplayReels(serverReels);
        setReelDone([true, true, true]);
        setSpinning(false);
        setResult({ payout: data.payout, jackpotHit: data.jackpotHit, newJackpot: data.newJackpot });
        setBalance(data.newBalance);
        if (data.newJackpot !== null) setJackpot(data.newJackpot);
        if (data.jackpotHit) toastSuccess('🎉 JACKPOT!', `You hit the jackpot!`);
        else if (data.payout > 0) toastSuccess('Winner!', `+${data.payout.toLocaleString('en-US')} credits`);
      }, 1900);
    } catch {
      toastError('Network error', 'Could not reach the server.');
      setSpinning(false);
      setReelDone([true, true, true]);
    } finally {
      setLoading(false);
    }
  }, [amount, setBalance, toastError, toastSuccess]);

  const isWin = result && result.payout > 0;

  return (
    <div className="mx-auto max-w-xl space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-gold/15 text-2xl">🎰</span>
          <h1 className="text-3xl font-extrabold tracking-wide text-gradient-gold">SLOTS</h1>
        </div>
        <BalanceBadge balance={balance} />
      </div>

      {/* Jackpot banner */}
      <AnimatePresence>
        {jackpot !== null && (
          <motion.div
            initial={{ opacity: 0, y: -10 }}
            animate={{ opacity: 1, y: 0 }}
            className="flex items-center justify-between rounded-2xl border border-gold/30 bg-gradient-to-r from-gold/15 via-gold/8 to-transparent px-6 py-4 shadow-lg shadow-gold/10"
          >
            <div className="flex items-center gap-2 text-sm font-semibold uppercase tracking-widest text-gold/60">
              <Sparkles size={14} />
              Jackpot Pool
            </div>
            <div className="text-2xl font-extrabold tabular-nums text-gold glow-gold">
              {jackpot.toLocaleString('en-US')}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Reel machine */}
      <div className={`relative overflow-hidden rounded-3xl border-2 transition-all duration-500 ${
        isWin ? 'border-gold/60 shadow-2xl shadow-gold/20' : 'border-white/10 shadow-inner'
      } bg-gradient-to-b from-black/60 to-black/80`}>

        {/* Top chrome strip */}
        <div className="flex items-center justify-between border-b border-white/5 bg-black/40 px-5 py-2">
          <span className="text-xs font-bold uppercase tracking-[0.3em] text-white/20">Parlamentum Slots</span>
          <span className={`h-2 w-2 rounded-full ${spinning ? 'bg-gold animate-pulse' : 'bg-white/10'}`} />
        </div>

        {/* Reels */}
        <div className="flex justify-center gap-3 px-6 py-8">
          {[0, 1, 2].map((i) => (
            <div
              key={i}
              className={`relative flex h-28 w-28 items-center justify-center overflow-hidden rounded-2xl border-2 transition-all duration-300 ${
                reelDone[i] && isWin
                  ? 'border-gold/50 bg-gold/5 shadow-lg shadow-gold/20'
                  : 'border-white/10 bg-black/50'
              }`}
            >
              {/* Spinning ticker */}
              {spinning && !reelDone[i] ? (
                <motion.div
                  className="flex flex-col items-center"
                  animate={{ y: [0, -120, -240, -360, -480] }}
                  transition={{ duration: 0.3, repeat: Infinity, repeatType: 'loop', ease: 'linear' }}
                >
                  {[...SPIN_SYMBOLS, ...SPIN_SYMBOLS].map((s, j) => (
                    <div key={j} className="flex h-28 w-28 items-center justify-center text-5xl">{s}</div>
                  ))}
                </motion.div>
              ) : (
                <motion.div
                  key={displayReels[i]}
                  initial={{ y: -20, opacity: 0 }}
                  animate={{ y: 0, opacity: 1 }}
                  transition={{ type: 'spring', stiffness: 400, damping: 20 }}
                  className="text-6xl select-none"
                >
                  {displayReels[i]}
                </motion.div>
              )}

              {/* Reel shadow overlay */}
              <div className="reel-window pointer-events-none absolute inset-0" />

              {/* Win highlight */}
              {reelDone[i] && isWin && (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: [0, 0.4, 0] }}
                  transition={{ duration: 1, repeat: Infinity }}
                  className="pointer-events-none absolute inset-0 rounded-2xl bg-gold/20"
                />
              )}
            </div>
          ))}
        </div>

        {/* Bottom chrome strip */}
        <div className="border-t border-white/5 bg-black/40 px-5 py-2 text-center text-xs text-white/15 tracking-widest uppercase">
          Spin to win · Jackpot grows every bet
        </div>
      </div>

      {/* Bet controls */}
      <GamePanel title="Place Your Bet">
        <BetControls
          amount={amount}
          onAmountChange={setAmount}
          minBet={minBet}
          maxBet={maxBet}
          disabled={loading || spinning}
          onSubmit={spinSlots}
          submitLabel={spinning ? 'Spinning...' : '🎰  SPIN'}
        />
      </GamePanel>

      {/* Result */}
      <ResultBanner
        won={result ? result.payout > 0 : null}
        message={
          result
            ? result.jackpotHit ? '🎉 JACKPOT! 🎉'
            : result.payout > 0 ? `You won ${result.payout.toLocaleString('en-US')} credits!`
            : 'No match — try again!'
            : ''
        }
        payout={result?.payout}
      />

      <PayoutTable gameSlug="slots" config={gameConfig} configError={gameConfigError} />
    </div>
  );
}
