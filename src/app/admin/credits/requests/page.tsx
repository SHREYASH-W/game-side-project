'use client';

import { useCallback, useEffect, useState } from 'react';

import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';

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

type BadgeVariant = 'success' | 'warning' | 'danger' | 'info';

const TYPE_VARIANTS: Record<string, BadgeVariant> = {
  WITHDRAWAL: 'warning',
  BUY: 'info',
};

const STATUS_VARIANTS: Record<string, BadgeVariant> = {
  PENDING: 'warning',
  COMPLETED: 'success',
  REJECTED: 'danger',
};

const selectClassName =
  'rounded-xl border border-[color:var(--border)] bg-[color:var(--surface)] px-4 py-2.5 text-sm text-[color:var(--text)] outline-none transition focus:border-[color:var(--accent)] focus:ring-2 focus:ring-[rgb(var(--accent-rgb)/0.2)]';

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

  const totalPages = Math.ceil(total / pageSize);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="text-3xl font-bold tracking-widest text-[color:var(--accent)]">Credit Requests</h1>
        <div className="flex gap-2">
          <select
            value={filterStatus}
            onChange={(e) => { setFilterStatus(e.target.value); setPage(1); }}
            className={selectClassName}
            aria-label="Filter by status"
          >
            <option value="ALL">All Status</option>
            <option value="PENDING">Pending</option>
            <option value="COMPLETED">Completed</option>
            <option value="REJECTED">Rejected</option>
          </select>
          <select
            value={filterType}
            onChange={(e) => { setFilterType(e.target.value); setPage(1); }}
            className={selectClassName}
            aria-label="Filter by type"
          >
            <option value="ALL">All Types</option>
            <option value="WITHDRAWAL">Withdrawal</option>
            <option value="BUY">Buy Credits</option>
          </select>
        </div>
      </div>

      <Card className="overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-[color:var(--border)] text-xs uppercase tracking-wider text-[color:var(--text-muted)]">
              <th className="px-4 py-3 text-left">Player</th>
              <th className="px-4 py-3 text-left">Type</th>
              <th className="px-4 py-3 text-right">Credits</th>
              <th className="px-4 py-3 text-right">Credits</th>
              <th className="px-4 py-3 text-left">Status</th>
              <th className="px-4 py-3 text-left">Created</th>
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
            ) : requests.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-10 text-center text-sm text-[color:var(--text-muted)]">
                  No requests found.
                </td>
              </tr>
            ) : (
              requests.map((r) => (
                <tr
                  key={r.id}
                  className="border-b border-[rgb(var(--border-rgb)/0.5)] transition-colors hover:bg-[rgb(var(--accent-rgb)/0.05)]"
                >
                  <td className="px-4 py-3.5 text-[color:var(--text)]">
                    {r.user.username}
                  </td>
                  <td className="px-4 py-3.5">
                    <Badge variant={TYPE_VARIANTS[r.type] ?? 'info'}>
                      {r.type === 'WITHDRAWAL' ? 'Withdraw' : 'Buy Credits'}
                    </Badge>
                  </td>
                  <td className="px-4 py-3.5 text-right tabular-nums text-[color:var(--text)]">
                    {r.credits.toLocaleString()}
                  </td>
                  <td className="px-4 py-3.5 text-right tabular-nums text-[color:var(--text)]">
                    {r.gold.toLocaleString()}
                  </td>
                  <td className="px-4 py-3.5">
                    <Badge variant={STATUS_VARIANTS[r.status] ?? 'info'}>{r.status}</Badge>
                  </td>
                  <td className="px-4 py-3.5 text-xs text-[color:var(--text-muted)]">
                    {new Date(r.createdAt).toLocaleDateString()}
                  </td>
                  <td className="px-4 py-3.5">
                    {r.status === 'PENDING' ? (
                      <div className="flex gap-2">
                        <Button
                          size="sm"
                          variant="success"
                          loading={processing.has(r.id)}
                          onClick={() => {
                            const reason = prompt('Reason for completion (optional):');
                            handleProcess(r.id, 'COMPLETED', reason ?? '');
                          }}
                        >
                          Complete
                        </Button>
                        <Button
                          size="sm"
                          variant="danger"
                          loading={processing.has(r.id)}
                          onClick={() => {
                            const reason = prompt('Reason for rejection:');
                            if (reason) handleProcess(r.id, 'REJECTED', reason);
                          }}
                        >
                          Reject
                        </Button>
                      </div>
                    ) : (
                      <span className="text-xs text-[color:var(--text-muted)]">{r.status}</span>
                    )}
                    {r.type === 'WITHDRAWAL' && r.status === 'PENDING' && (
                      <div className="mt-2">
                        <Button
                          size="sm"
                          variant="warning"
                          loading={resetting.has(r.userId)}
                          onClick={() => handleResetCap(r.userId)}
                        >
                          {resetting.has(r.userId) ? 'Resetting…' : 'Reset Cooldown'}
                        </Button>
                      </div>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </Card>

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
    </div>
  );
}
