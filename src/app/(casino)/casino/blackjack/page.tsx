'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { motion } from 'framer-motion';
import clsx from 'clsx';

import { GamePanel } from '@/components/games/GamePanel';
import { ResultBanner } from '@/components/games/ResultBanner';
import { BalanceBadge } from '@/components/games/BalanceBadge';
import { PayoutTable, useGameConfig } from '@/components/games/PayoutTable';
import { useToast } from '@/components/ui/Toast';
import { useBalance } from '@/hooks/use-balance';
import { playChipSound } from '@/components/games/roulette/roulette-audio';
import {
  CHIP_DENOMINATIONS,
  CHIP_STYLES,
  chipLabel,
  formatCredits,
  type BetSelection,
} from '@/components/games/roulette/roulette-constants';

const Blackjack3D = dynamic(
  () => import('@/components/games/cards/Blackjack3D').then((m) => m.Blackjack3D),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-[520px] w-full items-center justify-center bg-[#0a070b]">
        <span className="flex items-center gap-3 text-sm font-medium text-gold">
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-gold/30 border-t-gold" />
          Preparing the table…
        </span>
      </div>
    ),
  },
);

interface Card {
  suit: string;
  rank: string;
}

interface HandState {
  cards: Card[];
  bet: number;
  doubled: boolean;
  value: number;
  canSplit: boolean;
  outcome?: string;
  payout?: number;
}

const handValue = (cards: Card[]): number => {
  let value = 0;
  let aces = 0;
  for (const c of cards) {
    if (c.rank === 'A') { aces += 1; value += 11; }
    else if (['J', 'Q', 'K'].includes(c.rank)) value += 10;
    else value += parseInt(c.rank, 10) || 0;
  }
  while (value > 21 && aces > 0) { value -= 10; aces -= 1; }
  return value;
};

