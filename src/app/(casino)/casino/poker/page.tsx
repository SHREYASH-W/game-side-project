'use client';

import { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { motion } from 'framer-motion';

import { PayoutTable, useGameConfig } from '@/components/games/PayoutTable';

interface TableInfo {
  id: string;
  name: string;
  occupiedSeats: number;
  maxSeats: number;
  canDelete: boolean;
}

export default function PokerLobbyPage() {
  const router = useRouter();
  const { config: gameConfig, error: gameConfigError } = useGameConfig('poker');
  const [tables, setTables] = useState<TableInfo[]>([]);
  const [loading, setLoading] = useState(false);
  const [deletingTableId, setDeletingTableId] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);
  const [createName, setCreateName] = useState('');
  const [createBuyIn, setCreateBuyIn] = useState(500);
  const [createPrivate, setCreatePrivate] = useState(false);
  const [joinCode, setJoinCode] = useState('');
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [joinTableId, setJoinTableId] = useState('');
  const [error, setError] = useState('');

  const fetchTables = useCallback(async () => {
    try {
      const res = await fetch('/api/games/poker/tables');
      if (res.ok) {
        const data = await res.json();
        setTables(data.tables ?? []);
      }
    } catch {
      // silently ignore
    }
  }, []);

  useEffect(() => {
    fetchTables();
    const id = setInterval(fetchTables, 5000);
    return () => clearInterval(id);
  }, [fetchTables]);

  const handleDeleteTable = async (tableId: string) => {
    if (!window.confirm('Delete this table and refund any remaining player stacks? This cannot be undone.')) return;
    setDeletingTableId(tableId);
    setError('');
    try {
      const response = await fetch(`/api/games/poker/tables/${encodeURIComponent(tableId)}`, {
        method: 'DELETE',
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data.message ?? data.error ?? 'Could not delete the table.');
        return;
      }
      await fetchTables();
    } catch {
      setError('Could not reach the server to delete the table.');
    } finally {
      setDeletingTableId(null);
    }
  };

  const handleCreate = async () => {
    setLoading(true);
    setError('');
    try {
      const res = await fetch('/api/games/poker/tables', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: createName || 'My Table', isPrivate: createPrivate, buyIn: createBuyIn }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.message ?? data.error ?? 'Failed to create table');
        return;
      }
      if (data.joinCode) setJoinCode(data.joinCode);
      setShowCreate(false);
      router.push(`/casino/poker/${data.tableId}?buyIn=${createBuyIn}${data.joinCode ? `&joinCode=${data.joinCode}` : ''}`);
    } catch {
      setError('Network error');
    } finally {
      setLoading(false);
    }
  };

  const handleJoinByCode = async () => {
    if (!joinTableId || !joinCodeInput) {
      setError('Enter table ID and join code');
      return;
    }
    router.push(`/casino/poker/${joinTableId}?joinCode=${joinCodeInput}&buyIn=${createBuyIn}`);
  };

  const handleJoinPublic = (tableId: string) => {
    router.push(`/casino/poker/${tableId}?buyIn=${createBuyIn}`);
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-4xl font-bold tracking-widest text-gold">POKER</h1>
          <p className="mt-1 text-white/50">Texas Hold&#39;em — 2-6 players</p>
        </div>
        <button
          onClick={() => setShowCreate(true)}
          className="rounded-xl bg-gold px-6 py-3 font-bold text-background hover:bg-gold-light transition-colors"
        >
          Create Table
        </button>
      </div>

      {error && (
        <div className="rounded-lg border border-red-500/40 bg-red-500/10 p-4 text-red-400">
          {error}
        </div>
      )}

      {/* Transparent rake and blinds information */}
      <PayoutTable gameSlug="poker" config={gameConfig} configError={gameConfigError} />

      {/* Public tables */}
      <div className="glass-panel border-gold/20 p-6">
        <h2 className="mb-4 text-lg font-bold text-gold">Public Tables</h2>
        {tables.length === 0 ? (
          <p className="text-white/40 text-sm">No public tables. Create one to start playing!</p>
        ) : (
          <div className="space-y-3">
            {tables.map((t) => (
              <div key={t.id} className="flex items-center justify-between rounded-lg border border-white/10 bg-white/5 px-4 py-3">
                <div>
                  <p className="font-semibold text-white">{t.name}</p>
                  <p className="text-sm text-white/50">
                    {t.occupiedSeats}/{t.maxSeats} seats
                  </p>
                </div>
                <div className="flex gap-2">
                  {t.canDelete && (
                    <button
                      onClick={() => void handleDeleteTable(t.id)}
                      disabled={deletingTableId === t.id}
                      className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-2 text-sm font-bold text-red-400 hover:bg-red-500/20 disabled:opacity-40 transition-colors"
                    >
                      {deletingTableId === t.id ? 'Deleting…' : 'Delete'}
                    </button>
                  )}
                  <button
                    onClick={() => handleJoinPublic(t.id)}
                    disabled={t.occupiedSeats >= t.maxSeats}
                    className="rounded-lg border border-gold/40 bg-gold/10 px-4 py-2 text-sm font-bold text-gold hover:bg-gold/20 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                  >
                    {t.occupiedSeats >= t.maxSeats ? 'Full' : 'Join'}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Join by code */}
      <div className="glass-panel border-gold/20 p-6">
        <h2 className="mb-4 text-lg font-bold text-gold">Join Private Table</h2>
        <div className="flex gap-3 flex-wrap">
          <input
            type="text"
            placeholder="Table ID"
            value={joinTableId}
            onChange={(e) => setJoinTableId(e.target.value)}
            className="rounded-lg border border-white/20 bg-white/5 px-3 py-2 text-white placeholder-white/30 focus:border-gold focus:outline-none"
          />
          <input
            type="text"
            placeholder="Join Code"
            value={joinCodeInput}
            onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
            className="rounded-lg border border-white/20 bg-white/5 px-3 py-2 text-white uppercase placeholder-white/30 focus:border-gold focus:outline-none"
          />
          <input
            type="number"
            placeholder="Buy-in"
            value={createBuyIn}
            onChange={(e) => setCreateBuyIn(Math.max(1, parseInt(e.target.value) || 500))}
            className="w-28 rounded-lg border border-white/20 bg-white/5 px-3 py-2 text-white focus:border-gold focus:outline-none"
          />
          <button
            onClick={handleJoinByCode}
            className="rounded-lg border border-gold/40 bg-gold/10 px-4 py-2 text-sm font-bold text-gold hover:bg-gold/20 transition-colors"
          >
            Join
          </button>
        </div>
      </div>

      {/* Create table modal */}
      {showCreate && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70">
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="glass-panel border-gold/30 p-8 w-full max-w-md space-y-5"
          >
            <h2 className="text-2xl font-bold text-gold">Create Table</h2>

            <div className="space-y-4">
              <div>
                <label className="text-sm text-white/60">Table Name</label>
                <input
                  type="text"
                  value={createName}
                  onChange={(e) => setCreateName(e.target.value)}
                  placeholder="My Poker Table"
                  className="mt-1 w-full rounded-lg border border-white/20 bg-white/5 px-3 py-2 text-white placeholder-white/30 focus:border-gold focus:outline-none"
                />
              </div>

              <div>
                <label className="text-sm text-white/60">Buy-in Amount</label>
                <input
                  type="number"
                  value={createBuyIn}
                  onChange={(e) => setCreateBuyIn(Math.max(1, parseInt(e.target.value) || 500))}
                  className="mt-1 w-full rounded-lg border border-white/20 bg-white/5 px-3 py-2 text-white focus:border-gold focus:outline-none"
                />
              </div>

              <label className="flex items-center gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={createPrivate}
                  onChange={(e) => setCreatePrivate(e.target.checked)}
                  className="rounded"
                />
                <span className="text-white/70">Private table (requires join code)</span>
              </label>
            </div>

            {joinCode && (
              <div className="rounded-lg border border-gold/30 bg-gold/10 p-3 text-center">
                <p className="text-sm text-white/60">Your join code:</p>
                <p className="text-2xl font-bold tracking-widest text-gold">{joinCode}</p>
              </div>
            )}

            <div className="flex gap-3">
              <button
                onClick={handleCreate}
                disabled={loading}
                className="flex-1 rounded-xl bg-gold py-3 font-bold text-background hover:bg-gold-light disabled:opacity-40 transition-colors"
              >
                {loading ? 'Creating…' : 'Create'}
              </button>
              <button
                onClick={() => { setShowCreate(false); setJoinCode(''); setError(''); }}
                className="rounded-xl border border-white/20 px-6 py-3 text-white/70 hover:bg-white/10 transition-colors"
              >
                Cancel
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </div>
  );
}
