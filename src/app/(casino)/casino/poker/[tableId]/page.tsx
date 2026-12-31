'use client';

import { use, useState } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import { motion, AnimatePresence } from 'framer-motion';
import clsx from 'clsx';

import { useTableSocket, type PokerSeat } from '@/hooks/use-table-socket';
import { Poker3D } from '@/components/games/cards/Poker3D';

const SUIT_SYMBOL: Record<string, string> = { S: '♠', H: '♥', D: '♦', C: '♣' };
const RANK_DISPLAY: Record<number, string> = { 11: 'J', 12: 'Q', 13: 'K', 14: 'A', 1: 'A' };

function rankStr(rank: number): string {
  return RANK_DISPLAY[rank] ?? String(rank);
}

export default function PokerTablePage({ params }: { params: Promise<{ tableId: string }> }) {
  const { tableId } = use(params);
  const searchParams = useSearchParams();
  const router = useRouter();

  const buyIn = parseInt(searchParams.get('buyIn') ?? '500', 10);
  const joinCode = searchParams.get('joinCode') ?? undefined;

  const {
    status,
    tableState,
    chat,
    canDelete,
    socketError,
    act,
    sendChat,
    nextHand,
    leave,
    deleteTable,
  } = useTableSocket(tableId, {
    buyIn,
    joinCode,
  });

  const [chatInput, setChatInput] = useState('');
  const [showChat, setShowChat] = useState(false);

  // Identify the viewer's seat by visible hole cards
  const viewerSeat = tableState?.seats.find(
    (s) => s !== null && s.holeCards !== null && s.holeCards.length > 0 && tableState.phase !== 'showdown',
  ) as PokerSeat | undefined;

  const pot = tableState
    ? Object.values(tableState.potContributions).reduce((a, b) => a + b, 0)
    : 0;

  const activeSeat = tableState?.seats[tableState.currentPlayerIndex];
  const isMyTurn =
    activeSeat?.userId === viewerSeat?.userId &&
    tableState?.phase !== 'waiting' &&
    tableState?.phase !== 'showdown';

  const canCheck =
    isMyTurn &&
    (tableState?.currentBet ?? 0) <=
      (tableState?.potContributions[viewerSeat?.userId ?? ''] ?? 0);
  const callAmount = isMyTurn
    ? Math.max(0, (tableState?.currentBet ?? 0) - (tableState?.potContributions[viewerSeat?.userId ?? ''] ?? 0))
    : 0;

  const [betAmount, setBetAmount] = useState(0);

  const handleLeave = async () => {
    if (await leave()) router.push('/casino/poker');
  };

  const handleDelete = async () => {
    if (
      !window.confirm('Delete this table and refund the remaining player stacks? This cannot be undone.')
    )
      return;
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

      {/* 3D Table */}
      <div className="relative h-[560px] w-full rounded-2xl border border-gold/25 bg-[#0a070b] overflow-hidden shadow-2xl">
        <Poker3D
          tableState={tableState ?? null}
          viewerSeat={viewerSeat ?? null}
          isMyTurn={isMyTurn}
          canCheck={canCheck}
          callAmount={callAmount}
          onFold={() => act('fold')}
          onCheck={() => act('check')}
          onCall={() => act('call')}
          onBetRaise={(amount) => act(tableState?.currentBet ? 'raise' : 'bet', amount)}
          betAmount={betAmount}
          setBetAmount={setBetAmount}
        />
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
