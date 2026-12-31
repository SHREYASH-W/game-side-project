'use client';

import { useState, use } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import clsx from 'clsx';
import { useTableSocket, type PokerSeat } from '@/hooks/use-table-socket';

// ---------------------------------------------------------------------------
// Card rendering
// ---------------------------------------------------------------------------

const SUIT_SYMBOL: Record<string, string> = { S: '♠', H: '♥', D: '♦', C: '♣' };
const RANK_DISPLAY: Record<number, string> = {
  11: 'J', 12: 'Q', 13: 'K', 14: 'A',
};

function rankStr(rank: number): string {
  return RANK_DISPLAY[rank] ?? String(rank);
}

function CardFace({ rank, suit, hidden = false, delay = 0 }: {
  rank?: number; suit?: string; hidden?: boolean; delay?: number;
}) {
  const isRed = suit === 'H' || suit === 'D';
  return (
    <motion.div
      initial={{ rotateY: 90, opacity: 0 }}
      animate={{ rotateY: 0, opacity: 1 }}
      transition={{ duration: 0.3, delay }}
      className={clsx(
        'flex h-16 w-11 flex-col items-center justify-center rounded-md border-2 font-bold text-xs shadow-md select-none',
        hidden
          ? 'border-blue-500/40 bg-blue-900/40 text-blue-300'
          : isRed
          ? 'border-red-500/40 bg-white/95 text-red-600'
          : 'border-gray-500/40 bg-white/95 text-gray-900',
      )}
    >
      {hidden ? (
        <span className="text-lg">🂠</span>
      ) : (
        <>
          <span className="text-sm leading-none">{rankStr(rank!)}</span>
          <span className="text-sm leading-none">{SUIT_SYMBOL[suit!] ?? suit}</span>
        </>
      )}
    </motion.div>
  );
}

// ---------------------------------------------------------------------------
// Seat positions for 6-seat oval layout (percentage of container)
// ---------------------------------------------------------------------------

const SEAT_POSITIONS: { top: string; left: string }[] = [
  { top: '78%', left: '36%' },  // seat 0 — bottom left
  { top: '78%', left: '56%' },  // seat 1 — bottom right
  { top: '50%', left: '5%' },   // seat 2 — left
  { top: '15%', left: '20%' },  // seat 3 — top left
  { top: '15%', left: '65%' },  // seat 4 — top right
  { top: '50%', left: '85%' },  // seat 5 — right
];

