'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

import { maskEmail } from '@/lib/format';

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

const STATUS_COLORS: Record<string, string> = {
  APPROVED: '#10b981',
  PENDING: '#f59e0b',
  REJECTED: '#ef4444',
  SUSPENDED: '#f97316',
  BANNED: '#dc2626',
};

function StatusBadge({ status }: { status: string }) {
  return (
    <span
      className="rounded-full px-2 py-0.5 text-xs font-semibold"
      style={{ background: `${STATUS_COLORS[status] ?? '#888'}22`, color: STATUS_COLORS[status] ?? '#888' }}
    >
      {status}
    </span>
  );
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
      <h1 className="text-3xl font-bold tracking-widest" style={{ color: '#c9a84c' }}>
        PLAYERS
      </h1>

      {toast && (
        <div
          className="rounded-lg px-4 py-3 text-sm font-medium"
          style={{ background: '#10b98122', color: '#10b981' }}
        >
          {toast}
        </div>
      )}

      {/* Search + bulk actions */}
      <div className="flex flex-wrap items-center gap-3">
        <input
          type="text"
          placeholder="Search username or email…"
          onChange={(e) => onSearchChange(e.target.value)}
          className="rounded-lg border border-white/20 bg-white/5 px-3 py-2 text-sm text-white placeholder-white/30 focus:outline-none focus:border-white/40"
          style={{ minWidth: 220 }}
        />
        {selected.size > 0 && (
          <div className="flex gap-2">
            <button
              onClick={() => bulkAction('approve')}
              className="rounded px-3 py-1.5 text-xs font-semibold"
              style={{ background: '#10b981', color: '#fff' }}
            >
              Approve ({selected.size})
            </button>
            <button
              onClick={() => bulkAction('suspend')}
              className="rounded px-3 py-1.5 text-xs font-semibold"
              style={{ background: '#f97316', color: '#fff' }}
            >
              Suspend ({selected.size})
            </button>
            <button
              onClick={() => bulkAction('ban')}
              className="rounded px-3 py-1.5 text-xs font-semibold"
              style={{ background: '#dc2626', color: '#fff' }}
            >
              Ban ({selected.size})
            </button>
          </div>
        )}
      </div>

      {/* Table */}
      <div className="rounded-xl border border-white/10 overflow-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-white/10 text-white/40 text-xs uppercase tracking-wider">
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
                <td colSpan={7} className="px-4 py-8 text-center text-white/30 text-sm">
                  Loading…
                </td>
              </tr>
            ) : players.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-white/30 text-sm">
                  No players found.
                </td>
              </tr>
            ) : (
              players.map((p) => (
                <tr key={p.id} className="border-b border-white/5 hover:bg-white/5 transition-colors">
                  <td className="px-4 py-3">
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
                  <td className="px-4 py-3 font-medium text-white">{p.username}</td>
                  <td className="px-4 py-3 text-white/60">{maskEmail(p.email)}</td>
                  <td className="px-4 py-3">
                    <StatusBadge status={p.status} />
                  </td>
                  <td className="px-4 py-3 text-right text-white/80">{p.balance.toLocaleString('en-US')}</td>
                  <td className="px-4 py-3 text-right text-white/60">{p.totalWagered.toLocaleString('en-US')}</td>
                  <td className="px-4 py-3">
                    <button
                      onClick={() => openDrawer(p.id)}
                      className="text-xs underline"
                      style={{ color: '#c9a84c' }}
                    >
                      View
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center gap-2 text-sm">
          <button
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            disabled={page === 1}
            className="rounded px-3 py-1 border border-white/20 text-white/60 disabled:opacity-30"
          >
            Prev
          </button>
          <span className="text-white/40">
            Page {page} of {totalPages} ({total} total)
          </span>
          <button
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            disabled={page === totalPages}
            className="rounded px-3 py-1 border border-white/20 text-white/60 disabled:opacity-30"
          >
            Next
          </button>
        </div>
      )}

      {/* Drawer overlay */}
      {drawer && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => setDrawer(null)} />
          <div
            className="relative w-full max-w-lg overflow-auto p-6 shadow-2xl"
            style={{ background: '#0f0f1a', borderLeft: '1px solid rgba(201,168,76,0.2)' }}
          >
            <button
              onClick={() => setDrawer(null)}
              className="absolute top-4 right-4 text-white/40 hover:text-white"
            >
              ✕
            </button>
            <h2 className="text-xl font-bold mb-1" style={{ color: '#c9a84c' }}>
              {drawer.user.username}
            </h2>
            <p className="text-sm text-white/40 mb-4">{maskEmail(drawer.user.email)}</p>

            <div className="grid grid-cols-2 gap-3 mb-6">
              <div className="rounded-lg bg-white/5 px-3 py-2">
                <div className="text-xs text-white/40">Status</div>
                <StatusBadge status={drawer.user.status} />
              </div>
              <div className="rounded-lg bg-white/5 px-3 py-2">
                <div className="text-xs text-white/40">Balance</div>
                <div className="font-bold text-white">{drawer.user.balance.toLocaleString('en-US')}</div>
              </div>
              <div className="rounded-lg bg-white/5 px-3 py-2">
                <div className="text-xs text-white/40">Total Wagered</div>
                <div className="font-bold text-white">{drawer.user.totalWagered.toLocaleString('en-US')}</div>
              </div>
              <div className="rounded-lg bg-white/5 px-3 py-2">
                <div className="text-xs text-white/40">Total Won</div>
                <div className="font-bold text-white">{drawer.user.totalWon.toLocaleString('en-US')}</div>
              </div>
            </div>

            {/* Allocate / Deduct */}
            <div className="rounded-lg border border-white/10 p-4 mb-6 space-y-3">
              <h3 className="text-sm font-semibold text-white/70">Adjust Credits</h3>
              <div className="flex gap-2">
                <input
                  type="number"
                  placeholder="Amount (+/-)"
                  value={allocForm.amount}
                  onChange={(e) => setAllocForm((f) => ({ ...f, amount: e.target.value }))}
                  className="flex-1 rounded border border-white/20 bg-white/5 px-3 py-1.5 text-sm text-white placeholder-white/30 focus:outline-none"
                />
                <input
                  type="text"
                  placeholder="Reason"
                  value={allocForm.reason}
                  onChange={(e) => setAllocForm((f) => ({ ...f, reason: e.target.value }))}
                  className="flex-1 rounded border border-white/20 bg-white/5 px-3 py-1.5 text-sm text-white placeholder-white/30 focus:outline-none"
                />
                <button
                  onClick={handleAllocate}
                  className="rounded px-3 py-1.5 text-xs font-semibold"
                  style={{ background: '#c9a84c', color: '#000' }}
                >
                  Apply
                </button>
              </div>
            </div>

            {/* Recent transactions */}
            <h3 className="text-sm font-semibold text-white/60 mb-2">Recent Transactions</h3>
            {drawer.transactions.length === 0 ? (
              <p className="text-xs text-white/30 mb-4">No transactions.</p>
            ) : (
              <ul className="space-y-1 mb-6">
                {drawer.transactions.map((t) => (
                  <li
                    key={t.id}
                    className="flex justify-between text-xs rounded px-3 py-1.5 bg-white/5"
                  >
                    <span className="text-white/60">{t.type}</span>
                    <span
                      className={t.amount >= 0 ? 'text-emerald-400' : 'text-red-400'}
                    >
                      {t.amount >= 0 ? '+' : ''}{t.amount}
                    </span>
                    <span className="text-white/30">{new Date(t.createdAt).toLocaleDateString()}</span>
                  </li>
                ))}
              </ul>
            )}

            {/* Recent sessions */}
            <h3 className="text-sm font-semibold text-white/60 mb-2">Recent Sessions</h3>
            {drawer.sessions.length === 0 ? (
              <p className="text-xs text-white/30">No sessions.</p>
            ) : (
              <ul className="space-y-1">
                {drawer.sessions.map((s) => (
                  <li
                    key={s.id}
                    className="flex justify-between text-xs rounded px-3 py-1.5 bg-white/5"
                  >
                    <span className="font-medium text-white/80">{s.gameSlug}</span>
                    <span className="text-white/60">{s.outcome ?? '—'}</span>
                    <span className="text-white/30">{new Date(s.startedAt).toLocaleDateString()}</span>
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
