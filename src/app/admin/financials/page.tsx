'use client';

import { useEffect, useState } from 'react';

import { Card } from '@/components/ui/Card';
import { Stat } from '@/components/ui/Stat';
import {
  Coins,
  DollarSign,
  Gift,
  TrendingDown,
  TrendingUp,
  Zap,
} from '@/components/ui/Icons';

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

export default function FinancialsPage() {
  const [data, setData] = useState<FinancialData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch('/api/admin/financials')
      .then((r) => r.json())
      .then(setData)
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <p className="text-[color:var(--text-muted)]">Loading…</p>;
  if (!data) return <p className="text-[color:var(--danger)]">Failed to load financials.</p>;

  return (
    <div className="space-y-8">
      <h1 className="text-3xl font-bold tracking-widest text-[color:var(--accent)]">FINANCIALS</h1>

      {data.reserveWarning && (
        <div className="rounded-xl border border-[rgb(var(--warning-rgb)/0.5)] bg-[rgb(var(--warning-rgb)/0.12)] p-4 text-sm font-semibold text-[color:var(--warning)]">
          Reserve warning: the casino bankroll ({data.bankroll.toLocaleString('en-US')}) has fallen
          below the configured reserve threshold ({data.reserveThreshold.toLocaleString('en-US')}).
        </div>
      )}

      <div className="grid grid-cols-2 gap-4 md:grid-cols-3">
        <Stat icon={<Coins size={18} />} label="Casino Bankroll" value={data.bankroll.toLocaleString('en-US')} />
        <Stat icon={<Zap size={18} />} label="Outstanding Exposure" value={data.outstandingExposure.toLocaleString('en-US')} />
        <Stat icon={<DollarSign size={18} />} label="Reserve Threshold" value={data.reserveThreshold.toLocaleString('en-US')} />
        <Stat icon={<Gift size={18} />} label="Distributed" value={data.distributed.toLocaleString('en-US')} />
        <Stat icon={<TrendingUp size={18} />} label="Wagered" value={data.wagered.toLocaleString('en-US')} />
        <Stat icon={<TrendingDown size={18} />} label="Won by Players" value={data.won.toLocaleString('en-US')} />
        <Stat icon={<TrendingUp size={18} />} label="Lost by Players" value={data.lost.toLocaleString('en-US')} />
        <Stat
          icon={data.netMovement >= 0 ? <TrendingUp size={18} /> : <TrendingDown size={18} />}
          label="Net Movement"
          value={
            data.netMovement >= 0
              ? `+${data.netMovement.toLocaleString('en-US')}`
              : data.netMovement.toLocaleString('en-US')
          }
        />
      </div>

      {/* Per-game split */}
      <Card className="p-6">
        <h2 className="mb-4 text-sm font-semibold uppercase tracking-wider text-[color:var(--text-muted)]">
          Per-Game Wager / Payout Split
        </h2>
        {data.perGameSplit.length === 0 ? (
          <p className="text-sm text-[color:var(--text-muted)]">No game activity recorded.</p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[color:var(--border)] text-xs uppercase text-[color:var(--text-muted)]">
                <th className="pb-2 text-left">Game</th>
                <th className="pb-2 text-right">Wagered</th>
                <th className="pb-2 text-right">Paid Out</th>
                <th className="pb-2 text-right">Open Payout Exposure</th>
                <th className="pb-2 text-right">House Edge</th>
              </tr>
            </thead>
            <tbody>
              {data.perGameSplit.map((g) => (
                <tr key={g.gameSlug} className="border-b border-[rgb(var(--border-rgb)/0.5)]">
                  <td className="py-2.5 font-medium capitalize text-[color:var(--text)]">{g.gameSlug}</td>
                  <td className="py-2.5 text-right tabular-nums text-[color:var(--text-muted)]">{g.wager.toLocaleString('en-US')}</td>
                  <td className="py-2.5 text-right tabular-nums text-[color:var(--text-muted)]">{g.payout.toLocaleString('en-US')}</td>
                  <td className="py-2.5 text-right tabular-nums text-[color:var(--text-muted)]">
                    {(data.exposureByGame?.[g.gameSlug] ?? 0).toLocaleString('en-US')}
                  </td>
                  <td className="py-2.5 text-right tabular-nums text-[color:var(--success)]">
                    {g.wager > 0 ? (((g.wager - g.payout) / g.wager) * 100).toFixed(1) + '%' : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      {/* Per-type totals */}
      <Card className="p-6">
        <h2 className="mb-4 text-sm font-semibold uppercase tracking-wider text-[color:var(--text-muted)]">
          Transaction Type Totals
        </h2>
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-[color:var(--border)] text-xs uppercase text-[color:var(--text-muted)]">
              <th className="pb-2 text-left">Type</th>
              <th className="pb-2 text-right">Total</th>
              <th className="pb-2 text-right">Count</th>
            </tr>
          </thead>
          <tbody>
            {data.perTypeTotals.map((t) => (
              <tr key={t.type} className="border-b border-[rgb(var(--border-rgb)/0.5)]">
                <td className="py-2.5 text-[color:var(--text)]">{t.type}</td>
                <td className="py-2.5 text-right tabular-nums text-[color:var(--text-muted)]">{t.total.toLocaleString('en-US')}</td>
                <td className="py-2.5 text-right tabular-nums text-[color:var(--text-muted)]">{t.count}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>

      {/* Top 10 balances */}
      <Card className="p-6">
        <h2 className="mb-4 text-sm font-semibold uppercase tracking-wider text-[color:var(--text-muted)]">
          Top 10 Player Balances
        </h2>
        <ol className="space-y-2">
          {data.topPlayerBalances.map((p, i) => (
            <li key={p.userId} className="flex items-center justify-between text-sm">
              <span className="w-6 text-[color:var(--text-muted)]">{i + 1}.</span>
              <span className="flex-1 font-medium text-[color:var(--text)]">{p.username}</span>
              <span className="font-bold tabular-nums text-[color:var(--accent)]">
                {p.balance.toLocaleString('en-US')}
              </span>
            </li>
          ))}
        </ol>
      </Card>
    </div>
  );
}
