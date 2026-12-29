'use client';

import { useState, useEffect } from 'react';
import clsx from 'clsx';

const TYPE_COLORS: Record<string, string> = {
  BET: 'bg-red-500/20 text-red-400',
  WIN: 'bg-emerald/20 text-emerald',
  ALLOCATION: 'bg-blue-500/20 text-blue-400',
  DEDUCTION: 'bg-orange-500/20 text-orange-400',
  RESET: 'bg-purple-500/20 text-purple-400',
  LOSS: 'bg-red-500/20 text-red-400',
  BONUS: 'bg-gold/20 text-gold',
};

interface Transaction {
  id: string;
  type: string;
  amount: number;
  previousBalance: number;
  newBalance: number;
  reason: string | null;
  createdAt: string;
}

export default function TransactionsPage() {
  const [items, setItems] = useState<Transaction[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);

  const pageSize = 20;

  useEffect(() => {
    setLoading(true);
    fetch(`/api/credits/transactions?page=${page}&pageSize=${pageSize}`)
      .then((r) => r.json())
      .then((d) => {
        setItems(d.items ?? []);
        setTotal(d.total ?? 0);
      })
      .finally(() => setLoading(false));
  }, [page]);

  const totalPages = Math.ceil(total / pageSize);

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <h1 className="text-3xl font-bold text-gold">TRANSACTIONS</h1>

      <div className="glass-panel border-gold/20 overflow-hidden">
        {loading ? (
          <p className="p-6 text-white/50">Loading...</p>
        ) : items.length === 0 ? (
          <p className="p-6 text-white/50">No transactions yet.</p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-white/10 text-left text-white/40">
                <th className="px-4 py-3">Type</th>
                <th className="px-4 py-3">Amount</th>
                <th className="px-4 py-3">Before</th>
                <th className="px-4 py-3">After</th>
                <th className="px-4 py-3">Reason</th>
                <th className="px-4 py-3">Date</th>
              </tr>
            </thead>
            <tbody>
              {items.map((tx) => (
                <tr key={tx.id} className="border-b border-white/5 hover:bg-white/5">
                  <td className="px-4 py-3">
                    <span className={clsx('rounded-full px-2 py-0.5 text-xs font-bold', TYPE_COLORS[tx.type] ?? 'bg-white/10 text-white/60')}>
                      {tx.type}
                    </span>
                  </td>
                  <td className={clsx('px-4 py-3 font-mono font-bold', tx.amount >= 0 ? 'text-emerald' : 'text-red-400')}>
                    {tx.amount >= 0 ? '+' : ''}{tx.amount}
                  </td>
                  <td className="px-4 py-3 font-mono text-white/60">{tx.previousBalance}</td>
                  <td className="px-4 py-3 font-mono text-white">{tx.newBalance}</td>
                  <td className="px-4 py-3 text-white/40 truncate max-w-[150px]">{tx.reason ?? '—'}</td>
                  <td className="px-4 py-3 text-white/40 whitespace-nowrap">
                    {new Date(tx.createdAt).toLocaleString('en-US')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-3">
          <button
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            disabled={page === 1}
            className="rounded-lg border border-white/20 px-4 py-2 text-sm text-white/60 hover:bg-white/5 disabled:opacity-40"
          >
            ← Prev
          </button>
          <span className="text-sm text-white/40">
            {page} / {totalPages}
          </span>
          <button
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            disabled={page === totalPages}
            className="rounded-lg border border-white/20 px-4 py-2 text-sm text-white/60 hover:bg-white/5 disabled:opacity-40"
          >
            Next →
          </button>
        </div>
      )}
    </div>
  );
}
