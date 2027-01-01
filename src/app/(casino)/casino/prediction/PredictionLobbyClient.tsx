'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import clsx from 'clsx';

import { Card } from '@/components/ui/Card';
import { ChevronRight, TrendingUp } from '@/components/ui/Icons';

interface MarketCardData {
  id: string;
  question: string;
  description: string;
  category: string;
  status: string;
  closesAt: string;
  collateral: number;
  volume: number;
  outcomes: Array<{ id: string; label: string; probability: number | null }>;
}

const CATEGORIES = ['ALL', 'POLITICS', 'MILITARY', 'ECONOMY', 'WORLD_EVENTS', 'COMMUNITY'];

export function PredictionLobbyClient() {
  const [markets, setMarkets] = useState<MarketCardData[]>([]);
  const [category, setCategory] = useState('ALL');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const response = await fetch('/api/games/prediction/markets', { cache: 'no-store' });
        const data = await response.json();
        if (!response.ok) throw new Error(data.message ?? 'Markets are temporarily unavailable.');
        if (!cancelled) { setMarkets(data.markets ?? []); setError(''); }
      } catch (err) { if (!cancelled) setError(err instanceof Error ? err.message : 'Markets are unavailable.'); }
      finally { if (!cancelled) setLoading(false); }
    };
    void load();
    const timer = window.setInterval(() => void load(), 15000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, []);

  const shown = markets.filter((market) => category === 'ALL' || market.category === category);
  return (
    <div className="space-y-6 sm:space-y-8">
      <section className="relative overflow-hidden rounded-3xl border border-[rgb(var(--accent-rgb)/0.24)] bg-[radial-gradient(ellipse_at_85%_0%,rgb(var(--accent-secondary-rgb)/0.2),transparent_38%),linear-gradient(135deg,rgb(var(--bg-secondary-rgb)/0.96),rgb(var(--bg-rgb)/0.9))] p-5 shadow-[0_24px_70px_rgb(0_0_0/0.2)] sm:p-8">
        <div className="pointer-events-none absolute -right-16 -top-20 h-72 w-72 rounded-full bg-[rgb(var(--accent-rgb)/0.09)] blur-3xl" />
        <div className="relative flex flex-wrap items-end justify-between gap-5"><div><p className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.28em] text-[color:var(--accent)]"><TrendingUp size={14}/> Parlamentum Exchange</p><h1 className="mt-2 text-3xl font-extrabold tracking-tight text-[color:var(--text)] sm:text-4xl">Trade what happens <span className="text-gradient-gold">next.</span></h1><p className="mt-2 max-w-2xl text-sm leading-relaxed text-[color:var(--text-muted)]">Fully collateralized event contracts on verifiable community outcomes. Prices are market-implied—not promises about real-world events.</p></div><div className="rounded-xl border border-[color:var(--border)] bg-black/20 px-4 py-3 text-right"><p className="text-[9px] uppercase tracking-[0.2em] text-[color:var(--text-muted)]">Trading fee</p><p className="mt-1 text-sm font-bold text-[color:var(--accent)]">1% · buyer side</p></div></div>
      </section>

      <div className="flex gap-2 overflow-x-auto pb-1">{CATEGORIES.map((item) => <button key={item} type="button" onClick={() => setCategory(item)} className={clsx('shrink-0 rounded-full border px-3.5 py-2 text-[10px] font-semibold uppercase tracking-[0.14em] transition', category === item ? 'border-[rgb(var(--accent-rgb)/0.4)] bg-[rgb(var(--accent-rgb)/0.12)] text-[color:var(--accent)]' : 'border-[color:var(--border)] text-[color:var(--text-muted)] hover:text-[color:var(--text)]')}>{item.replace('_', ' ')}</button>)}</div>

      {error && <div role="alert" className="rounded-xl border border-[rgb(var(--danger-rgb)/0.35)] bg-[rgb(var(--danger-rgb)/0.08)] px-4 py-3 text-sm text-[color:var(--danger)]">{error}</div>}
      {loading ? <p className="text-sm text-[color:var(--text-muted)]">Loading live markets…</p> : shown.length === 0 ? <Card className="p-8 text-center"><p className="text-sm font-semibold text-[color:var(--text)]">No markets in this category yet.</p><p className="mt-1 text-xs text-[color:var(--text-muted)]">New events are published after their resolution criteria are reviewed.</p></Card> :
        <div className="grid gap-4 lg:grid-cols-2">{shown.map((market) => <Link key={market.id} href={`/casino/prediction/${market.id}`} className="group block"><Card className="relative h-full overflow-hidden p-0 transition hover:-translate-y-0.5 hover:border-[rgb(var(--accent-rgb)/0.38)]"><div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[rgb(var(--accent-rgb)/0.55)] to-transparent opacity-0 transition group-hover:opacity-100"/><div className="p-4 sm:p-5"><div className="flex items-start justify-between gap-4"><div className="min-w-0"><p className="text-[9px] font-semibold uppercase tracking-[0.22em] text-[color:var(--accent)]">{market.category.replace('_', ' ')}</p><h2 className="mt-2 text-base font-bold leading-snug text-[color:var(--text)] sm:text-lg">{market.question}</h2></div><ChevronRight size={17} className="mt-1 shrink-0 text-[color:var(--text-muted)] transition group-hover:translate-x-1 group-hover:text-[color:var(--accent)]"/></div><p className="mt-2 line-clamp-2 text-xs leading-relaxed text-[color:var(--text-muted)]">{market.description}</p><div className="mt-4 grid gap-2 sm:grid-cols-2">{market.outcomes.slice(0, 4).map((outcome) => <div key={outcome.id} className="flex items-center justify-between gap-2 rounded-xl border border-[color:var(--border)] bg-[rgb(var(--surface-rgb)/0.42)] px-3 py-2.5"><span className="min-w-0 truncate text-xs font-medium text-[color:var(--text)]">{outcome.label}</span><span className="shrink-0 text-sm font-bold tabular-nums text-[color:var(--accent)]">{outcome.probability === null ? '—' : `${Math.round(outcome.probability * 100)}%`}</span></div>)}</div><div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[color:var(--border)] pt-3 text-[10px] text-[color:var(--text-muted)]"><span>{market.status === 'OPEN' ? 'Closes' : market.status.toLowerCase()} · {new Date(market.closesAt).toLocaleDateString()}</span><span>Volume {market.volume.toLocaleString('en-US')} gold</span></div></div></Card></Link>)}</div>
      }
      <p className="text-center text-[10px] font-medium uppercase tracking-[0.18em] text-[color:var(--text-muted)]">Virtual credits only · Prices reflect actual order-book activity</p>
    </div>
  );
}
