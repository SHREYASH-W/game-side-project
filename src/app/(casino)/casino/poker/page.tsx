'use client';

import { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';

import { GamePageHeader } from '@/components/games/GamePageHeader';
import { PayoutTable, useGameConfig } from '@/components/games/PayoutTable';
import { Card } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';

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
      <GamePageHeader emoji="♠️" title="Poker" breadcrumb="Poker">
        <span className="hidden text-[11px] uppercase tracking-[0.25em] text-[color:var(--text-muted)] lg:inline">
          Texas Hold&apos;em · 2–6 players
        </span>
        <Button variant="primary" onClick={() => setShowCreate(true)}>
          Create Table
        </Button>
      </GamePageHeader>

      {error && (
        <div className="rounded-lg border border-danger/40 bg-danger/10 p-4 text-[color:var(--danger)]">
          {error}
        </div>
      )}

      {/* Transparent rake and blinds information */}
      <PayoutTable gameSlug="poker" config={gameConfig} configError={gameConfigError} />

      {/* Public tables */}
      <Card className="p-6">
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="text-lg font-bold text-[color:var(--accent)]">Public Tables</h2>
          <Badge variant="info">{tables.length} live</Badge>
        </div>
        {tables.length === 0 ? (
          <p className="text-sm text-[color:var(--text-muted)]">
            No public tables. Create one to start playing!
          </p>
        ) : (
          <div className="space-y-3">
            {tables.map((t) => (
              <Card
                key={t.id}
                className="flex flex-wrap items-center justify-between gap-3 border-[rgb(var(--border-rgb)/0.8)] px-4 py-3"
              >
                <div>
                  <p className="font-semibold text-[color:var(--text)]">{t.name}</p>
                  <p className="text-sm text-[color:var(--text-muted)]">
                    {t.occupiedSeats}/{t.maxSeats} seats
                  </p>
                </div>
                <div className="flex gap-2">
                  {t.canDelete && (
                    <Button
                      variant="danger"
                      size="sm"
                      onClick={() => void handleDeleteTable(t.id)}
                      disabled={deletingTableId === t.id}
                    >
                      {deletingTableId === t.id ? 'Deleting…' : 'Delete'}
                    </Button>
                  )}
                  <Button
                    variant={t.occupiedSeats >= t.maxSeats ? 'secondary' : 'primary'}
                    size="sm"
                    onClick={() => handleJoinPublic(t.id)}
                    disabled={t.occupiedSeats >= t.maxSeats}
                  >
                    {t.occupiedSeats >= t.maxSeats ? 'Full' : 'Join'}
                  </Button>
                </div>
              </Card>
            ))}
          </div>
        )}
      </Card>

      {/* Join by code */}
      <Card className="p-6">
        <h2 className="mb-4 text-lg font-bold text-[color:var(--accent)]">Join Private Table</h2>
        <div className="flex flex-wrap gap-3">
          <div className="min-w-[180px] flex-1">
            <Input
              label="Table ID"
              name="joinTableId"
              type="text"
              placeholder="Table ID"
              value={joinTableId}
              onChange={(e) => setJoinTableId(e.target.value)}
            />
          </div>
          <div className="min-w-[180px] flex-1">
            <Input
              label="Join Code"
              name="joinCode"
              type="text"
              placeholder="Join Code"
              value={joinCodeInput}
              onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
              className="uppercase"
            />
          </div>
          <div className="w-32">
            <Input
              label="Buy-in"
              name="joinBuyIn"
              type="number"
              value={createBuyIn}
              onChange={(e) => setCreateBuyIn(Math.max(1, parseInt(e.target.value) || 500))}
            />
          </div>
          <div className="flex items-end">
            <Button variant="secondary" onClick={handleJoinByCode}>
              Join
            </Button>
          </div>
        </div>
      </Card>

      {/* Create table modal */}
      <Modal open={showCreate} onClose={() => { setShowCreate(false); setJoinCode(''); setError(''); }} title="Create Table">
        <div className="space-y-5">
          <div className="space-y-4">
            <Input
              label="Table Name"
              name="createName"
              type="text"
              value={createName}
              onChange={(e) => setCreateName(e.target.value)}
              placeholder="My Poker Table"
            />

            <Input
              label="Buy-in Amount"
              name="createBuyIn"
              type="number"
              value={createBuyIn}
              onChange={(e) => setCreateBuyIn(Math.max(1, parseInt(e.target.value) || 500))}
            />

            <label className="flex cursor-pointer items-center gap-3">
              <input
                type="checkbox"
                checked={createPrivate}
                onChange={(e) => setCreatePrivate(e.target.checked)}
                className="rounded accent-[color:var(--accent)]"
              />
              <span className="text-[color:var(--text-muted)]">Private table (requires join code)</span>
            </label>
          </div>

          {joinCode && (
            <div className="rounded-lg border border-gold/30 bg-gold/10 p-3 text-center">
              <p className="text-sm text-[color:var(--text-muted)]">Your join code:</p>
              <p className="text-2xl font-bold tracking-widest text-gold">{joinCode}</p>
            </div>
          )}

          <div className="flex gap-3">
            <Button
              variant="primary"
              className="flex-1"
              onClick={handleCreate}
              disabled={loading}
            >
              {loading ? 'Creating…' : 'Create'}
            </Button>
            <Button
              variant="secondary"
              onClick={() => { setShowCreate(false); setJoinCode(''); setError(''); }}
            >
              Cancel
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
