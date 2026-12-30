'use client';

import { useState, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import clsx from 'clsx';

import { BetControls } from '@/components/games/BetControls';
import { GamePanel } from '@/components/games/GamePanel';
import { ResultBanner } from '@/components/games/ResultBanner';
import { BalanceBadge } from '@/components/games/BalanceBadge';
import { PayoutTable, useGameConfig } from '@/components/games/PayoutTable';
import { useToast } from '@/components/ui/Toast';
import { useBalance } from '@/hooks/use-balance';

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

function CardDisplay({ card, hidden = false }: { card: Card; hidden?: boolean }) {
  const isRed = card.suit === 'H' || card.suit === 'D';
  const suitSymbol: Record<string, string> = { S: '♠', H: '♥', D: '♦', C: '♣' };

  return (
    <motion.div
      initial={{ rotateY: 90, opacity: 0 }}
      animate={{ rotateY: 0, opacity: 1 }}
      transition={{ duration: 0.3 }}
      className={clsx(
        'flex h-20 w-14 flex-col items-center justify-center rounded-lg border-2 font-bold text-sm shadow-lg',
        hidden
          ? 'border-blue-500/40 bg-blue-900/40 text-blue-300'
          : isRed
          ? 'border-red-500/40 bg-white/95 text-red-600'
          : 'border-gray-500/40 bg-white/95 text-gray-900',
      )}
    >
      {hidden ? (
        <span className="text-2xl">🂠</span>
      ) : (
        <>
          <span className="text-lg leading-none">{card.rank}</span>
          <span className="text-base leading-none">{suitSymbol[card.suit] ?? card.suit}</span>
        </>
      )}
    </motion.div>
  );
}

export default function BlackjackPage() {
  const { balance, setBalance } = useBalance(0);
  const {
    config: gameConfig,
    error: gameConfigError,
    minBet: configuredMinBet,
    maxBet: configuredMaxBet,
  } = useGameConfig('blackjack');
  const { error: toastError } = useToast();
  const minBet = configuredMinBet ?? 1;
  const maxBet = configuredMaxBet ?? 500;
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

  // Suppress AnimatePresence unused warning
  void AnimatePresence;

  const startGame = useCallback(async () => {
    setLoading(true);
    const key = `bj-${Date.now()}-${Math.random().toString(36).slice(2)}`;

    try {
      const res = await fetch('/api/games/blackjack/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bet, idempotencyKey: key }),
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
  }, [bet, toastError]);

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

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-3xl font-bold text-gold">BLACKJACK</h1>
        <BalanceBadge balance={balance} />
      </div>

      {/* Dealer hand */}
      {phase !== 'idle' && (
        <GamePanel title={`Dealer's Hand${dealerHand ? ` (${dealerHand.reduce((s, c) => s + (c.rank === 'A' ? 11 : ['J', 'Q', 'K'].includes(c.rank) ? 10 : parseInt(c.rank) || 0), 0)})` : ''}`}>
          <div className="flex flex-wrap gap-2">
            {dealerVisible.map((card, i) => (
              <CardDisplay key={i} card={card} />
            ))}
            {phase === 'player' && <CardDisplay card={{ suit: 'X', rank: '?' }} hidden />}
          </div>
        </GamePanel>
      )}

      {/* Player hands */}
      {playerHands.map((hand, hi) => (
        <GamePanel
          key={hi}
          title={`Your Hand ${playerHands.length > 1 ? hi + 1 : ''} — Value: ${hand.value}${hand.doubled ? ' (doubled)' : ''}`}
        >
          <div className="flex flex-wrap gap-2 mb-4">
            {hand.cards.map((card, ci) => (
              <CardDisplay key={ci} card={card} />
            ))}
          </div>

          {phase === 'player' && hi === currentHandIndex && (
            <div className="flex flex-wrap gap-2">
              {(['hit', 'stand', 'double', 'split'] as const).map((action) => (
                <button
                  key={action}
                  onClick={() => doAction(action, hi)}
                  disabled={loading || (action === 'split' && !hand.canSplit) || (action === 'double' && hand.cards.length !== 2)}
                  title={action === 'split' && !hand.canSplit ? 'Split is available only for a two-card hand with matching value.' : undefined}
                  className="rounded-lg border border-gold/40 bg-gold/10 px-4 py-2 text-sm font-bold capitalize text-gold transition-colors hover:bg-gold/20 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  {action}
                </button>
              ))}
            </div>
          )}

          {settlement?.[hi] && (
            <p className={clsx(
              'mt-2 text-sm font-bold capitalize',
              settlement[hi].outcome === 'win' || settlement[hi].outcome === 'blackjack' ? 'text-emerald' : settlement[hi].outcome === 'push' ? 'text-gold' : 'text-red-400',
            )}>
              {settlement[hi].outcome} {settlement[hi].payout > 0 ? `(+${settlement[hi].payout})` : ''}
            </p>
          )}
        </GamePanel>
      ))}

      {/* Start / deal */}
      {phase === 'idle' && (
        <GamePanel title="New Game">
          <BetControls
            amount={bet}
            onAmountChange={setBet}
            minBet={minBet}
            maxBet={maxBet}
            disabled={loading}
            onSubmit={startGame}
            submitLabel="Deal Cards"
          />
        </GamePanel>
      )}

      <PayoutTable gameSlug="blackjack" config={gameConfig} configError={gameConfigError} />

      {phase === 'done' && (
        <div className="text-center">
          <ResultBanner
            won={totalPayout > 0}
            message={totalPayout > 0 ? `You won ${totalPayout} credits!` : 'Better luck next time!'}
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
    </div>
  );
}
