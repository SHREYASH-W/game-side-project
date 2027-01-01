'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';

import { GamePanel } from '@/components/games/GamePanel';
import { GamePageHeader } from '@/components/games/GamePageHeader';
import { ResultBanner } from '@/components/games/ResultBanner';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { PayoutTable, useGameConfig } from '@/components/games/PayoutTable';
import { useToast } from '@/components/ui/Toast';
import { useBalance } from '@/hooks/use-balance';
import { useAudio } from '@/components/audio/AudioProvider';
import {
  CHIP_DENOMINATIONS,
  CHIP_STYLES,
  chipLabel,
  formatCredits,
} from '@/components/games/roulette/roulette-constants';

const Blackjack3D = dynamic(
  () => import('@/components/games/cards/Blackjack3D').then((m) => m.Blackjack3D),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-[430px] w-full items-center justify-center bg-[radial-gradient(ellipse_at_50%_20%,rgb(var(--accent-rgb)/0.15)_0%,rgb(var(--bg-rgb)/0.95)_65%)] sm:h-[520px] lg:h-[600px]">
        <span className="flex items-center gap-3 text-sm font-medium text-[color:var(--accent)]">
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
  settled?: boolean;
  outcome?: string;
  payout?: number;
}

interface SettlementHand {
  handIndex: number;
  playerValue: number;
  dealerValue: number;
  outcome: string;
  payout: number;
  stake: number;
}

const handValue = (cards: Card[]): number => {
  let value = 0;
  let aces = 0;
  for (const c of cards) {
    if (c.rank === 'A') {
      aces += 1;
      value += 11;
    } else if (['J', 'Q', 'K'].includes(c.rank)) value += 10;
    else value += parseInt(c.rank, 10) || 0;
  }
  while (value > 21 && aces > 0) {
    value -= 10;
    aces -= 1;
  }
  return value;
};

const OUTCOME_LABEL: Record<string, string> = {
  blackjack: 'Blackjack!',
  win: 'Win',
  push: 'Push',
  loss: 'Loss',
  bust: 'Bust',
};

