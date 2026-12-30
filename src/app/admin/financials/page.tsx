'use client';

import { useEffect, useState } from 'react';

interface FinancialData {
  distributed: number;
  wagered: number;
  won: number;
  lost: number;
  netMovement: number;
  bankroll: number;
  reserveThreshold: number;
  reserveWarning: boolean;
  outstandingExposure: number;
  exposureByGame: Record<string, number>;
  topPlayerBalances: Array<{ userId: string; username: string; balance: number }>;
  perTypeTotals: Array<{ type: string; total: number; count: number }>;
  perGameSplit: Array<{ gameSlug: string; wager: number; payout: number }>;
}

function MetricCard({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-xl border border-white/10 bg-white/5 p-5">
      <div className="text-xs text-white/40 uppercase tracking-wider mb-1">{label}</div>
      <div className="text-2xl font-bold" style={{ color: '#c9a84c' }}>
        {typeof value === 'number' ? value.toLocaleString('en-US') : value}
      </div>
    </div>
  );
}

export default function FinancialsPage() {
  const [data, setData] = useState<FinancialData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch('/api/admin/financials')
      .then((r) => r.json())
      .then(setData)
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <p className="text-white/40">Loading…</p>;
  if (!data) return <p className="text-red-400">Failed to load financials.</p>;

  return (
    <div className="space-y-8">
      <h1 className="text-3xl font-bold tracking-widest" style={{ color: '#c9a84c' }}>
        FINANCIALS
      </h1>

      {data.reserveWarning && (
        <div
          className="rounded-xl border p-4 text-sm font-semibold"
          style={{ borderColor: '#b45309', background: 'rgba(180,83,9,0.15)', color: '#fbbf24' }}
        >
          Reserve warning: the casino bankroll ({data.bankroll.toLocaleString('en-US')}) has fallen
          below the configured reserve threshold ({data.reserveThreshold.toLocaleString('en-US')}).
        </div>
      )}

      <div className="grid grid-cols-2 md:grid-cols-3 gap-4">
        <MetricCard label="Casino Bankroll" value={data.bankroll} />
        <MetricCard label="Outstanding Exposure" value={data.outstandingExposure} />
        <MetricCard label="Reserve Threshold" value={data.reserveThreshold} />
        <MetricCard label="Distributed" value={data.distributed} />
        <MetricCard label="Wagered" value={data.wagered} />
        <MetricCard label="Won by Players" value={data.won} />
        <MetricCard label="Lost by Players" value={data.lost} />
        <MetricCard
          label="Net Movement"
          value={data.netMovement >= 0 ? `+${data.netMovement.toLocaleString('en-US')}` : data.netMovement.toLocaleString('en-US')}
        />
      </div>

      {/* Per-game split */}
      <div className="rounded-xl border border-white/10 bg-white/5 p-6">
        <h2 className="text-sm font-semibold text-white/60 uppercase tracking-wider mb-4">
          Per-Game Wager / Payout Split
        </h2>
        {data.perGameSplit.length === 0 ? (
          <p className="text-white/40 text-sm">No game activity recorded.</p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-white/10 text-xs text-white/40 uppercase">
                <th className="text-left pb-2">Game</th>
                <th className="text-right pb-2">Wagered</th>
                <th className="text-right pb-2">Paid Out</th>
                <th className="text-right pb-2">Open Payout Exposure</th>
                <th className="text-right pb-2">House Edge</th>
              </tr>
            </thead>
            <tbody>
              {data.perGameSplit.map((g) => (
                <tr key={g.gameSlug} className="border-b border-white/5">
                  <td className="py-2 font-medium text-white capitalize">{g.gameSlug}</td>
                  <td className="py-2 text-right text-white/70">{g.wager.toLocaleString('en-US')}</td>
                  <td className="py-2 text-right text-white/70">{g.payout.toLocaleString('en-US')}</td>
                  <td className="py-2 text-right text-white/70">
                    {(data.exposureByGame?.[g.gameSlug] ?? 0).toLocaleString('en-US')}
                  </td>
                  <td className="py-2 text-right" style={{ color: '#10b981' }}>
                    {g.wager > 0 ? (((g.wager - g.payout) / g.wager) * 100).toFixed(1) + '%' : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Per-type totals */}
      <div className="rounded-xl border border-white/10 bg-white/5 p-6">
        <h2 className="text-sm font-semibold text-white/60 uppercase tracking-wider mb-4">
          Transaction Type Totals
        </h2>
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-white/10 text-xs text-white/40 uppercase">
              <th className="text-left pb-2">Type</th>
              <th className="text-right pb-2">Total</th>
              <th className="text-right pb-2">Count</th>
            </tr>
          </thead>
          <tbody>
            {data.perTypeTotals.map((t) => (
              <tr key={t.type} className="border-b border-white/5">
                <td className="py-2 text-white/80">{t.type}</td>
                <td className="py-2 text-right text-white/70">{t.total.toLocaleString('en-US')}</td>
                <td className="py-2 text-right text-white/50">{t.count}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Top 10 balances */}
      <div className="rounded-xl border border-white/10 bg-white/5 p-6">
        <h2 className="text-sm font-semibold text-white/60 uppercase tracking-wider mb-4">
          Top 10 Player Balances
        </h2>
        <ol className="space-y-2">
          {data.topPlayerBalances.map((p, i) => (
            <li key={p.userId} className="flex items-center justify-between text-sm">
              <span className="text-white/40 w-6">{i + 1}.</span>
              <span className="flex-1 font-medium text-white">{p.username}</span>
              <span className="font-bold" style={{ color: '#c9a84c' }}>
                {p.balance.toLocaleString('en-US')}
              </span>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