function SeatDisplay({
  seat,
  position,
  isCurrentPlayer,
  isViewer,
  potContrib,
}: {
  seat: PokerSeat | null;
  position: { top: string; left: string };
  isCurrentPlayer: boolean;
  isViewer: boolean;
  potContrib: number;
}) {
  return (
    <div
      className="absolute -translate-x-1/2 -translate-y-1/2"
      style={{ top: position.top, left: position.left }}
    >
      {seat ? (
        <motion.div
          className={clsx(
            'flex flex-col items-center gap-1 rounded-xl border p-2 backdrop-blur-sm',
            isViewer ? 'border-gold/60 bg-gold/10' : 'border-white/20 bg-white/5',
            isCurrentPlayer && !seat.folded && 'ring-2 ring-gold animate-pulse',
            seat.folded && 'opacity-40',
          )}
          animate={{ scale: isCurrentPlayer && !seat.folded ? 1.05 : 1 }}
        >
          <span className="text-xs font-semibold text-white/80 max-w-[80px] truncate">
            {seat.username}{seat.allIn ? ' 🔥' : ''}
          </span>
          <span className="text-sm font-bold text-gold">{seat.stack.toLocaleString('en-US')}</span>

          {/* Hole cards */}
          <div className="flex gap-1">
            {seat.holeCards ? (
              seat.holeCards.map((c, i) => (
                <CardFace key={i} rank={c.rank} suit={c.suit} delay={i * 0.1} />
              ))
            ) : (
              <>
                <CardFace hidden />
                <CardFace hidden />
              </>
            )}
          </div>

          {potContrib > 0 && (
            <span className="text-xs text-white/50">bet: {potContrib}</span>
          )}
        </motion.div>
      ) : (
        <div className="flex h-16 w-20 items-center justify-center rounded-xl border border-white/10 bg-white/5">
          <span className="text-xs text-white/30">Empty</span>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Rake transparency helpers
// ---------------------------------------------------------------------------

function phaseRakeLabel(tableState: { phase?: string; handRake?: number }): string {
  if (tableState.phase !== 'showdown' || !tableState.handRake) return '';
  return ` · last hand rake: ${tableState.handRake} cr`;
}

// ---------------------------------------------------------------------------
// Main page
// ---------------------------------------------------------------------------

export default function PokerTablePage({ params }: { params: Promise<{ tableId: string }> }) {
  const { tableId } = use(params);
  const searchParams = useSearchParams();
  const router = useRouter();

  const buyIn = parseInt(searchParams.get('buyIn') ?? '500', 10);
  const joinCode = searchParams.get('joinCode') ?? undefined;

  const { status, tableState, chat, canDelete, socketError, act, sendChat, nextHand, leave, deleteTable } = useTableSocket(tableId, {
    buyIn,
    joinCode,
  });

  const [betAmount, setBetAmount] = useState(0);
  const [chatInput, setChatInput] = useState('');
  const [showChat, setShowChat] = useState(false);

  // Find viewer's userId from JWT — we can't access it client-side easily,
  // so we identify by which seat has visible hole cards
  const viewerSeat = tableState?.seats.find(
    (s) => s !== null && s.holeCards !== null && s.holeCards.length > 0 && tableState.phase !== 'showdown',
  );

  const pot = tableState
    ? Object.values(tableState.potContributions).reduce((a, b) => a + b, 0)
    : 0;

  const activeSeat = tableState?.seats[tableState.currentPlayerIndex];
  const isMyTurn = activeSeat?.userId === viewerSeat?.userId && tableState?.phase !== 'waiting' && tableState?.phase !== 'showdown';

  const canCheck = isMyTurn && (tableState?.currentBet ?? 0) <= (tableState?.potContributions[viewerSeat?.userId ?? ''] ?? 0);
  const callAmount = isMyTurn
    ? Math.max(0, (tableState?.currentBet ?? 0) - (tableState?.potContributions[viewerSeat?.userId ?? ''] ?? 0))
    : 0;

  const handleLeave = async () => {
    if (await leave()) router.push('/casino/poker');
  };

  const handleDelete = async () => {
    if (!window.confirm('Delete this table and refund the remaining player stacks? This cannot be undone.')) return;
    if (await deleteTable()) router.push('/casino/poker');
  };

  const handleChat = () => {
    if (chatInput.trim()) {
      sendChat(chatInput.trim());
      setChatInput('');
    }
  };

  if (status === 'connecting') {
    return (
      <div className="flex h-64 items-center justify-center">
        <p className="text-white/60">Connecting to table…</p>
      </div>
    );
  }

  if (status === 'error' && socketError) {
    return (
      <div className="flex flex-col h-64 items-center justify-center gap-4">
        <p className="text-red-400">Table error: {socketError}</p>
        <button onClick={() => router.push('/casino/poker')} className="text-gold underline">
          Back to Lobby
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold text-gold">{tableState?.name ?? 'Poker Table'}</h1>
          <p className="text-sm text-white/50 capitalize">
            {tableState?.phase ?? 'waiting'} · Hand #{tableState?.handNo ?? 0}
          </p>
          {typeof tableState?.rakePercent === 'number' && (
            <p className="text-xs text-white/40">
              Table rake: {(tableState.rakePercent * 100).toFixed(1)}% of pot · max{' '}
              {tableState.rakeCap ?? 0} cr
              {phaseRakeLabel(tableState)}
            </p>
          )}
        </div>
        <div className="flex gap-3">
          <button
            onClick={() => setShowChat((v) => !v)}
            className="rounded-lg border border-white/20 px-4 py-2 text-sm text-white/70 hover:bg-white/10"
          >
            Chat
          </button>
          {canDelete && (
            <button
              onClick={handleDelete}
              className="rounded-lg border border-red-500/40 px-4 py-2 text-sm text-red-400 hover:bg-red-500/10"
            >
              Delete Table
            </button>
          )}
          <button
            onClick={handleLeave}
            className="rounded-lg border border-white/20 px-4 py-2 text-sm text-white/70 hover:bg-white/10"
          >
            Leave
          </button>
        </div>
      </div>

      {socketError && (
        <div className="rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-sm text-red-400">
          {socketError}
        </div>
      )}

      {/* Table */}
      <div className="relative mx-auto w-full max-w-3xl" style={{ paddingBottom: '65%' }}>
        {/* Felt */}
        <div className="absolute inset-0 rounded-[50%] border-4 border-green-800 bg-gradient-to-br from-green-900 to-green-800 shadow-2xl" />

        {/* Community cards */}
        <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 flex flex-col items-center gap-2">
          <div className="flex gap-2">
            {tableState?.community.map((c, i) => (
              <CardFace key={i} rank={c.rank} suit={c.suit} delay={i * 0.15} />
            )) ?? <div className="h-16 w-20 rounded-md border border-white/10" />}
          </div>
          {pot > 0 && (
            <div className="rounded-full bg-black/40 px-4 py-1 text-sm font-bold text-gold">
              Pot: {pot.toLocaleString('en-US')}
            </div>
          )}
        </div>

        {/* Seats */}
        {(tableState?.seats ?? new Array(6).fill(null)).slice(0, 6).map((seat, i) => (
          <SeatDisplay
            key={i}
            seat={seat}
            position={SEAT_POSITIONS[i]}
            isCurrentPlayer={tableState?.currentPlayerIndex === i && tableState?.phase !== 'waiting'}
            isViewer={seat?.userId === viewerSeat?.userId}
            potContrib={tableState?.potContributions[seat?.userId ?? ''] ?? 0}
          />
        ))}
      </div>

      {/* Winner banner */}
      <AnimatePresence>
        {tableState?.phase === 'showdown' && (
          <motion.div
            initial={{ opacity: 0, y: -20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -20 }}
            className="rounded-xl border border-gold/40 bg-gold/10 p-4 text-center"
          >
            <p className="text-xl font-bold text-gold">🏆 Showdown!</p>
            <p className="text-sm text-white/60 mt-1">Hand complete — stacks updated</p>
          </motion.div>
        )}
      </AnimatePresence>

      {tableState?.phase === 'showdown' && tableState.seats.filter(Boolean).length >= 2 && (
        <div className="text-center">
          <button
            onClick={() => void nextHand()}
            className="rounded-xl bg-gold px-8 py-3 font-bold text-background transition-colors hover:bg-gold-light"
          >
            Deal Next Hand
          </button>
        </div>
      )}

      {/* Action bar */}
      {isMyTurn && (
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="glass-panel border-gold/20 p-4"
        >
          <p className="mb-3 text-sm font-semibold text-gold">Your Turn</p>
          <div className="flex flex-wrap gap-2 items-end">
            <button
              onClick={() => act('fold')}
              className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-2 text-sm font-bold text-red-400 hover:bg-red-500/20"
            >
              Fold
            </button>

            {canCheck && (
              <button
                onClick={() => act('check')}
                className="rounded-lg border border-white/20 bg-white/5 px-4 py-2 text-sm font-bold text-white hover:bg-white/10"
              >
                Check
              </button>
            )}

            {callAmount > 0 && (
              <button
                onClick={() => act('call')}
                className="rounded-lg border border-blue-400/40 bg-blue-400/10 px-4 py-2 text-sm font-bold text-blue-300 hover:bg-blue-400/20"
              >
                Call {callAmount.toLocaleString('en-US')}
              </button>
            )}

            <div className="flex items-center gap-2">
              <input
                type="number"
                value={betAmount || ''}
                onChange={(e) => setBetAmount(Math.max(0, parseInt(e.target.value) || 0))}
                placeholder={`Min ${tableState?.minRaise ?? 0}`}
                min={tableState?.minRaise ?? 0}
                className="w-24 rounded-lg border border-white/20 bg-white/5 px-3 py-2 text-sm text-white focus:border-gold focus:outline-none"
              />
              <button
                onClick={() => act(tableState?.currentBet ? 'raise' : 'bet', betAmount)}
                disabled={betAmount <= 0}
                className="rounded-lg border border-gold/40 bg-gold/10 px-4 py-2 text-sm font-bold text-gold hover:bg-gold/20 disabled:opacity-40"
              >
                {tableState?.currentBet ? 'Raise' : 'Bet'}
              </button>
            </div>
          </div>
        </motion.div>
      )}

      {/* Chat */}
      {showChat && (
        <div className="glass-panel border-gold/20 p-4">
          <h3 className="mb-3 text-sm font-bold text-gold">Chat</h3>
          <div className="mb-3 h-32 overflow-y-auto space-y-1">
            {chat.map((m, i) => (
              <p key={i} className="text-xs text-white/70">
                <span className="font-semibold text-white/90">{m.username}:</span> {m.message}
              </p>
            ))}
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleChat()}
              placeholder="Say something…"
              maxLength={200}
              className="flex-1 rounded-lg border border-white/20 bg-white/5 px-3 py-2 text-sm text-white focus:border-gold focus:outline-none"
            />
            <button
              onClick={handleChat}
              className="rounded-lg border border-gold/30 px-3 py-2 text-sm text-gold hover:bg-gold/10"
            >
              Send
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
