'use client';

import { useCallback, useEffect, useState } from 'react';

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
      <h1 className="text-3xl font-bold tracking-widest" style={{ color: '#c9a84c' }}>
        AUDIT LOG
      </h1>

      {/* Filters */}
      <div className="flex flex-wrap gap-3">
        <input
          type="text"
          placeholder="Action type…"
          value={filters.action}
          onChange={(e) => { setFilters((f) => ({ ...f, action: e.target.value })); setPage(1); }}
          className="rounded-lg border border-white/20 bg-white/5 px-3 py-2 text-sm text-white placeholder-white/30 focus:outline-none"
        />
        <input
          type="date"
          value={filters.from}
          onChange={(e) => { setFilters((f) => ({ ...f, from: e.target.value })); setPage(1); }}
          className="rounded-lg border border-white/20 bg-white/5 px-3 py-2 text-sm text-white focus:outline-none"
          style={{ colorScheme: 'dark' }}
        />
        <input
          type="date"
          value={filters.to}
          onChange={(e) => { setFilters((f) => ({ ...f, to: e.target.value })); setPage(1); }}
          className="rounded-lg border border-white/20 bg-white/5 px-3 py-2 text-sm text-white focus:outline-none"
          style={{ colorScheme: 'dark' }}
        />
        <input
          type="text"
          placeholder="Target user ID…"
          value={filters.targetUserId}
          onChange={(e) => { setFilters((f) => ({ ...f, targetUserId: e.target.value })); setPage(1); }}
          className="rounded-lg border border-white/20 bg-white/5 px-3 py-2 text-sm text-white placeholder-white/30 focus:outline-none"
        />
        <button
          onClick={() => { setFilters({ action: '', from: '', to: '', targetUserId: '' }); setPage(1); }}
          className="rounded px-3 py-2 text-sm text-white/50 border border-white/20 hover:text-white transition-colors"
        >
          Clear
        </button>
      </div>

      {/* Table */}
      <div className="rounded-xl border border-white/10 overflow-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-white/10 text-xs text-white/40 uppercase tracking-wider">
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
                <td colSpan={5} className="px-4 py-8 text-center text-white/30">Loading…</td>
              </tr>
            ) : items.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-white/30">No audit entries found.</td>
              </tr>
            ) : (
              items.map((item) => (
                <>
                  <tr
                    key={item.id}
                    className="border-b border-white/5 hover:bg-white/5 transition-colors cursor-pointer"
                    onClick={() => toggleExpanded(item.id)}
                  >
                    <td className="px-4 py-3 text-white/40 text-xs whitespace-nowrap">
                      {new Date(item.createdAt).toLocaleString('en-US')}
                    </td>
                    <td className="px-4 py-3 font-medium text-white/80">{item.admin.username}</td>
                    <td className="px-4 py-3">
                      <span
                        className="rounded-full px-2 py-0.5 text-xs font-mono"
                        style={{ background: 'rgba(201,168,76,0.15)', color: '#c9a84c' }}
                      >
                        {item.action}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-white/60">
                      {item.targetUser?.username ?? item.targetUserId ?? '—'}
                    </td>
                    <td className="px-4 py-3 text-white/40 text-xs">
                      {expanded.has(item.id) ? '▲ hide' : '▼ show'}
                    </td>
                  </tr>
                  {expanded.has(item.id) && (
                    <tr key={`${item.id}-detail`} className="bg-white/[0.02]">
                      <td colSpan={5} className="px-4 py-3">
                        <pre className="text-xs text-white/60 font-mono whitespace-pre-wrap overflow-auto max-h-40">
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
    </div>
  );
}
