'use client';

import { useCallback, useEffect, useState } from 'react';

import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';

interface RaceState {
  enabled: boolean;
  acceptingBets: boolean;
  race: null | {
    id: string;
    status: string;
    bettingEndsAt: string;
    raceEndsAt: string;
    horses: Array<{ id: string; name: string; weight: number }>;
    poolTotals: Record<string, number>;
    commissionRate: number;
    seedHash: string;
  };
}

export default function HorseRacingAdminPage() {
  const [state, setState] = useState<RaceState | null>(null);
  const [reason, setReason] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const refresh = useCallback(async () => {
    try {
      const response = await fetch('/api/admin/games/horse-racing/state', { cache: 'no-store' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message ?? 'Race state is unavailable.');
      setState(data as RaceState);
      setError('');
    } catch (err) { setError(err instanceof Error ? err.message : 'Race state is unavailable.'); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);

  async function cancelRace() {
    if (!state?.race || reason.trim().length < 8) return;
    setSaving(true); setError(''); setNotice('');
    try {
      const response = await fetch(`/api/admin/games/horse-racing/${state.race.id}/cancel`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message ?? 'Race cancellation was rejected.');
      setNotice('Race cancelled. All accepted stakes were returned and the action was audited.');
      setReason('');
      await refresh();
    } catch (err) { setError(err instanceof Error ? err.message : 'Race cancellation was rejected.'); }
    finally { setSaving(false); }
  }

  const race = state?.race;
  const pool = Object.values(race?.poolTotals ?? {}).reduce((sum, value) => sum + value, 0);
  return (
    <div className="space-y-6">
      <div><p className="text-xs font-semibold uppercase tracking-[0.24em] text-[color:var(--accent)]">Casino operations</p><h1 className="mt-2 text-3xl font-extrabold text-[color:var(--text)]">Horse racing control</h1><p className="mt-2 text-sm text-[color:var(--text-muted)]">Review the active pool and published field. A race can only be cancelled before the betting window closes.</p></div>
      {error && <div role="alert" className="rounded-xl border border-[rgb(var(--danger-rgb)/0.35)] bg-[rgb(var(--danger-rgb)/0.08)] px-4 py-3 text-sm text-[color:var(--danger)]">{error}</div>}
      {notice && <div role="status" className="rounded-xl border border-[rgb(var(--success-rgb)/0.35)] bg-[rgb(var(--success-rgb)/0.08)] px-4 py-3 text-sm text-[color:var(--success)]">{notice}</div>}
      {loading ? <p className="text-sm text-[color:var(--text-muted)]">Loading race…</p> : !race ? <Card className="p-6 text-sm text-[color:var(--text-muted)]">Horse racing is disabled or there is no active race.</Card> : <Card className="space-y-5 p-5">
        <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="font-mono text-[10px] text-[color:var(--text-muted)]">{race.id}</p><h2 className="mt-1 text-xl font-bold text-[color:var(--text)]">Current race</h2></div><Badge variant={race.status === 'BETTING' ? 'success' : 'gold'}>{race.status}</Badge></div>
        <div className="grid gap-3 sm:grid-cols-3"><div className="rounded-xl border border-[color:var(--border)] p-3"><p className="text-[9px] uppercase tracking-wider text-[color:var(--text-muted)]">Total pool</p><p className="mt-1 text-lg font-bold tabular-nums text-[color:var(--text)]">{pool.toLocaleString('en-US')} gold</p></div><div className="rounded-xl border border-[color:var(--border)] p-3"><p className="text-[9px] uppercase tracking-wider text-[color:var(--text-muted)]">Commission</p><p className="mt-1 text-lg font-bold text-[color:var(--text)]">{(race.commissionRate * 100).toFixed(1)}%</p></div><div className="rounded-xl border border-[color:var(--border)] p-3"><p className="text-[9px] uppercase tracking-wider text-[color:var(--text-muted)]">Betting closes</p><p className="mt-1 text-sm font-semibold text-[color:var(--text)]">{new Date(race.bettingEndsAt).toLocaleString()}</p></div></div>
        <div><p className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-[color:var(--text-muted)]">Published weights</p><div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{race.horses.map((horse) => <div key={horse.id} className="flex justify-between rounded-lg bg-[rgb(var(--surface-rgb)/0.45)] px-3 py-2 text-xs"><span className="text-[color:var(--text)]">{horse.name}</span><span className="font-bold tabular-nums text-[color:var(--accent)]">{horse.weight}</span></div>)}</div></div>
        <p className="break-all font-mono text-[9px] text-[color:var(--text-muted)]">SHA-256 commitment: {race.seedHash}</p>
        {race.status === 'BETTING' && <div className="space-y-3 border-t border-[color:var(--border)] pt-4"><label className="block"><span className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-[color:var(--text-muted)]">Required cancellation reason</span><textarea value={reason} onChange={(event) => setReason(event.target.value)} minLength={8} maxLength={500} rows={2} className="w-full rounded-xl border border-[color:var(--border)] bg-[color:var(--bg-secondary)] px-3 py-2 text-sm text-[color:var(--text)] outline-none focus:border-[color:var(--accent)]" placeholder="Explain why this race must be cancelled."/></label><Button variant="danger" loading={saving} disabled={reason.trim().length < 8} onClick={cancelRace}>Cancel race & refund wagers</Button></div>}
      </Card>}
    </div>
  );
}
