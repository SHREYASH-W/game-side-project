'use client';

import { use, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import dynamic from 'next/dynamic';
import { motion, AnimatePresence } from 'framer-motion';
import clsx from 'clsx';

import {
  useTableSocket,
  type PokerCard,
  type PokerSeat,
  type PokerTableState,
} from '@/hooks/use-table-socket';
import { formatCredits } from '@/components/games/roulette/roulette-constants';

const Poker3DScene = dynamic(
  () => import('@/components/games/cards/Poker3D').then((m) => m.Poker3D),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-[430px] w-full items-center justify-center rounded-2xl border border-gold/25 bg-[radial-gradient(ellipse_at_50%_20%,#2a1710_0%,#0b0607_65%)] sm:h-[500px] lg:h-[560px]">
        <span className="flex items-center gap-3 text-sm font-medium text-gold">
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-gold/30 border-t-gold" />
          Preparing the table…
        </span>
      </div>
    ),
  },
);

const SUIT_SYMBOL: Record<string, string> = { S: '♠', H: '♥', D: '♦', C: '♣' };
const SUIT_NAME: Record<string, string> = {
  S: 'spades',
  H: 'hearts',
  D: 'diamonds',
  C: 'clubs',
};
const RANK_TEXT: Record<number, string> = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A' };

const HAND_CATEGORY: Record<number, string> = {
  1: 'High Card',
  2: 'Pair',
  3: 'Two Pair',
  4: 'Three of a Kind',
  5: 'Straight',
  6: 'Flush',
  7: 'Full House',
  8: 'Four of a Kind',
  9: 'Straight Flush',
};

const ACTIVE_PHASES = new Set(['preflop', 'flop', 'turn', 'river']);

function cardRank(rank: number): string {
  return RANK_TEXT[rank] ?? String(rank);
}

function MiniCard({ card, hidden = false }: { card?: PokerCard | null; hidden?: boolean }) {
  if (hidden || !card) {
    return (
      <div
        className="flex h-12 w-9 items-center justify-center rounded-lg border border-white/15 bg-gradient-to-br from-[#1b3a63] to-[#0f2542] text-xs font-bold text-gold/50 shadow-inner"
        aria-label="Hidden card"
      >
        ★
      </div>
    );
  }
  const isRed = card.suit === 'H' || card.suit === 'D';
  return (
    <div
      className={clsx(
        'flex h-12 w-9 flex-col items-center justify-center rounded-lg border bg-white shadow-md',
        isRed ? 'border-red-200 text-red-700' : 'border-neutral-200 text-neutral-900',
      )}
      aria-label={`${cardRank(card.rank)} of ${SUIT_NAME[card.suit] ?? card.suit}`}
    >
      <span className="text-base font-extrabold leading-none">{cardRank(card.rank)}</span>
      <span className="text-base leading-none">{SUIT_SYMBOL[card.suit] ?? card.suit}</span>
    </div>
  );
}

interface ShowdownSummary {
  ranked: { id: string; name: string; label: string; won: number }[];
  winners: { id: string; name: string; amount: number }[];
  totalRake: number;
}

function buildShowdownSummary(tableState: PokerTableState): ShowdownSummary | null {
  const result = tableState.lastShowdownResult;
  if (!result) return null;
  const nameOf = (id: string) =>
    tableState.seats.find((s) => s?.userId === id)?.username ?? 'Player';

  const payoutById = new Map<string, number>();
  for (const pot of result.pots) {
    if (pot.winnerIds.length === 0) continue;
    const net = Math.max(0, pot.amount - pot.rake);
    const share = Math.floor(net / pot.winnerIds.length);
    const remainder = net - share * pot.winnerIds.length;
    pot.winnerIds.forEach((id, i) => {
      payoutById.set(id, (payoutById.get(id) ?? 0) + share + (i === 0 ? remainder : 0));
    });
  }

  const ranked = Object.entries(result.handRanks).map(([id, rank]) => ({
    id,
    name: nameOf(id),
    label: HAND_CATEGORY[rank.category] ?? 'Hand',
    won: payoutById.get(id) ?? 0,
  }));
  ranked.sort((a, b) => b.won - a.won);

  const winners = Array.from(payoutById.entries()).map(([id, amount]) => ({
    id,
    name: nameOf(id),
    amount,
  }));
  winners.sort((a, b) => b.amount - a.amount);

  const totalRake = result.pots.reduce((sum, pot) => sum + pot.rake, 0);
  return { ranked, winners, totalRake };
}

export default function PokerTablePage({ params }: { params: Promise<{ tableId: string }> }) {
  const { tableId } = use(params);
  const searchParams = useSearchParams();
  const router = useRouter();

  const rawBuyIn = Number(searchParams.get('buyIn') ?? '500');
  const buyIn = Number.isFinite(rawBuyIn) && rawBuyIn > 0 ? Math.floor(rawBuyIn) : 500;
  const joinCode = searchParams.get('joinCode')?.trim() || undefined;

  const {
    status,
    tableState,
    chat,
    canDelete,
    socketError,
    pending,
    act,
    sendChat,
    nextHand,
    leave,
    deleteTable,
    retry,
  } = useTableSocket(tableId, { buyIn, joinCode });

  const [chatInput, setChatInput] = useState('');
  const [showChat, setShowChat] = useState(false);
  const [chatSeen, setChatSeen] = useState(0);
  const [betAmount, setBetAmount] = useState(0);
  const chatListRef = useRef<HTMLDivElement>(null);

  const activePhase = Boolean(tableState && ACTIVE_PHASES.has(tableState.phase));

  const viewerSeat: PokerSeat | null = useMemo(() => {
    if (!tableState) return null;
    if (typeof tableState.viewerSeatIndex === 'number') {
      const seat = tableState.seats[tableState.viewerSeatIndex];
      if (seat) return seat;
    }
    if (tableState.viewerUserId) {
      return (
        tableState.seats.find(
          (s): s is PokerSeat => s !== null && s.userId === tableState.viewerUserId,
        ) ?? null
      );
    }
    return null;
  }, [tableState]);

  const potContributionsTotal = useMemo(
    () =>
      tableState
        ? Object.values(tableState.potContributions ?? {}).reduce((sum, n) => sum + n, 0)
        : 0,
    [tableState],
  );
  const potTotal = tableState?.potTotal ?? potContributionsTotal;

  const isMyTurn = Boolean(
    tableState &&
      viewerSeat &&
      activePhase &&
      !viewerSeat.folded &&
      !viewerSeat.allIn &&
      tableState.currentPlayerIndex === viewerSeat.seatIndex,
  );

  const streetContribution =
    tableState && viewerSeat
      ? (tableState.streetContributions?.[viewerSeat.userId] ?? 0)
      : 0;
  const toCall = tableState
    ? (tableState.toCall ?? Math.max(0, tableState.currentBet - streetContribution))
    : 0;
  const callAmount = isMyTurn && viewerSeat ? Math.min(toCall, viewerSeat.stack) : 0;
  const canCheck = Boolean(isMyTurn && toCall === 0);

  const currentBet = tableState?.currentBet ?? 0;
  const bigBlind = tableState?.bigBlind ?? Math.max(1, tableState?.minRaise ?? 1);
  const minRaise = tableState?.minRaise ?? bigBlind;
  const isRaise = currentBet > 0;

  const maxWager = viewerSeat
    ? isRaise
      ? streetContribution + viewerSeat.stack
      : viewerSeat.stack
    : 0;
  const minWager = isRaise
    ? Math.min(currentBet + minRaise, maxWager)
    : Math.min(bigBlind, maxWager);
  const hasRespondingOpponent = Boolean(
    tableState?.seats.some(
      (s) => s && s.userId !== viewerSeat?.userId && !s.folded && !s.allIn,
    ),
  );
  const canWager = Boolean(
    isMyTurn &&
      hasRespondingOpponent &&
      maxWager > (isRaise ? currentBet : 0) &&
      minWager > 0 &&
      maxWager >= minWager,
  );

  const turnKey =
    isMyTurn && tableState && viewerSeat
      ? `${tableState.handNo}:${tableState.phase}:${currentBet}:${viewerSeat.seatIndex}:${minWager}:${maxWager}`
      : null;

  useEffect(() => {
    if (!turnKey) return;
    setBetAmount(canWager ? minWager : 0);
    // Reset the wager input whenever a new turn / street / sizing context starts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turnKey]);

  const wagerValid =
    canWager &&
    Number.isFinite(betAmount) &&
    betAmount >= minWager &&
    betAmount <= maxWager;

  const clampWager = (value: number): number =>
    Math.max(minWager, Math.min(maxWager, Math.round(value)));

  const quickSizes = canWager
    ? isRaise
      ? [
          { label: '½ Pot', value: clampWager(currentBet + (potTotal + toCall) * 0.5) },
          { label: 'Pot', value: clampWager(currentBet + potTotal + toCall) },
          { label: 'All-in', value: maxWager },
        ]
      : [
          { label: '½ Pot', value: clampWager(potTotal * 0.5) },
          { label: 'Pot', value: clampWager(potTotal) },
          { label: 'All-in', value: maxWager },
        ]
    : [];

  const fundedCount = tableState
      ? tableState.seats.filter((s): s is PokerSeat => s !== null && s.stack > 0).length
    : 0;

  const showdown = useMemo(
    () => (tableState?.phase === 'showdown' ? buildShowdownSummary(tableState) : null),
    [tableState],
  );

  const unreadChat = showChat ? 0 : Math.max(0, chat.length - chatSeen);

  useEffect(() => {
    if (showChat) setChatSeen(chat.length);
  }, [showChat, chat.length]);

  useEffect(() => {
    if (!showChat) return;
    const el = chatListRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [showChat, chat.length]);

  const handleLeave = useCallback(async () => {
    if (pending) return;
    if (
      !window.confirm(
        'Leave this table? Your remaining stack will be cashed out to your balance.',
      )
    ) {
      return;
    }
    if (await leave()) router.push('/casino/poker');
  }, [leave, pending, router]);

  const handleDelete = useCallback(async () => {
    if (pending) return;
    if (
      !window.confirm(
        'Delete this table and refund the remaining player stacks? This cannot be undone.',
      )
    ) {
      return;
    }
    if (await deleteTable()) router.push('/casino/poker');
  }, [deleteTable, pending, router]);

  const handleChat = useCallback(async () => {
    const trimmed = chatInput.trim();
    if (!trimmed || pending) return;
    const ok = await sendChat(trimmed);
    if (ok) setChatInput('');
  }, [chatInput, pending, sendChat]);

  const submitAction = useCallback(
    (action: 'fold' | 'check' | 'call') => {
      if (pending || !isMyTurn) return;
      void act(action);
    },
    [act, isMyTurn, pending],
  );

  const submitWager = useCallback(() => {
    if (pending || !wagerValid || !canWager) return;
    void act(isRaise ? 'raise' : 'bet', Math.floor(betAmount));
  }, [act, betAmount, canWager, isRaise, pending, wagerValid]);

  const handleNextHand = useCallback(() => {
    if (pending) return;
    void nextHand();
  }, [nextHand, pending]);

  if (!tableState && (status === 'connecting' || status === 'disconnected')) {
    return (
      <div className="flex h-64 items-center justify-center">
        <p className="text-white/60">Connecting to table…</p>
      </div>
    );
  }

  if (!tableState && status === 'error') {
    return (
      <div className="flex h-64 flex-col items-center justify-center gap-4">
        <p className="text-red-400">Table error: {socketError ?? 'Could not join table.'}</p>
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={retry}
            className="rounded-lg border border-gold/40 bg-gold/10 px-4 py-2 text-sm font-semibold text-gold transition-colors hover:bg-gold/20"
          >
            Try again
          </button>
          <button
            type="button"
            onClick={() => router.push('/casino/poker')}
            className="text-sm text-gold underline"
          >
            Back to Lobby
          </button>
        </div>
      </div>
    );
  }

  if (!tableState) return null;

  const phaseLabel = tableState.phase === 'showdown' ? 'Showdown' : tableState.phase;
  const busy = pending !== null;

  let showdownHeadline = 'Hand complete';
  if (showdown && showdown.winners.length === 1) {
    showdownHeadline = `${showdown.winners[0].name} wins ${formatCredits(showdown.winners[0].amount)} cr`;
  } else if (showdown && showdown.winners.length > 1) {
    showdownHeadline = `${showdown.winners.map((w) => w.name).join(' & ')} win the pot`;
  }

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold text-gold">{tableState.name}</h1>
          <p className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-white/50">
            <span className="capitalize">{phaseLabel}</span>
            <span aria-hidden>·</span>
            <span>Hand #{tableState.handNo}</span>
            {typeof tableState.smallBlind === 'number' && typeof tableState.bigBlind === 'number' && (
              <>
                <span aria-hidden>·</span>
                <span>
                  Blinds {formatCredits(tableState.smallBlind)}/{formatCredits(tableState.bigBlind)}
                </span>
              </>
            )}
            <span aria-hidden>·</span>
            <span>{fundedCount}/{tableState.maxSeats} players</span>
          </p>
          {typeof tableState.rakePercent === 'number' && tableState.rakePercent > 0 && (
            <p className="text-xs text-white/40">
              Table rake: {(tableState.rakePercent * 100).toFixed(1)}% of pot · max{' '}
              {formatCredits(tableState.rakeCap ?? 0)} cr
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setShowChat((v) => !v)}
            className="rounded-lg border border-white/20 px-4 py-2 text-sm text-white/70 transition-colors hover:bg-white/10"
            aria-expanded={showChat}
          >
            Chat{unreadChat > 0 ? ` (${unreadChat})` : ''}
          </button>
          {canDelete && (
            <button
              type="button"
              onClick={() => void handleDelete()}
              disabled={busy}
              className="rounded-lg border border-red-500/40 px-4 py-2 text-sm text-red-400 transition-colors hover:bg-red-500/10 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {pending === 'delete' ? 'Deleting…' : 'Delete Table'}
            </button>
          )}
          <button
            type="button"
            onClick={() => void handleLeave()}
            disabled={busy}
            className="rounded-lg border border-white/20 px-4 py-2 text-sm text-white/70 transition-colors hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {pending === 'leave' ? 'Leaving…' : 'Leave'}
          </button>
        </div>
      </div>

      {socketError && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-300">
          <span>{socketError}</span>
          <button
            type="button"
            onClick={retry}
            className="rounded-md border border-red-400/40 px-3 py-1 text-xs font-semibold text-red-200 transition-colors hover:bg-red-500/20"
          >
            Reconnect
          </button>
        </div>
      )}

      {/* 3D Table */}
      <div className="relative">
        <Poker3DScene tableState={tableState} />

        <div className="pointer-events-none absolute left-3 top-3 z-20 flex flex-wrap items-center gap-2">
          <div className="rounded-full border border-white/10 bg-black/65 px-3 py-1.5 text-xs font-semibold text-white/85 shadow-lg backdrop-blur">
            Pot {formatCredits(potTotal)}
          </div>
          {activePhase && currentBet > 0 && (
            <div className="rounded-full border border-white/10 bg-black/60 px-3 py-1.5 text-xs font-semibold text-white/75 shadow-lg backdrop-blur">
              Bet {formatCredits(currentBet)}
            </div>
          )}
          {isMyTurn && (
            <div className="rounded-full border border-gold/30 bg-black/65 px-3 py-1.5 text-xs font-semibold text-gold shadow-lg backdrop-blur">
              Your turn
            </div>
          )}
          {(tableState.handRake ?? 0) > 0 && activePhase && (
            <div className="rounded-full border border-white/10 bg-black/55 px-3 py-1.5 text-[11px] font-medium text-white/60 shadow-lg backdrop-blur">
              Rake {formatCredits(tableState.handRake ?? 0)}
            </div>
          )}
        </div>

        <div className="pointer-events-none absolute bottom-2 right-3 z-20 hidden text-[11px] text-white/35 sm:block">
          Drag to rotate · Scroll to zoom
        </div>
      </div>

      {/* Viewer summary */}
      {viewerSeat && (
        <div className="glass-panel flex flex-wrap items-center justify-between gap-4 border-white/10 p-4">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-wider text-white/40">
              Your seat{viewerSeat.seatIndex === tableState.dealerButton ? ' · Dealer' : ''}
            </p>
            <p className="mt-0.5 text-lg font-bold text-white">{viewerSeat.username}</p>
            <p className="text-sm text-gold">
              {formatCredits(viewerSeat.stack)} credits
              {viewerSeat.allIn
                ? ' · All-in'
                : viewerSeat.folded
                  ? ' · Folded'
                  : ''}
            </p>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-white/40">
              Your hand
            </span>
            <div className="flex gap-1.5">
              {viewerSeat.folded ? (
                <span className="text-xs text-white/40">Folded</span>
              ) : viewerSeat.holeCards && viewerSeat.holeCards.length > 0 ? (
                viewerSeat.holeCards.map((card, i) => <MiniCard key={i} card={card} />)
              ) : activePhase ? (
                <>
                  <MiniCard hidden />
                  <MiniCard hidden />
                </>
              ) : (
                <span className="text-xs text-white/40">Waiting for next hand</span>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Showdown summary */}
      <AnimatePresence>
        {tableState.phase === 'showdown' && (
          <motion.div
            initial={{ opacity: 0, y: -16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -16 }}
            className="rounded-2xl border border-gold/40 bg-gradient-to-br from-gold/15 via-gold/5 to-transparent p-4"
          >
            <p className="text-center text-xl font-bold text-gold">
              🏆 {showdownHeadline}
            </p>
            {showdown && showdown.ranked.length === 0 && showdown.winners.length > 0 && (
              <p className="mt-1 text-center text-sm text-white/60">
                Uncontested pot — everyone else folded.
              </p>
            )}
            {showdown && showdown.ranked.length > 0 && (
              <div className="mt-3 flex flex-wrap justify-center gap-2">
                {showdown.ranked.map((entry) => (
                  <div
                    key={entry.id}
                    className={clsx(
                      'rounded-lg border px-3 py-1.5 text-xs',
                      entry.won > 0
                        ? 'border-gold/40 bg-gold/10 text-gold'
                        : 'border-white/10 bg-white/5 text-white/60',
                    )}
                  >
                    <span className="font-semibold text-white/90">{entry.name}</span>
                    {' · '}
                    {entry.label}
                    {entry.won > 0 ? ` · +${formatCredits(entry.won)} cr` : ''}
                  </div>
                ))}
              </div>
            )}
            {showdown && showdown.totalRake > 0 && (
              <p className="mt-2 text-center text-[11px] text-white/40">
                Rake taken: {formatCredits(showdown.totalRake)} cr
              </p>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Start next hand / waiting states */}
      {tableState.phase === 'showdown' && fundedCount >= 2 && (
        <div className="text-center">
          <button
            type="button"
            onClick={handleNextHand}
            disabled={busy}
            className="rounded-xl bg-gold px-8 py-3 font-bold text-background transition-colors hover:bg-gold-light disabled:cursor-not-allowed disabled:opacity-50"
          >
            {pending === 'next-hand' ? 'Dealing…' : 'Deal Next Hand'}
          </button>
        </div>
      )}
      {tableState.phase === 'showdown' && fundedCount < 2 && (
        <p className="text-center text-sm text-white/50">
          Waiting for at least 2 players with chips to start the next hand.
        </p>
      )}
      {tableState.phase === 'waiting' && (
        <p className="text-center text-sm text-white/50">
          {fundedCount < 2
            ? 'Waiting for another player to join the table…'
            : 'Waiting for the hand to start…'}
        </p>
      )}

      {/* Action bar */}
      <AnimatePresence>
        {isMyTurn && viewerSeat && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 10 }}
            className="glass-panel border-gold/20 p-4"
          >
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-semibold text-gold">Your Turn</p>
              <p className="text-xs text-white/50">
                {toCall > 0
                  ? `${formatCredits(toCall)} to call · Your stack ${formatCredits(viewerSeat.stack)}`
                  : `No bet to call · Your stack ${formatCredits(viewerSeat.stack)}`}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => submitAction('fold')}
                disabled={busy}
                className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-2 text-sm font-bold text-red-400 transition-colors hover:bg-red-500/20 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Fold
              </button>

              {canCheck && (
                <button
                  type="button"
                  onClick={() => submitAction('check')}
                  disabled={busy}
                  className="rounded-lg border border-white/20 bg-white/5 px-4 py-2 text-sm font-bold text-white transition-colors hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Check
                </button>
              )}

              {callAmount > 0 && (
                <button
                  type="button"
                  onClick={() => submitAction('call')}
                  disabled={busy}
                  className="rounded-lg border border-blue-400/40 bg-blue-400/10 px-4 py-2 text-sm font-bold text-blue-300 transition-colors hover:bg-blue-400/20 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  Call {formatCredits(callAmount)}
                  {callAmount >= viewerSeat.stack ? ' (All-in)' : ''}
                </button>
              )}

              {canWager && (
                <div className="flex flex-1 flex-wrap items-center gap-2 sm:justify-end">
                  <div className="flex items-center gap-1.5">
                    <label
                      htmlFor="poker-wager"
                      className="text-[11px] font-semibold uppercase tracking-wide text-white/40"
                    >
                      {isRaise ? 'Raise to' : 'Bet'}
                    </label>
                    <input
                      id="poker-wager"
                      type="number"
                      inputMode="numeric"
                      min={minWager}
                      max={maxWager}
                      step={1}
                      value={betAmount > 0 ? betAmount : ''}
                      onChange={(e) => {
                        const raw = e.target.value;
                        if (raw === '') {
                          setBetAmount(0);
                          return;
                        }
                        const next = Math.floor(Number(raw));
                        setBetAmount(Number.isFinite(next) && next > 0 ? next : 0);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          submitWager();
                        }
                      }}
                      disabled={busy}
                      className="w-28 rounded-lg border border-white/20 bg-white/5 px-3 py-2 text-sm text-white focus:border-gold focus:outline-none disabled:opacity-50"
                    />
                  </div>

                  {quickSizes.map((size, index) => (
                    <button
                      key={`${size.label}-${index}`}
                      type="button"
                      onClick={() => setBetAmount(size.value)}
                      disabled={busy}
                      className="rounded-lg border border-white/15 bg-white/5 px-2.5 py-2 text-xs font-semibold text-white/70 transition-colors hover:border-gold/40 hover:text-gold disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      {size.label}
                    </button>
                  ))}

                  <button
                    type="button"
                    onClick={submitWager}
                    disabled={busy || !wagerValid}
                    className="rounded-lg border border-gold/40 bg-gold/15 px-4 py-2 text-sm font-bold text-gold transition-colors hover:bg-gold/25 disabled:cursor-not-allowed disabled:opacity-40"
                  >
                    {isRaise
                      ? `Raise to ${formatCredits(Math.max(0, betAmount))}`
                      : `Bet ${formatCredits(Math.max(0, betAmount))}`}
                  </button>
                </div>
              )}
            </div>

            <p className="mt-2 text-[11px] text-white/40">
              {canWager
                ? isRaise
                  ? `Minimum raise to ${formatCredits(minWager)} · Maximum ${formatCredits(maxWager)} (all-in)`
                  : `Minimum bet ${formatCredits(minWager)} · Maximum ${formatCredits(maxWager)} (all-in)`
                : isMyTurn && !hasRespondingOpponent
                  ? 'No opponent can respond — call or fold.'
                  : isMyTurn && maxWager <= currentBet
                    ? 'Not enough chips to raise — call or fold.'
                    : 'Enter a valid wager amount.'}
            </p>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Chat */}
      {showChat && (
        <div className="glass-panel border-gold/20 p-4">
          <h3 className="mb-3 text-sm font-bold text-gold">Table Chat</h3>
          <div
            ref={chatListRef}
            className="mb-3 h-40 space-y-1.5 overflow-y-auto rounded-lg border border-white/5 bg-black/25 p-2.5"
          >
            {chat.length === 0 ? (
              <p className="text-xs text-white/35">No messages yet.</p>
            ) : (
              chat.map((m, i) => (
                <p key={`${m.at}-${m.userId}-${i}`} className="text-xs text-white/70">
                  <span className="font-semibold text-white/90">{m.username}:</span> {m.message}
                </p>
              ))
            )}
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleChat();
                }
              }}
              placeholder="Say something…"
              maxLength={200}
              className="flex-1 rounded-lg border border-white/20 bg-white/5 px-3 py-2 text-sm text-white focus:border-gold focus:outline-none"
            />
            <button
              type="button"
              onClick={() => void handleChat()}
              disabled={busy || !chatInput.trim()}
              className="rounded-lg border border-gold/30 px-3 py-2 text-sm text-gold transition-colors hover:bg-gold/10 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {pending === 'chat' ? 'Sending…' : 'Send'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
