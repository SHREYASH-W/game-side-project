'use client';

import { useEffect, useState } from 'react';

import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';

interface AdminMarket {
  id: string;
  question: string;
  description: string;
  category: string;
  status: string;
  resolutionSource: string;
  resolutionCriteria: string;
  resolutionEvidence: string | null;
  closesAt: string;
  resolutionDeadline: string;
  disputeEndsAt: string | null;
  disputeReason: string | null;
  resolverId: string | null;
  approvedById: string | null;
  outcomes: Array<{ id: string; label: string }>;
}

const fieldClass = 'w-full rounded-xl border border-[color:var(--border)] bg-[color:var(--surface)] px-3 py-2.5 text-sm text-[color:var(--text)] outline-none focus:border-[color:var(--accent)]';

export default function PredictionMarketsAdminPage() {
  const [markets, setMarkets] = useState<AdminMarket[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [form, setForm] = useState({
    question: '', description: '', category: 'COMMUNITY', resolutionSource: '', resolutionCriteria: '',
    closesAt: '', resolutionDeadline: '', outcomes: '',
  });
  const [resolution, setResolution] = useState<Record<string, string>>({});
  const [evidence, setEvidence] = useState<Record<string, string>>({});
  const [dispute, setDispute] = useState<Record<string, string>>({});

  async function load() {
    setLoading(true);
    try {
      const response = await fetch('/api/admin/prediction/markets', { cache: 'no-store' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message ?? 'Could not load markets.');
      setMarkets(data.markets ?? []);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load markets.');
    } finally { setLoading(false); }
  }

  useEffect(() => { void load(); }, []);

  async function createMarket(event: React.FormEvent) {
    event.preventDefault();
    setSaving(true); setError(''); setMessage('');
    try {
      const response = await fetch('/api/admin/prediction/markets', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...form,
          closesAt: new Date(form.closesAt).toISOString(),
          resolutionDeadline: new Date(form.resolutionDeadline).toISOString(),
          outcomes: form.outcomes.split('\n').map((line) => line.trim()).filter(Boolean),
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message ?? 'Market could not be created.');
      setMessage('Draft market created. Review it, then publish to open trading.');
      setForm({ question: '', description: '', category: 'COMMUNITY', resolutionSource: '', resolutionCriteria: '', closesAt: '', resolutionDeadline: '', outcomes: '' });
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'Market could not be created.'); }
    finally { setSaving(false); }
  }

  async function act(marketId: string, action: string, extra: Record<string, unknown> = {}) {
    setSaving(true); setError(''); setMessage('');
    try {
      const response = await fetch(`/api/admin/prediction/markets/${marketId}`, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, ...extra }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message ?? 'Market action was rejected.');
      setMessage(`Market updated: ${data.market.status}.`);
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'Market action was rejected.'); }
    finally { setSaving(false); }
  }

  return (
    <div className="space-y-6">
      <div><p className="text-xs font-semibold uppercase tracking-[0.25em] text-[color:var(--accent)]">Parlamentum World</p><h1 className="mt-2 text-3xl font-extrabold tracking-tight text-[color:var(--text)]">Prediction markets</h1><p className="mt-2 max-w-3xl text-sm text-[color:var(--text-muted)]">Publish objectively resolvable questions. Trading uses fully collateralized complete sets and a price-time priority order book.</p></div>
      {error && <div role="alert" className="rounded-xl border border-[rgb(var(--danger-rgb)/0.35)] bg-[rgb(var(--danger-rgb)/0.08)] px-4 py-3 text-sm text-[color:var(--danger)]">{error}</div>}
      {message && <div role="status" className="rounded-xl border border-[rgb(var(--success-rgb)/0.35)] bg-[rgb(var(--success-rgb)/0.08)] px-4 py-3 text-sm text-[color:var(--success)]">{message}</div>}

      <Card className="p-5 sm:p-6"><h2 className="mb-4 text-lg font-bold text-[color:var(--text)]">Create a draft market</h2>
        <form onSubmit={createMarket} className="grid gap-4 lg:grid-cols-2">
          <div className="space-y-4">
            <Input label="Question" name="question" value={form.question} onChange={(e) => setForm({ ...form, question: e.target.value })} required maxLength={240} placeholder="Will the next council proposal pass?" />
            <label className="block"><span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-[color:var(--text-muted)]">Description</span><textarea className={fieldClass} rows={3} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} required minLength={12} maxLength={2000} /></label>
            <label className="block"><span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-[color:var(--text-muted)]">Category</span><select className={fieldClass} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>{['POLITICS', 'MILITARY', 'ECONOMY', 'WORLD_EVENTS', 'COMMUNITY'].map((value) => <option key={value}>{value}</option>)}</select></label>
            <label className="block"><span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-[color:var(--text-muted)]">Outcomes · one per line</span><textarea className={fieldClass} rows={4} value={form.outcomes} onChange={(e) => setForm({ ...form, outcomes: e.target.value })} required placeholder={'Yes\nNo'} /></label>
          </div>
          <div className="space-y-4">
            <Input label="Official resolution source" name="resolutionSource" value={form.resolutionSource} onChange={(e) => setForm({ ...form, resolutionSource: e.target.value })} required placeholder="Announcement link, API source, or record location" />
            <label className="block"><span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-[color:var(--text-muted)]">Resolution criteria</span><textarea className={fieldClass} rows={3} value={form.resolutionCriteria} onChange={(e) => setForm({ ...form, resolutionCriteria: e.target.value })} required minLength={12} placeholder="Define the exact condition that resolves each outcome." /></label>
            <div className="grid gap-3 sm:grid-cols-2"><Input label="Trading closes" name="closesAt" type="datetime-local" value={form.closesAt} onChange={(e) => setForm({ ...form, closesAt: e.target.value })} required /><Input label="Resolution deadline" name="resolutionDeadline" type="datetime-local" value={form.resolutionDeadline} onChange={(e) => setForm({ ...form, resolutionDeadline: e.target.value })} required /></div>
            <div className="rounded-xl border border-[color:var(--border)] bg-[rgb(var(--surface-rgb)/0.45)] p-3 text-xs leading-relaxed text-[color:var(--text-muted)]">Once published, question, outcomes, source, and criteria are locked. Resolution requires a separate administrator and a 24-hour dispute window.</div>
            <Button type="submit" loading={saving}>Create draft</Button>
          </div>
        </form>
      </Card>

      <section className="space-y-4"><div className="flex items-baseline justify-between"><h2 className="text-lg font-bold text-[color:var(--text)]">Market register</h2><button type="button" onClick={() => void load()} className="text-xs font-semibold text-[color:var(--accent)]">Refresh</button></div>
        {loading ? <p className="text-sm text-[color:var(--text-muted)]">Loading markets…</p> : markets.length === 0 ? <Card className="p-6 text-sm text-[color:var(--text-muted)]">No prediction markets yet.</Card> : markets.map((market) => {
          const resolving = market.status === 'RESOLVING' || market.status === 'DISPUTED';
          const canApprove = market.status === 'RESOLVING' && market.disputeEndsAt && new Date(market.disputeEndsAt).getTime() <= Date.now();
          return <Card key={market.id} className="space-y-4 p-4 sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[color:var(--accent)]">{market.category} · {market.id.slice(-8).toUpperCase()}</p><h3 className="mt-1 text-base font-bold text-[color:var(--text)]">{market.question}</h3></div><Badge variant={market.status === 'OPEN' ? 'success' : market.status === 'DISPUTED' ? 'danger' : market.status === 'DRAFT' ? 'warning' : 'gold'}>{market.status}</Badge></div>
            <div className="flex flex-wrap gap-2">{market.outcomes.map((outcome) => <span key={outcome.id} className="rounded-lg border border-[color:var(--border)] px-2.5 py-1 text-xs text-[color:var(--text-muted)]">{outcome.label}</span>)}</div>
            {market.status === 'DRAFT' && <Button size="sm" loading={saving} onClick={() => void act(market.id, 'PUBLISH')}>Publish market</Button>}
            {market.status === 'CLOSED' && <div className="space-y-2"><textarea aria-label="Resolution evidence" value={evidence[market.id] ?? ''} onChange={(e) => setEvidence({ ...evidence, [market.id]: e.target.value })} placeholder="Link or summarize verifiable evidence for this resolution" className={fieldClass} rows={2}/><div className="flex flex-wrap items-center gap-2"><select aria-label="Winning outcome" value={resolution[market.id] ?? ''} onChange={(e) => setResolution({ ...resolution, [market.id]: e.target.value })} className={fieldClass + ' max-w-xs'}><option value="">Choose outcome to propose</option>{market.outcomes.map((outcome) => <option key={outcome.id} value={outcome.id}>{outcome.label}</option>)}</select><Button size="sm" loading={saving} disabled={!resolution[market.id] || (evidence[market.id] ?? '').trim().length < 8} onClick={() => void act(market.id, 'PROPOSE', { outcomeId: resolution[market.id], isVoid: false, evidence: evidence[market.id] })}>Propose result</Button><Button size="sm" variant="secondary" loading={saving} disabled={(evidence[market.id] ?? '').trim().length < 8} onClick={() => void act(market.id, 'PROPOSE', { isVoid: true, evidence: evidence[market.id] })}>Propose void</Button></div></div>}
            {resolving && <div className="space-y-2 rounded-xl border border-[color:var(--border)] p-3"><p className="text-xs text-[color:var(--text-muted)]">Dispute window ends: {market.disputeEndsAt ? new Date(market.disputeEndsAt).toLocaleString() : '—'}</p>{market.disputeReason && <p className="text-xs text-[color:var(--danger)]">Dispute: {market.disputeReason}</p>}<div className="flex flex-wrap items-center gap-2"><Button size="sm" loading={saving} disabled={!canApprove} onClick={() => void act(market.id, 'APPROVE')}>Approve & settle</Button>{market.status === 'RESOLVING' && <><input aria-label="Dispute reason" value={dispute[market.id] ?? ''} onChange={(e) => setDispute({ ...dispute, [market.id]: e.target.value })} placeholder="Reason for dispute" className={fieldClass + ' max-w-sm'} /><Button size="sm" variant="danger" loading={saving} disabled={(dispute[market.id] ?? '').trim().length < 10} onClick={() => void act(market.id, 'DISPUTE', { reason: dispute[market.id] })}>Open dispute</Button></>}</div></div>}
          </Card>;
        })}
      </section>
    </div>
  );
}
