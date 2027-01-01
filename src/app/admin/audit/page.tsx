'use client';

import { useCallback, useEffect, useState } from 'react';

import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';

interface AuditItem {
  id: string;
  action: string;
  details: unknown;
  createdAt: string;
  adminId: string;
  targetUserId: string | null;
  admin: { username: string };
  targetUser: { username: string } | null;
}

export default function AuditLogPage() {
  const [items, setItems] = useState<AuditItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const [filters, setFilters] = useState({ action: '', from: '', to: '', targetUserId: '' });

  const pageSize = 20;

  const fetchAudit = useCallback(async (pg: number, f: typeof filters) => {
    setLoading(true);
    const params = new URLSearchParams({ page: String(pg), pageSize: String(pageSize) });
    if (f.action) params.set('action', f.action);
    if (f.from) params.set('from', f.from);
    if (f.to) params.set('to', f.to);
    if (f.targetUserId) params.set('targetUserId', f.targetUserId);
    const res = await fetch(`/api/admin/audit?${params}`);
    if (res.ok) {
      const data = await res.json();
      setItems(data.items);
      setTotal(data.total);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    fetchAudit(page, filters);
  }, [page, filters, fetchAudit]);

  function toggleExpanded(id: string) {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const totalPages = Math.ceil(total / pageSize);

  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-bold tracking-widest text-[color:var(--accent)]">AUDIT LOG</h1>

      {/* Filters */}
      <Card className="p-4">
        <div className="flex flex-wrap items-end gap-3">
          <Input
            label="Action"
            name="audit-action"
            type="text"
            placeholder="Action type…"
            value={filters.action}
            onChange={(e) => { setFilters((f) => ({ ...f, action: e.target.value })); setPage(1); }}
            className="w-56"
          />
          <Input
            label="From"
            name="audit-from"
            type="date"
            value={filters.from}
            onChange={(e) => { setFilters((f) => ({ ...f, from: e.target.value })); setPage(1); }}
            className="w-44"
            style={{ colorScheme: 'dark' }}
          />
          <Input
            label="To"
            name="audit-to"
            type="date"
            value={filters.to}
            onChange={(e) => { setFilters((f) => ({ ...f, to: e.target.value })); setPage(1); }}
            className="w-44"
            style={{ colorScheme: 'dark' }}
          />
          <Input
            label="Target"
            name="audit-target"
            type="text"
            placeholder="Target user ID…"
            value={filters.targetUserId}
            onChange={(e) => { setFilters((f) => ({ ...f, targetUserId: e.target.value })); setPage(1); }}
            className="w-64"
          />
          <Button
            size="sm"
            variant="ghost"
            onClick={() => { setFilters({ action: '', from: '', to: '', targetUserId: '' }); setPage(1); }}
          >
            Clear
          </Button>
        </div>
      </Card>

      {/* Table */}
      <Card className="overflow-hidden">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-[color:var(--border)] text-xs uppercase tracking-wider text-[color:var(--text-muted)]">
              <th className="px-4 py-3 text-left">Time</th>
              <th className="px-4 py-3 text-left">Admin</th>
              <th className="px-4 py-3 text-left">Action</th>
              <th className="px-4 py-3 text-left">Target</th>
              <th className="px-4 py-3 text-left">Details</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={5} className="px-4 py-10 text-center text-[color:var(--text-muted)]">Loading…</td>
              </tr>
            ) : items.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-10 text-center text-[color:var(--text-muted)]">No audit entries found.</td>
              </tr>
            ) : (
              items.map((item) => (
                <>
                  <tr
                    key={item.id}
                    className="cursor-pointer border-b border-[rgb(var(--border-rgb)/0.5)] transition-colors hover:bg-[rgb(var(--accent-rgb)/0.05)]"
                    onClick={() => toggleExpanded(item.id)}
                  >
                    <td className="whitespace-nowrap px-4 py-3 text-xs text-[color:var(--text-muted)]">
                      {new Date(item.createdAt).toLocaleString('en-US')}
                    </td>
                    <td className="px-4 py-3 font-medium text-[color:var(--text)]">{item.admin.username}</td>
                    <td className="px-4 py-3">
                      <Badge className="font-mono">{item.action}</Badge>
                    </td>
                    <td className="px-4 py-3 text-[color:var(--text-muted)]">
                      {item.targetUser?.username ?? item.targetUserId ?? '—'}
                    </td>
                    <td className="px-4 py-3 text-xs text-[color:var(--text-muted)]">
                      {expanded.has(item.id) ? '▲ hide' : '▼ show'}
                    </td>
                  </tr>
                  {expanded.has(item.id) && (
                    <tr key={`${item.id}-detail`} className="bg-[rgb(var(--bg-rgb)/0.4)]">
                      <td colSpan={5} className="px-4 py-3">
                        <pre className="max-h-40 overflow-auto whitespace-pre-wrap font-mono text-xs text-[color:var(--text-muted)]">
                          {JSON.stringify(item.details, null, 2)}
                        </pre>
                      </td>
                    </tr>
                  )}
                </>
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
    </div>
  );
}
