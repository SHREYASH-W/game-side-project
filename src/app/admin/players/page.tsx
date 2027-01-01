'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import { maskEmail } from '@/lib/format';

import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { X } from '@/components/ui/Icons';

interface Player {
  id: string;
  username: string;
  email: string;
  role: string;
  status: string;
  createdAt: string;
  displayName: string | null;
  totalWagered: number;
  totalWon: number;
  gamesPlayed: number;
  balance: number;
}

interface PlayerDetails {
  user: Player;
  transactions: Array<{
    id: string;
    amount: number;
    type: string;
    previousBalance: number;
    newBalance: number;
    reason: string | null;
    createdAt: string;
  }>;
  sessions: Array<{
    id: string;
    gameSlug: string;
    startedAt: string;
    endedAt: string | null;
    initialBalance: number;
    finalBalance: number | null;
    outcome: string | null;
  }>;
}

type BadgeVariant = 'success' | 'warning' | 'danger' | 'info';

const STATUS_VARIANTS: Record<string, BadgeVariant> = {
  APPROVED: 'success',
  PENDING: 'warning',
  REJECTED: 'danger',
  SUSPENDED: 'danger',
  BANNED: 'danger',
};

function StatusBadge({ status }: { status: string }) {
  return <Badge variant={STATUS_VARIANTS[status] ?? 'info'}>{status}</Badge>;
}

