'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

interface RequestItem {
  id: string;
  userId: string;
  type: string;
  credits: number;
  gold: number;
  status: string;
  adminId: string | null;
  processedAt: string | null;
  reason: string | null;
  createdAt: string;
  user: { id: string; username: string };
  admin: { id: string; username: string } | null;
}

export default function CreditRequestsPage() {
  const [requests, setRequests] = useState<RequestItem[]>([]);
  const [total, setTotal] = useState(0);
  const [filterStatus, setFilterStatus] = useState('ALL');
  const [filterType, setFilterType] = useState('ALL');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [processing, setProcessing] = useState<Set<string>>(new Set());
  const [resetting, setResetting] = useState<Set<string>>(new Set());
  const pageSize = 20;

  const fetchRequests = useCallback(async () => {
    setLoading(true);
    const params = new URLSearchParams({
      limit: String(pageSize),
      offset: String((page - 1) * pageSize),
    });
    if (filterStatus !== 'ALL') params.set('status', filterStatus);
    if (filterType !== 'ALL') params.set('type', filterType);
    const res = await fetch(`/api/admin/credits/requests?${params}`);
    if (res.ok) {
      const data = await res.json();
      setRequests(data.items);
      setTotal(data.total);
    }
    setLoading(false);
  }, [page, filterStatus, filterType, pageSize]);

  useEffect(() => {
    fetchRequests();
  }, [fetchRequests]);

  const handleProcess = async (id: string, newStatus: 'COMPLETED' | 'REJECTED', reason: string) => {
    setProcessing((prev) => new Set([...prev, id]));
    try {
      const res = await fetch(`/api/admin/credits/requests`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requestId: id, status: newStatus, reason }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => null);
        alert(err?.message ?? 'Failed to process request.');
        return;
      }
      fetchRequests();
    } catch {
      alert('Network error.');
    } finally {
      setProcessing((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  };

  const handleResetCap = async (userId: string) => {
    setResetting((prev) => new Set([...prev, userId]));
    try {
      const res = await fetch('/api/admin/credits/reset-withdrawal-cap', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => null);
        alert(err?.message ?? 'Failed to reset cap.');
        return;
      }
      fetchRequests();
    } catch {
      alert('Network error.');
    } finally {
      setResetting((prev) => {
        const next = new Set(prev);
        next.delete(userId);
        return next;
      });
    }
  };

  const typeColor = (type: string) =>
    type === 'WITHDRAWAL' ? 'text-orange-300' : 'text-emerald-300';

  const statusColor = (status: string) => {
    switch (status) {
      case 'PENDING': return 'text-yellow-300';
      case 'COMPLETED': return 'text-emerald-300';
      case 'REJECTED': return 'text-red-300';
      default: return 'text-white/50';
    }
  };

  const totalPages = Math.ceil(total / pageSize);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-3xl font-bold text-gold">Credit Requests</h1>
        <div className="flex gap-2">
          <select
            value={filterStatus}
            onChange={(e) => { setFilterStatus(e.target.value); setPage(1); }}
            className="rounded-lg border border-white/20 bg-white/5 px-3 py-2 text-sm text-white focus:border-gold focus:outline-none"
          >
            <option value="ALL">All Status</option>
            <option value="PENDING">Pending</option>
            <option value="COMPLETED">Completed</option>
            <option value="REJECTED">Rejected</option>
          </select>
          <select
            value={filterType}
            onChange={(e) => { setFilterType(e.target.value); setPage(1); }}
            className="rounded-lg border border-white/20 bg-white/5 px-3 py-2 text-sm text-white focus:border-gold focus:outline-none"
          >
            <option value="ALL">All Types</option>
            <option value="WITHDRAWAL">Withdrawal</option>
            <option value="BUY">Buy Credits</option>
          </select>
        </div>
      </div>

      <div className="rounded-xl border border-white/10 overflow-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-white/10 text-white/40 text-xs uppercase tracking-wider">
              <th className="px-4 py-3 text-left">Player</th>
              <th className="px-4 py-3 text-left">Type</th>
              <th className="px-4 py-3 text-right">Credits</th>
              <th className="px-4 py-3 text-right">Gold</th>
              <th className="px-4 py-3 text-left">Status</th>
              <th className="px-4 py-3 text-left">Created</th>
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
            ) : requests.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-8 text-center text-white/30 text-sm">
                  No requests found.
                </td>
              </tr>
            ) : (
              requests.map((r) => (
                <tr
                  key={r.id}
                  className="border-b border-white/5 hover:bg-white/5 transition-colors"
                >
                  <td className="px-4 py-3 text-white/80">
                    {r.user.username}
                  </td>
                  <td className="px-4 py-3">
                    <span className={`font-medium ${typeColor(r.type)}`}>
                      {r.type === 'WITHDRAWAL' ? 'Withdraw' : 'Buy Credits'}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right text-white/80 tabular-nums">
                    {r.credits.toLocaleString()}
                  </td>
                  <td className="px-4 py-3 text-right text-white/80 tabular-nums">
                    {r.gold.toLocaleString()}
                  </td>
                  <td className="px-4 py-3">
                    <span className={`font-semibold ${statusColor(r.status)}`}>
                      {r.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-white/40 text-xs">
                    {new Date(r.createdAt).toLocaleDateString()}
                  </td>
                  <td className="px-4 py-3">
                    {r.status === 'PENDING' ? (
                      <div className="flex gap-2">
                        <button
                          onClick={() => {
                            const reason = prompt('Reason for completion (optional):');
                            handleProcess(r.id, 'COMPLETED', reason ?? '');
                          }}
                          className="px-3 py-1.5 text-xs font-semibold bg-emerald/10 border border-emerald/30 text-emerald-300 rounded hover:bg-emerald/20 disabled:opacity-40"
                          disabled={processing.has(r.id)}
                        >
                          Complete
                        </button>
                        <button
                          onClick={() => {
                            const reason = prompt('Reason for rejection:');
                            if (reason) handleProcess(r.id, 'REJECTED', reason);
                          }}
                          className="px-3 py-1.5 text-xs font-semibold bg-red/10 border border-red/30 text-red-300 rounded hover:bg-red/20 disabled:opacity-40"
                          disabled={processing.has(r.id)}
                        >
                          Reject
                        </button>
                      </div>
                    ) : (
                      <span className="text-xs text-white/40">{r.status}</span>
                    )}
                    {r.type === 'WITHDRAWAL' && r.status === 'PENDING' && (
                      <div className="mt-2">
                        <button
                          onClick={() => handleResetCap(r.userId)}
                          className="px-3 py-1.5 text-xs font-semibold bg-orange/10 border border-orange/30 text-orange-300 rounded hover:bg-orange/20 disabled:opacity-40"
                          disabled={resetting.has(r.userId)}
                        >
                          {resetting.has(r.userId) ? 'Resetting…' : 'Reset Cooldown'}
                        </button>
                      </div>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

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
    </div>
  );
}