export default function BlackjackPage() {
  const { balance, setBalance } = useBalance(0);
  const {
    config: gameConfig,
    error: gameConfigError,
    minBet: configuredMinBet,
    maxBet: configuredMaxBet,
  } = useGameConfig('blackjack');
  const { error: toastError, warning: toastWarning } = useToast();
  const minBet = configuredMinBet ?? 1;
  const maxBet = configuredMaxBet ?? 500;

  const [chipDenomination, setChipDenomination] = useState(25);
  const [bet, setBet] = useState(25);
  const [loading, setLoading] = useState(false);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [playerHands, setPlayerHands] = useState<HandState[]>([]);
  const [dealerVisible, setDealerVisible] = useState<Card[]>([]);
  const [dealerHand, setDealerHand] = useState<Card[] | null>(null);
  const [phase, setPhase] = useState<'idle' | 'player' | 'done'>('idle');
  const [currentHandIndex, setCurrentHandIndex] = useState(0);
  const [settlement, setSettlement] = useState<Array<{ outcome: string; payout: number }> | null>(null);
  const [totalPayout, setTotalPayout] = useState(0);

  const totalStake = bet;

  const startGame = useCallback(async () => {
    if (totalStake < minBet || totalStake > maxBet) {
      toastWarning('Bet out of range', `Bet must be ${formatCredits(minBet)}–${formatCredits(maxBet)} credits.`);
      return;
    }
    if (balance < totalStake) {
      toastWarning('Not enough credits', `Your balance is ${formatCredits(balance)} credits.`);
      return;
    }
    setLoading(true);
    const key = `bj-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    try {
      const res = await fetch('/api/games/blackjack/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bet: totalStake, idempotencyKey: key }),
      });
      const data = await res.json();
      if (!res.ok) {
        toastError('Could not start game', data.message ?? data.error ?? 'Something went wrong.');
        return;
      }
      setSessionId(data.sessionId);
      setPlayerHands(data.playerHands);
      setDealerVisible(data.dealerVisible);
      setDealerHand(null);
      setPhase('player');
      setCurrentHandIndex(data.currentHandIndex ?? 0);
      setSettlement(null);
      setTotalPayout(0);
    } catch {
      toastError('Network error', 'Could not reach the server.');
    } finally {
      setLoading(false);
    }
  }, [totalStake, minBet, maxBet, balance, toastError, toastWarning]);

  const doAction = useCallback(
    async (action: 'hit' | 'stand' | 'double' | 'split', handIndex = 0) => {
      if (!sessionId) return;
      setLoading(true);
      try {
        const res = await fetch('/api/games/blackjack/action', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sessionId, action, handIndex }),
        });
        const data = await res.json();
        if (!res.ok) {
          toastError('Action failed', data.message ?? data.error ?? 'Something went wrong.');
          return;
        }
        setPlayerHands(data.playerHands);
        if (data.phase === 'done') {
          setDealerHand(data.dealerHand);
          setDealerVisible(data.dealerHand);
          setPhase('done');
          setSettlement(data.settlement);
          setTotalPayout(data.totalPayout ?? 0);
          setBalance(data.newBalance);
        } else {
          setDealerVisible(data.dealerVisible ?? dealerVisible);
          setCurrentHandIndex(data.currentHandIndex ?? currentHandIndex);
          setPhase('player');
        }
      } catch {
        toastError('Network error', 'Could not reach the server.');
      } finally {
        setLoading(false);
      }
    },
    [sessionId, dealerVisible, currentHandIndex, setBalance, toastError],
  );

  const reset = () => {
    setSessionId(null);
    setPlayerHands([]);
    setDealerVisible([]);
    setDealerHand(null);
    setPhase('idle');
    setSettlement(null);
    setTotalPayout(0);
  };

  const addChip = (denom: number) => {
    if (phase !== 'idle') return;
    if (totalStake + denom > maxBet) {
      toastWarning('Bet limit reached', `Max bet is ${formatCredits(maxBet)} credits.`);
      return;
    }
    if (balance < totalStake + denom) {
      toastWarning('Not enough credits', `Balance: ${formatCredits(balance)} credits.`);
      return;
    }
    setBet((prev) => prev + denom);
    playChipSound(denom);
  };

  const removeChip = () => {
    if (phase !== 'idle') return;
    setBet((prev) => Math.max(minBet, prev - chipDenomination));
    playChipSound(chipDenomination);
  };

  const canDeal = phase === 'idle' && totalStake >= minBet && totalStake <= maxBet && totalStake <= balance;

  const dealerTotal = dealerHand ? handValue(dealerHand) : 0;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-3xl font-bold text-gold">BLACKJACK</h1>
        <BalanceBadge balance={balance} />
      </div>

      {gameConfigError && (
        <div className="rounded-lg border border-red-500/40 bg-red-500/10 p-4 text-red-400">
          Could not load blackjack configuration. Using default bet limits.
        </div>
      )}

      {/* 3D Table */}
      <div className="relative h-[520px] w-full rounded-2xl border border-gold/25 bg-[#0a070b] overflow-hidden shadow-2xl">
        <Blackjack3D
          bet={bet}
          chipDenomination={chipDenomination}
          dealerVisible={dealerVisible}
          playerHands={playerHands.map((h) => h.cards)}
          phase={phase}
          onPlaceBet={startGame}
          onAddChip={addChip}
          lowQuality={false}
        />
        <div className="pointer-events-none absolute left-3 top-3 z-20 flex items-center gap-2">
          {phase === 'done' ? (
            <div className="rounded-full border border-white/15 bg-black/65 px-3 py-1.5 text-xs font-semibold text-white/85 shadow-lg backdrop-blur">
              Hand complete — {totalPayout > 0 ? `+${formatCredits(totalPayout)}` : 'no payout'}
            </div>
          ) : phase === 'player' ? (
            <div className="rounded-full border border-gold/25 bg-black/65 px-3 py-1.5 text-xs font-semibold text-gold shadow-lg backdrop-blur">
              Your turn — Hand {currentHandIndex + 1}
            </div>
          ) : (
            <div className="rounded-full border border-white/10 bg-black/55 px-3 py-1.5 text-xs font-medium text-white/65 shadow-lg backdrop-blur">
              Place your bet · {formatCredits(minBet)}–{formatCredits(maxBet)} credits
            </div>
          )}
        </div>
      </div>

      {/* Bet controls */}
      <div className="glass-panel border-gold/15 p-4">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <span className="text-xs text-white/40">Chip</span>
            {CHIP_DENOMINATIONS.map((value) => {
              const style = CHIP_STYLES[value];
              const selected = value === chipDenomination;
              return (
                <button
                  key={value}
                  type="button"
                  disabled={phase !== 'idle'}
                  onClick={() => {
                    setChipDenomination(value);
                    playChipSound(value);
                  }}
                  aria-pressed={selected}
                  className={`relative flex h-10 w-10 items-center justify-center rounded-full border-[3px] text-[10px] font-extrabold transition-all disabled:opacity-50 ${
                    selected
                      ? 'scale-105 ring-2 ring-gold ring-offset-2 ring-offset-black'
                      : 'opacity-80 hover:scale-105 hover:opacity-100'
                  }`}
                  style={{
                    background: `radial-gradient(circle at 35% 30%, rgba(255,255,255,0.35), transparent 48%), ${style.base}`,
                    borderColor: style.stripe,
                    color: style.text,
                  }}
                >
                  {chipLabel(value)}
                </button>
              );
            })}
          </div>

          <div className="flex-1">
            <div className="flex items-center justify-between text-xs text-white/40 mb-1">
              <span>Bet</span>
              <span className="tabular-nums text-gold">{formatCredits(totalStake)}</span>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => removeChip()}
                disabled={phase !== 'idle' || bet <= minBet}
                className="rounded-lg border border-white/10 px-3 py-1.5 text-xs font-bold text-white/60 hover:text-gold disabled:opacity-35"
              >
                −
              </button>
              <button
                onClick={() => addChip(chipDenomination)}
                disabled={phase !== 'idle' || !canDeal}
                className="rounded-lg border border-gold/40 bg-gold/10 px-3 py-1.5 text-xs font-bold text-gold hover:bg-gold/20 disabled:opacity-35"
              >
                +
              </button>
            </div>
          </div>

          <button
            onClick={() => void startGame()}
            disabled={!canDeal || loading}
            className={`rounded-xl px-8 py-3 font-bold text-center transition-all ${
              canDeal && !loading
                ? 'bg-gold text-background shadow-[0_0_20px_rgba(201,168,76,0.4)] hover:bg-gold-light'
                : 'bg-white/5 border border-white/10 text-white/40 cursor-not-allowed'}
            `}
          >
            {loading ? 'Dealing…' : 'Deal Cards'}
          </button>
        </div>
      </div>

      {/* Player actions */}
      {phase === 'player' && (
        <GamePanel title={`Your Hand ${playerHands.length > 1 ? currentHandIndex + 1 : ''} — Value: ${playerHands[currentHandIndex]?.value ?? 0}`}>
          <div className="flex flex-wrap gap-2">
            {(['hit', 'stand', 'double', 'split'] as const).map((action) => (
              <button
                key={action}
                onClick={() => doAction(action, currentHandIndex)}
                disabled={
                  loading ||
                  (action === 'split' && !playerHands[currentHandIndex]?.canSplit) ||
                  (action === 'double' && playerHands[currentHandIndex]?.cards.length !== 2)
                }
                title={
                  action === 'split' && !playerHands[currentHandIndex]?.canSplit
                    ? 'Split only for matching two-card hand.'
                    : action === 'double' && playerHands[currentHandIndex]?.cards.length !== 2
                      ? 'Double only on first two cards.'
                      : undefined
                }
                className="rounded-lg border border-gold/40 bg-gold/10 px-4 py-2 text-sm font-bold capitalize text-gold transition-colors hover:bg-gold/20 disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {action}
              </button>
            ))}
          </div>
        </GamePanel>
      )}

      {settlement && playerHands.map((hand, hi) => (
        <p key={hi} className={clsx(
          'text-sm font-bold capitalize',
          settlement[hi].outcome === 'win' || settlement[hi].outcome === 'blackjack' ? 'text-emerald' : settlement[hi].outcome === 'push' ? 'text-gold' : 'text-red-400',
        )}>
          {settlement[hi].outcome} {settlement[hi].payout > 0 ? `(+${settlement[hi].payout})` : ''}
        </p>
      ))}

      {phase === 'done' && (
        <div className="text-center">
          <ResultBanner
            won={totalPayout > 0}
            message={totalPayout > 0 ? `You won ${formatCredits(totalPayout)} credits!` : 'Better luck next time!'}
            payout={totalPayout > 0 ? totalPayout : undefined}
          />
          <button
            onClick={reset}
            className="mt-4 rounded-xl bg-gold px-8 py-3 font-bold text-background transition-colors hover:bg-gold-light"
          >
            Play Again
          </button>
        </div>
      )}

      <PayoutTable gameSlug="blackjack" config={gameConfig} configError={gameConfigError} />
    </div>
  );
}