export default function PlayersPage() {
  const [players, setPlayers] = useState<Player[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [drawer, setDrawer] = useState<PlayerDetails | null>(null);
  const [allocForm, setAllocForm] = useState({ amount: '', reason: '' });
  const [toast, setToast] = useState('');
  const pageSize = 20;
  const searchTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);

  const fetchPlayers = useCallback(async (pg: number, q: string) => {
    setLoading(true);
    const params = new URLSearchParams({ page: String(pg), pageSize: String(pageSize) });
    if (q) params.set('search', q);
    const res = await fetch(`/api/admin/users?${params}`);
    if (res.ok) {
      const data = await res.json();
      setPlayers(data.users);
      setTotal(data.total);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    fetchPlayers(page, search);
  }, [page, search, fetchPlayers]);

  function onSearchChange(v: string) {
    if (searchTimeout.current) clearTimeout(searchTimeout.current);
    searchTimeout.current = setTimeout(() => {
      setSearch(v);
      setPage(1);
    }, 300);
  }

  async function openDrawer(id: string) {
    const res = await fetch(`/api/admin/users/${id}`);
    if (res.ok) {
      const data = await res.json();
      setDrawer(data);
    }
  }

  async function bulkAction(action: string) {
    if (selected.size === 0) return;
    const res = await fetch('/api/admin/users/bulk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ userIds: Array.from(selected), action }),
    });
    if (res.ok) {
      showToast(`Bulk ${action} applied to ${selected.size} users.`);
      setSelected(new Set());
      fetchPlayers(page, search);
    } else {
      showToast('Bulk action failed.');
    }
  }

  async function handleAllocate() {
    if (!drawer) return;
    const amount = parseInt(allocForm.amount, 10);
    if (isNaN(amount) || amount === 0) {
      showToast('Enter a non-zero amount.');
      return;
    }
    const idempotencyKey = `alloc-${drawer.user.id}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const endpoint = amount > 0 ? '/api/admin/credits/allocate' : '/api/admin/credits/deduct';
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        userId: drawer.user.id,
        amount: Math.abs(amount),
        reason: allocForm.reason || 'admin adjustment',
        idempotencyKey,
      }),
    });
    if (res.ok) {
      showToast('Credits updated.');
      setAllocForm({ amount: '', reason: '' });
      openDrawer(drawer.user.id);
    } else {
      showToast('Credit adjustment failed.');
    }
  }

  function showToast(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(''), 4000);
  }

  const totalPages = Math.ceil(total / pageSize);
  const allSelected = players.length > 0 && players.every((p) => selected.has(p.id));

  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-bold tracking-widest text-[color:var(--accent)]">PLAYERS</h1>

      {toast && (
        <div className="rounded-xl bg-[rgb(var(--success-rgb)/0.12)] px-4 py-3 text-sm font-medium text-[color:var(--success)]">
          {toast}
        </div>
      )}

      {/* Search + bulk actions */}
      <div className="flex flex-wrap items-end gap-3">
        <Input
          label="Search"
          name="admin-player-search"
          type="text"
          placeholder="Search username or email…"
          onChange={(e) => onSearchChange(e.target.value)}
          className="w-72"
        />
        {selected.size > 0 && (
          <div className="flex gap-2">
            <Button size="sm" variant="success" onClick={() => bulkAction('approve')}>
              Approve ({selected.size})
            </Button>
            <Button size="sm" variant="warning" onClick={() => bulkAction('suspend')}>
              Suspend ({selected.size})
            </Button>
            <Button size="sm" variant="danger" onClick={() => bulkAction('ban')}>
              Ban ({selected.size})
            </Button>
          </div>
        )}
      </div>

      {/* Table */}
      <Card className="overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-[color:var(--border)] text-xs uppercase tracking-wider text-[color:var(--text-muted)]">
              <th className="px-4 py-3 text-left">
                <input
                  type="checkbox"
                  checked={allSelected}
                  onChange={(e) => {
                    if (e.target.checked) {
                      setSelected(new Set(players.map((p) => p.id)));
                    } else {
                      setSelected(new Set());
                    }
                  }}
                />
              </th>
              <th className="px-4 py-3 text-left">Username</th>
              <th className="px-4 py-3 text-left">Email</th>
              <th className="px-4 py-3 text-left">Status</th>
              <th className="px-4 py-3 text-right">Balance</th>
              <th className="px-4 py-3 text-right">Wagered</th>
              <th className="px-4 py-3 text-left">Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={7} className="px-4 py-10 text-center text-sm text-[color:var(--text-muted)]">
                  Loading…
                </td>
              </tr>
            ) : players.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-10 text-center text-sm text-[color:var(--text-muted)]">
                  No players found.
                </td>
              </tr>
            ) : (
              players.map((p) => (
                <tr
                  key={p.id}
                  className="border-b border-[rgb(var(--border-rgb)/0.5)] transition-colors hover:bg-[rgb(var(--accent-rgb)/0.05)]"
                >
                  <td className="px-4 py-3.5">
                    <input
                      type="checkbox"
                      checked={selected.has(p.id)}
                      onChange={(e) => {
                        const next = new Set(selected);
                        if (e.target.checked) next.add(p.id);
                        else next.delete(p.id);
                        setSelected(next);
                      }}
                    />
                  </td>
                  <td className="px-4 py-3.5 font-medium text-[color:var(--text)]">{p.username}</td>
                  <td className="px-4 py-3.5 text-[color:var(--text-muted)]">{maskEmail(p.email)}</td>
                  <td className="px-4 py-3.5">
                    <StatusBadge status={p.status} />
                  </td>
                  <td className="px-4 py-3.5 text-right tabular-nums text-[color:var(--text)]">
                    {p.balance.toLocaleString('en-US')}
                  </td>
                  <td className="px-4 py-3.5 text-right tabular-nums text-[color:var(--text-muted)]">
                    {p.totalWagered.toLocaleString('en-US')}
                  </td>
                  <td className="px-4 py-3.5">
                    <Button size="sm" variant="ghost" onClick={() => openDrawer(p.id)}>
                      View
                    </Button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </Card>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center gap-2 text-sm">
          <Button size="sm" variant="secondary" disabled={page === 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
            Prev
          </Button>
          <span className="text-[color:var(--text-muted)]">
            Page {page} of {totalPages} ({total} total)
          </span>
          <Button
            size="sm"
            variant="secondary"
            disabled={page === totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
          >
            Next
          </Button>
        </div>
      )}

      {/* Drawer overlay */}
      {drawer && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setDrawer(null)} />
          <div className="relative w-full max-w-lg overflow-auto border-l border-[color:var(--border)] bg-[color:var(--surface)] p-6 shadow-2xl">
            <button
              onClick={() => setDrawer(null)}
              className="absolute right-4 top-4 text-[color:var(--text-muted)] transition-colors hover:text-[color:var(--text)]"
              aria-label="Close player details"
            >
              <X size={18} />
            </button>
            <h2 className="mb-1 text-xl font-bold text-[color:var(--accent)]">{drawer.user.username}</h2>
            <p className="mb-4 text-sm text-[color:var(--text-muted)]">{maskEmail(drawer.user.email)}</p>

            <div className="mb-6 grid grid-cols-2 gap-3">
              <div className="rounded-xl bg-[rgb(var(--bg-rgb)/0.4)] px-3 py-2">
                <div className="text-xs text-[color:var(--text-muted)]">Status</div>
                <StatusBadge status={drawer.user.status} />
              </div>
              <div className="rounded-xl bg-[rgb(var(--bg-rgb)/0.4)] px-3 py-2">
                <div className="text-xs text-[color:var(--text-muted)]">Balance</div>
                <div className="font-bold tabular-nums text-[color:var(--text)]">
                  {drawer.user.balance.toLocaleString('en-US')}
                </div>
              </div>
              <div className="rounded-xl bg-[rgb(var(--bg-rgb)/0.4)] px-3 py-2">
                <div className="text-xs text-[color:var(--text-muted)]">Total Wagered</div>
                <div className="font-bold tabular-nums text-[color:var(--text)]">
                  {drawer.user.totalWagered.toLocaleString('en-US')}
                </div>
              </div>
              <div className="rounded-xl bg-[rgb(var(--bg-rgb)/0.4)] px-3 py-2">
                <div className="text-xs text-[color:var(--text-muted)]">Total Won</div>
                <div className="font-bold tabular-nums text-[color:var(--text)]">
                  {drawer.user.totalWon.toLocaleString('en-US')}
                </div>
              </div>
            </div>

            {/* Allocate / Deduct */}
            <Card className="mb-6 space-y-3 p-4">
              <h3 className="text-sm font-semibold text-[color:var(--text)]">Adjust Credits</h3>
              <div className="grid grid-cols-2 gap-3">
                <Input
                  label="Amount (+/-)"
                  name="alloc-amount"
                  type="number"
                  placeholder="Amount (+/-)"
                  value={allocForm.amount}
                  onChange={(e) => setAllocForm((f) => ({ ...f, amount: e.target.value }))}
                />
                <Input
                  label="Reason"
                  name="alloc-reason"
                  type="text"
                  placeholder="Reason"
                  value={allocForm.reason}
                  onChange={(e) => setAllocForm((f) => ({ ...f, reason: e.target.value }))}
                />
              </div>
              <Button size="sm" onClick={handleAllocate}>
                Apply
              </Button>
            </Card>

            {/* Recent transactions */}
            <h3 className="mb-2 text-sm font-semibold text-[color:var(--text-muted)]">Recent Transactions</h3>
            {drawer.transactions.length === 0 ? (
              <p className="mb-4 text-xs text-[color:var(--text-muted)]">No transactions.</p>
            ) : (
              <ul className="mb-6 space-y-1">
                {drawer.transactions.map((t) => (
                  <li
                    key={t.id}
                    className="flex justify-between gap-3 rounded-lg bg-[rgb(var(--bg-rgb)/0.4)] px-3 py-1.5 text-xs"
                  >
                    <span className="text-[color:var(--text-muted)]">{t.type}</span>
                    <span className={t.amount >= 0 ? 'text-[color:var(--success)]' : 'text-[color:var(--danger)]'}>
                      {t.amount >= 0 ? '+' : ''}{t.amount}
                    </span>
                    <span className="text-[color:var(--text-muted)]">
                      {new Date(t.createdAt).toLocaleDateString()}
                    </span>
                  </li>
                ))}
              </ul>
            )}

            {/* Recent sessions */}
            <h3 className="mb-2 text-sm font-semibold text-[color:var(--text-muted)]">Recent Sessions</h3>
            {drawer.sessions.length === 0 ? (
              <p className="text-xs text-[color:var(--text-muted)]">No sessions.</p>
            ) : (
              <ul className="space-y-1">
                {drawer.sessions.map((s) => (
                  <li
                    key={s.id}
                    className="flex justify-between gap-3 rounded-lg bg-[rgb(var(--bg-rgb)/0.4)] px-3 py-1.5 text-xs"
                  >
                    <span className="font-medium text-[color:var(--text)]">{s.gameSlug}</span>
                    <span className="text-[color:var(--text-muted)]">{s.outcome ?? '—'}</span>
                    <span className="text-[color:var(--text-muted)]">
                      {new Date(s.startedAt).toLocaleDateString()}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