export default function BlackjackPage() {
  const { balance, setBalance, refetch } = useBalance(0);
  const {
    config: gameConfig,
    error: gameConfigError,
    minBet: configuredMinBet,
    maxBet: configuredMaxBet,
  } = useGameConfig('blackjack');
  const { error: toastError, warning: toastWarning } = useToast();
  const { play: playAudio } = useAudio();
  const minBet = configuredMinBet ?? 1;
  const maxBet = configuredMaxBet ?? 500;

  const [chipDenomination, setChipDenomination] = useState(25);
  const [chips, setChips] = useState<number[]>([25]);
  const [loading, setLoading] = useState(false);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [playerHands, setPlayerHands] = useState<HandState[]>([]);
  const [dealerVisible, setDealerVisible] = useState<Card[]>([]);
  const [dealerHand, setDealerHand] = useState<Card[] | null>(null);
  const [phase, setPhase] = useState<'idle' | 'player' | 'done'>('idle');
  const [currentHandIndex, setCurrentHandIndex] = useState(0);
  const [settlement, setSettlement] = useState<SettlementHand[] | null>(null);
  const [totalPayout, setTotalPayout] = useState(0);
  const busyRef = useRef(false);

  const totalStake = useMemo(() => chips.reduce((sum, chip) => sum + chip, 0), [chips]);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  const applyBalance = useCallback(
    (data: { balance?: unknown; newBalance?: unknown }) => {
      const next =
        typeof data.balance === 'number'
          ? data.balance
          : typeof data.newBalance === 'number'
            ? data.newBalance
            : null;
      if (next !== null) setBalance(next);
    },
    [setBalance],
  );

  const playBlackjackOutcome = useCallback(
    (data: { phase?: unknown; settlement?: unknown; playerHands?: unknown; totalPayout?: unknown }) => {
      if (data.phase !== 'done') return;
      const outcomes = Array.isArray(data.settlement)
        ? data.settlement
            .map((item) => (item && typeof item === 'object' ? (item as { outcome?: unknown }).outcome : null))
            .filter((outcome): outcome is string => typeof outcome === 'string')
        : [];
      const hands = Array.isArray(data.playerHands) ? data.playerHands : [];
      const stake = hands.reduce((sum, hand) => {
        const bet = hand && typeof hand === 'object' ? (hand as { bet?: unknown }).bet : 0;
        return sum + (typeof bet === 'number' ? bet : 0);
      }, 0);
      const payout = typeof data.totalPayout === 'number' ? data.totalPayout : 0;
      if (outcomes.length > 0 && outcomes.every((outcome) => outcome === 'push')) {
        playAudio('blackjack', 'push');
      } else if (payout > stake) {
        playAudio('blackjack', 'win');
      } else if (payout === stake) {
        playAudio('blackjack', 'push');
      } else {
        playAudio('blackjack', 'lose');
      }
    },
    [playAudio],
  );

  const startGame = useCallback(async () => {
    if (busyRef.current) return;
    if (totalStake < minBet || totalStake > maxBet) {
      toastWarning(
        'Bet out of range',
        `Bet must be ${formatCredits(minBet)}–${formatCredits(maxBet)} credits.`,
      );
      return;
    }
    if (balance < totalStake) {
      toastWarning('Not enough credits', `Your balance is ${formatCredits(balance)} credits.`);
      return;
    }
    busyRef.current = true;
    setLoading(true);
    const key = `bj-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    try {
      const res = await fetch('/api/games/blackjack/session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bet: totalStake, idempotencyKey: key }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toastError('Could not start game', data.message ?? data.error ?? 'Something went wrong.');
        return;
      }
      applyBalance(data);
      setSessionId(data.sessionId);
      setPlayerHands(Array.isArray(data.playerHands) ? data.playerHands : []);
      setCurrentHandIndex(data.currentHandIndex ?? 0);
      setTotalPayout(typeof data.totalPayout === 'number' ? data.totalPayout : 0);
      if (data.phase === 'done') {
        setDealerHand(data.dealerHand ?? null);
        setDealerVisible(data.dealerHand ?? data.dealerVisible ?? []);
        setPhase('done');
        setSettlement(Array.isArray(data.settlement) ? data.settlement : null);
      } else {
        setDealerVisible(data.dealerVisible ?? []);
        setDealerHand(null);
        setPhase('player');
        setSettlement(null);
      }
      if (data.phase === 'done') playBlackjackOutcome(data);
      else playAudio('blackjack', 'deal');
    } catch {
      toastError('Network error', 'Could not reach the server.');
    } finally {
      busyRef.current = false;
      setLoading(false);
    }
  }, [applyBalance, balance, maxBet, minBet, toastError, toastWarning, totalStake, playAudio, playBlackjackOutcome]);

  const doAction = useCallback(
    async (action: 'hit' | 'stand' | 'double' | 'split', handIndex: number) => {
      if (!sessionId || busyRef.current) return;
      busyRef.current = true;
      setLoading(true);
      try {
        const res = await fetch('/api/games/blackjack/action', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sessionId, action, handIndex }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          toastError('Action failed', data.message ?? data.error ?? 'Something went wrong.');
          return;
        }
        applyBalance(data);
        setPlayerHands(Array.isArray(data.playerHands) ? data.playerHands : []);
        if (data.phase === 'done') {
          setDealerHand(data.dealerHand ?? null);
          setDealerVisible(data.dealerHand ?? data.dealerVisible ?? []);
          setPhase('done');
          setCurrentHandIndex(0);
          setSettlement(Array.isArray(data.settlement) ? data.settlement : null);
          setTotalPayout(typeof data.totalPayout === 'number' ? data.totalPayout : 0);
          playBlackjackOutcome(data);
        } else {
          setDealerVisible(data.dealerVisible ?? []);
          setCurrentHandIndex(data.currentHandIndex ?? 0);
          setPhase('player');
          playAudio('blackjack', action === 'stand' ? 'click' : action === 'split' ? 'deal' : 'card');
        }
      } catch {
        toastError('Network error', 'Could not reach the server.');
      } finally {
        busyRef.current = false;
        setLoading(false);
      }
    },
    [applyBalance, sessionId, toastError, playAudio, playBlackjackOutcome],
  );

  const reset = () => {
    if (busyRef.current) return;
    setSessionId(null);
    setPlayerHands([]);
    setDealerVisible([]);
    setDealerHand(null);
    setPhase('idle');
    setCurrentHandIndex(0);
    setSettlement(null);
    setTotalPayout(0);
  };

  const addChip = (denom: number) => {
    if (phase !== 'idle') return;
    if (totalStake + denom > maxBet) {
      toastWarning('Bet limit reached', `Max bet is ${formatCredits(maxBet)} credits.`);
      return;
    }
    if (balance > 0 && totalStake + denom > balance) {
      toastWarning('Not enough credits', `Balance: ${formatCredits(balance)} credits.`);
      return;
    }
    setChips((prev) => [...prev, denom]);
    playAudio('blackjack', 'chip', { value: denom });
  };

  const removeChip = () => {
    if (phase !== 'idle' || chips.length === 0) return;
    const removed = chips[chips.length - 1];
    setChips((prev) => prev.slice(0, -1));
    playAudio('blackjack', 'chip', { value: removed });
  };

  const clearChips = () => {
    if (phase !== 'idle' || chips.length === 0) return;
    setChips([]);
  };

  const currentHand = playerHands[currentHandIndex];
  const canDeal =
    phase === 'idle' && totalStake >= minBet && totalStake <= maxBet && totalStake <= balance;
  const needsMoreCreditsForDouble = Boolean(currentHand && balance < currentHand.bet);

  const dealerShownValue = dealerHand ? handValue(dealerHand) : handValue(dealerVisible);
  const actualStake = playerHands.reduce((sum, hand) => sum + hand.bet, 0);
  const netResult = totalPayout - actualStake;
  const handOutcomes = playerHands
    .map((hand, index) => settlement?.[index]?.outcome ?? hand.outcome)
    .filter((outcome): outcome is string => Boolean(outcome));
  const allPush =
    phase === 'done' && handOutcomes.length > 0 && handOutcomes.every((outcome) => outcome === 'push');
  const breakEven = phase === 'done' && !allPush && netResult === 0;

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <GamePageHeader emoji="🃏" title="Blackjack" breadcrumb="Blackjack" />

      {gameConfigError && (
        <div className="rounded-lg border border-danger/40 bg-danger/10 p-4 text-[color:var(--danger)]">
          Could not load blackjack configuration. Using default bet limits.
        </div>
      )}

      {/* 3D Table */}
      <div className="relative">
        <Blackjack3D
          bet={phase === 'idle' ? totalStake : actualStake}
          chipBreakdown={phase === 'idle' ? chips : undefined}
          dealerVisible={dealerVisible}
          playerHands={playerHands.map((h) => h.cards)}
          phase={phase}
          activeHandIndex={phase === 'player' ? currentHandIndex : 0}
        />

        <div className="pointer-events-none absolute left-3 top-3 z-20 flex flex-wrap items-center gap-2">
          {phase === 'done' ? (
            <div className="rounded-full border border-[color:var(--border)] bg-[rgb(var(--bg-rgb)/0.65)] px-3 py-1.5 text-xs font-semibold text-[color:var(--text)] shadow-lg backdrop-blur">
              Hand complete —{' '}
              {netResult > 0
                ? `+${formatCredits(netResult)}`
                : netResult < 0
                  ? `-${formatCredits(Math.abs(netResult))}`
                  : allPush
                    ? 'push'
                    : 'break even'}
            </div>
          ) : phase === 'player' ? (
            <div className="rounded-full border border-gold/25 bg-[rgb(var(--bg-rgb)/0.65)] px-3 py-1.5 text-xs font-semibold text-gold shadow-lg backdrop-blur">
              Your turn
              {playerHands.length > 1
                ? ` — Hand ${currentHandIndex + 1} of ${playerHands.length}`
                : ''}
            </div>
          ) : (
            <div className="rounded-full border border-[color:var(--border)] bg-[rgb(var(--bg-rgb)/0.55)] px-3 py-1.5 text-xs font-medium text-[color:var(--text-muted)] shadow-lg backdrop-blur">
              Place your bet · {formatCredits(minBet)}–{formatCredits(maxBet)} credits
            </div>
          )}
        </div>

        {(phase === 'player' || phase === 'done') && (
          <div className="pointer-events-none absolute right-3 top-3 z-20 flex flex-col items-end gap-1.5 text-xs font-semibold">
            <div className="rounded-full border border-[color:var(--border)] bg-[rgb(var(--bg-rgb)/0.6)] px-3 py-1 text-[color:var(--text)] backdrop-blur">
              Dealer {phase === 'player' ? `· ${handValue(dealerVisible)} + ?` : `· ${dealerShownValue}`}
            </div>
            {playerHands.map((hand, index) => (
              <div
                key={index}
                className={
                  phase === 'player' && index === currentHandIndex
                    ? 'rounded-full border border-gold/50 bg-gold/20 px-3 py-1 text-gold backdrop-blur'
                    : 'rounded-full border border-[color:var(--border)] bg-[rgb(var(--bg-rgb)/0.6)] px-3 py-1 text-[color:var(--text-muted)] backdrop-blur'
                }
              >
                {playerHands.length > 1 ? `Hand ${index + 1} · ` : 'You · '}
                {hand.value}
                {hand.outcome ? ` · ${OUTCOME_LABEL[hand.outcome] ?? hand.outcome}` : ''}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Bet controls */}
      {phase === 'idle' && (
        <Card className="p-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs text-[color:var(--text-muted)]">Chip</span>
              {CHIP_DENOMINATIONS.map((value) => {
                const style = CHIP_STYLES[value];
                const selected = value === chipDenomination;
                return (
                  <button
                    key={value}
                    type="button"
                    disabled={loading}
                    onClick={() => {
                      setChipDenomination(value);
                      playAudio('blackjack', 'chip', { value });
                    }}
                    aria-pressed={selected}
                    aria-label={`Select ${value} credit chip`}
                    className={`relative flex h-10 w-10 items-center justify-center rounded-full border-[3px] text-[10px] font-extrabold transition-all disabled:opacity-50 ${
                      selected
                        ? 'scale-105 ring-2 ring-gold ring-offset-2 ring-offset-[color:var(--bg)]'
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

            <div className="min-w-[150px] flex-1">
              <div className="mb-1 flex items-center justify-between text-xs text-[color:var(--text-muted)]">
                <span>Bet</span>
                <span className="tabular-nums text-gold">{formatCredits(totalStake)}</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => addChip(chipDenomination)}
                  disabled={loading}
                >
                  + Add {chipLabel(chipDenomination)}
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={removeChip}
                  disabled={loading || chips.length === 0}
                >
                  Undo
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={clearChips}
                  disabled={loading || chips.length === 0}
                >
                  Clear
                </Button>
              </div>
              {chips.length > 0 && (
                <div className="mt-2 flex flex-wrap gap-1" aria-label="Chips in bet">
                  {chips.map((chip, index) => (
                    <span
                      key={index}
                      className="inline-flex h-5 min-w-5 items-center justify-center rounded-full border border-[color:var(--border)] bg-[rgb(var(--surface-rgb)/0.6)] px-1 text-[10px] font-semibold tabular-nums text-[color:var(--text-muted)]"
                    >
                      {chipLabel(chip)}
                    </span>
                  ))}
                </div>
              )}
            </div>

            <Button
              variant="primary"
              size="lg"
              onClick={() => void startGame()}
              disabled={!canDeal || loading}
            >
              {loading ? 'Dealing…' : 'Deal Cards'}
            </Button>
          </div>
          {totalStake > 0 && totalStake < minBet && (
            <p className="mt-2 text-xs text-[rgb(var(--accent-rgb)/0.8)]">
              Minimum bet is {formatCredits(minBet)} credits — add more chips to deal.
            </p>
          )}
          {totalStake > 0 && totalStake > balance && (
            <p className="mt-2 text-xs text-[rgb(var(--danger-rgb)/0.85)]">
              Your bet exceeds your balance of {formatCredits(balance)} credits.
            </p>
          )}
        </Card>
      )}

      {/* Player actions */}
      {phase === 'player' && currentHand && (
        <GamePanel
          title={`Your Hand ${playerHands.length > 1 ? currentHandIndex + 1 : ''} — Value: ${currentHand.value}`}
        >
          {playerHands.length > 1 && (
            <div className="mb-3 flex flex-wrap gap-2">
              {playerHands.map((hand, index) => (
                <Badge
                  key={index}
                  variant={index === currentHandIndex ? 'gold' : 'info'}
                  className={
                    index === currentHandIndex
                      ? undefined
                      : hand.settled || hand.value > 21
                        ? 'bg-transparent text-[rgb(var(--text-muted-rgb)/0.6)]'
                        : undefined
                  }
                >
                  Hand {index + 1}: {hand.value}
                  {hand.value > 21 ? ' bust' : hand.settled ? ' ✓' : ''}
                </Badge>
              ))}
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            {(['hit', 'stand', 'double', 'split'] as const).map((action) => {
              const needsTwoCards = action === 'double' && currentHand.cards.length !== 2;
              const cannotSplit = action === 'split' && !currentHand.canSplit;
              const cannotHit = action === 'hit' && currentHand.value >= 21;
              const noExtraCredits =
                (action === 'double' || action === 'split') && needsMoreCreditsForDouble;
              const disabled =
                loading || needsTwoCards || cannotSplit || cannotHit || noExtraCredits;
              const title =
                action === 'split' && !currentHand.canSplit
                  ? 'Split only for matching two-card hand.'
                  : needsTwoCards
                    ? 'Double only on first two cards.'
                    : cannotHit
                      ? 'Your hand is 21 — stand to finish it.'
                      : noExtraCredits
                        ? `You need ${formatCredits(currentHand.bet)} more credits to ${action}.`
                        : undefined;
              return (
                <Button
                  key={action}
                  variant={action === 'hit' ? 'primary' : 'secondary'}
                  onClick={() => void doAction(action, currentHandIndex)}
                  disabled={disabled}
                  title={title}
                  className="capitalize"
                >
                  {action === 'double' ? 'Double' : action}
                </Button>
              );
            })}
          </div>
          {needsMoreCreditsForDouble && (
            <p className="mt-2 text-xs text-[color:var(--text-muted)]">
              Doubling or splitting needs another {formatCredits(currentHand.bet)} credits.
            </p>
          )}
        </GamePanel>
      )}

      {/* Per-hand results */}
      {phase === 'done' && playerHands.length > 0 && (
        <div className="flex flex-wrap justify-center gap-3">
          {playerHands.map((hand, hi) => {
            const result = settlement?.[hi];
            const outcome = result?.outcome ?? hand.outcome;
            const payout = result?.payout ?? hand.payout ?? 0;
            const stake = result?.stake ?? hand.bet;
            if (!outcome) return null;
            const profit = payout - stake;
            const badgeVariant =
              outcome === 'blackjack' || outcome === 'win'
                ? 'success'
                : outcome === 'push'
                  ? 'gold'
                  : 'danger';
            return (
              <Badge
                key={hi}
                variant={badgeVariant}
                className="flex-col gap-0.5 rounded-2xl px-4 py-2 text-center text-sm"
              >
                <span className="font-bold">
                  {playerHands.length > 1 ? `Hand ${hi + 1}: ` : ''}
                  {OUTCOME_LABEL[outcome] ?? outcome}
                </span>
                <span className="text-xs font-medium opacity-80">
                  {profit > 0
                    ? `+${formatCredits(profit)} profit`
                    : outcome === 'push'
                      ? `Stake returned (${formatCredits(stake)})`
                      : `−${formatCredits(stake)}`}
                </span>
              </Badge>
            );
          })}
        </div>
      )}

      {phase === 'done' && (
        <div className="text-center">
          {allPush ? (
            <Card className="border-[rgb(var(--accent-rgb)/0.3)] bg-gradient-to-br from-gold/15 via-gold/5 to-transparent px-6 py-5">
              <p className="text-lg font-bold text-gold">Push — it&apos;s a tie!</p>
              <p className="mt-1 text-sm text-[color:var(--text-muted)]">
                Your {formatCredits(actualStake)} credit wager was returned.
              </p>
            </Card>
          ) : breakEven ? (
            <Card className="border-[rgb(var(--accent-rgb)/0.3)] bg-gradient-to-br from-gold/15 via-gold/5 to-transparent px-6 py-5">
              <p className="text-lg font-bold text-gold">Break even</p>
              <p className="mt-1 text-sm text-[color:var(--text-muted)]">
                Your winnings matched your {formatCredits(actualStake)} credit wager.
              </p>
            </Card>
          ) : netResult > 0 ? (
            <ResultBanner won message="You won!" payout={netResult} />
          ) : (
            <ResultBanner won={false} message="Better luck next time!" />
          )}

          <div className="mt-4 flex flex-wrap justify-center gap-3">
            <Button
              variant="secondary"
              size="lg"
              onClick={() => {
                reset();
              }}
            >
              Change Bet
            </Button>
            <Button
              variant="primary"
              size="lg"
              onClick={() => void startGame()}
              disabled={loading || totalStake < minBet || totalStake > maxBet || totalStake > balance}
            >
              {loading ? 'Dealing…' : `Play Again · ${formatCredits(totalStake)}`}
            </Button>
          </div>
        </div>
      )}

      <PayoutTable gameSlug="blackjack" config={gameConfig} configError={gameConfigError} />
    </div>
  );
}
