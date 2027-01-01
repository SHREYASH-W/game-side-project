'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import clsx from 'clsx';

import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { ChevronRight, TrendingUp } from '@/components/ui/Icons';
import { formatCountdown, useNow } from '@/components/games/prediction/PredictionCountdown';
import { useAudio } from '@/components/audio/AudioProvider';

interface PredictionEventCard {
  id: string;
  title: string;
  description: string;
  category: string;
  status: string;
  opensAt: string;
  closesAt: string;
  resolutionDeadline: string;
  commissionRate: number;
  minBet: number;
  maxBet: number;
  pools: { yes: number; no: number; total: number; betCount: number };
  multipliers: { yes: number | null; no: number | null };
  winningSide: string | null;
  settlement: {
    outcome: string;
    refunded: boolean;
    totalPool: number;
    houseFee: number;
    paidOutTotal: number;
    refundedTotal: number;
  } | null;
}

interface HistoryBet {
  id: string;
  eventId: string;
  side: string;
  amount: number;
  status: string;
  payout: number;
  createdAt: string;
  settledAt: string | null;
  eventTitle: string;
  eventCategory: string;
  eventStatus: string;
  winningSide: string | null;
}

interface HistoryResponse {
  balance: number;
  bets: HistoryBet[];
  summary: {
    activeStake: number;
    totalStaked: number;
    totalPayout: number;
    totalRefunded: number;
    settledCount: number;
    lostCount: number;
    activeCount: number;
  };
}

type HistoryFilter = 'ALL' | 'ACTIVE' | 'SETTLED' | 'LOST';

const gold = (n: number) => Math.max(0, Math.floor(n)).toLocaleString('en-US');

const STATUS_OPTIONS = ['ALL', 'OPEN', 'PAUSED', 'CLOSED', 'RESOLVING', 'SETTLED', 'VOID'] as const;

function statusVariant(status: string): 'success' | 'warning' | 'danger' | 'info' | 'gold' {
  switch (status) {
    case 'OPEN':
      return 'success';
    case 'PAUSED':
      return 'warning';
    case 'VOID':
      return 'danger';
    case 'CLOSED':
      return 'info';
    default:
      return 'gold';
  }
}

function formatMultiplier(value: number | null): string {
  if (value === null || !Number.isFinite(value) || value <= 0) return '—';
  return `${value.toFixed(2)}×`;
}

function LobbyEventCountdown({ event }: { event: PredictionEventCard }) {
  const now = useNow(1000);
  if (now === null) return <span suppressHydrationWarning>…</span>;
  if (event.status === 'OPEN') {
    const opensMs = new Date(event.opensAt).getTime();
    if (now < opensMs) {
      return (
        <span suppressHydrationWarning>
          Opens {new Date(event.opensAt).toLocaleString()} · in {formatCountdown(opensMs, now)}
        </span>
      );
    }
    const closesMs = new Date(event.closesAt).getTime();
    return (
      <span suppressHydrationWarning>
        {closesMs <= now ? 'Closing…' : `Closes in ${formatCountdown(closesMs, now)}`}
      </span>
    );
  }
  if (event.status === 'SETTLED' && event.settlement) {
    return (
      <span>
        {event.settlement.refunded
          ? 'No winners · all stakes refunded'
          : `${event.settlement.outcome} won${event.winningSide ? '' : ''} · settled`}
      </span>
    );
  }
  if (event.status === 'VOID') return <span>Void · all stakes refunded</span>;
  if (event.status === 'PAUSED') return <span>Paused by administration</span>;
  if (event.status === 'CLOSED' || event.status === 'RESOLVING') {
    return <span>Closed {new Date(event.closesAt).toLocaleDateString()} · awaiting resolution</span>;
  }
  return <span>{new Date(event.closesAt).toLocaleString()}</span>;
}

function historyMatches(bet: HistoryBet, filter: HistoryFilter): boolean {
  if (filter === 'ALL') return true;
  if (filter === 'ACTIVE') return bet.status === 'ACTIVE';
  if (filter === 'LOST') return bet.status === 'LOST';
  return bet.status === 'WON' || bet.status === 'VOID';
}

export function PredictionLobbyClient() {
  const { play: playAudio } = useAudio();
  const [events, setEvents] = useState<PredictionEventCard[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [defaultCommission, setDefaultCommission] = useState(0.04);
  const [isEnabled, setIsEnabled] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [category, setCategory] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<(typeof STATUS_OPTIONS)[number]>('ALL');
  const [history, setHistory] = useState<HistoryResponse | null>(null);
  const [historyFilter, setHistoryFilter] = useState<HistoryFilter>('ALL');
  const [historyError, setHistoryError] = useState('');

  const loadEvents = useCallback(async () => {
    try {
      const response = await fetch('/api/games/prediction/events', { cache: 'no-store' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message ?? 'Prediction events are temporarily unavailable.');
      setEvents(data.events ?? []);
      setCategories(data.config?.categories ?? []);
      setDefaultCommission(data.config?.commissionRate ?? 0.04);
      setIsEnabled(data.config?.isEnabled !== false);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Prediction events are unavailable.');
    } finally {
      setLoading(false);
    }
  }, []);

  const loadHistory = useCallback(async () => {
    try {
      const response = await fetch('/api/games/prediction/bets', { cache: 'no-store' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message ?? 'Bet history is temporarily unavailable.');
      setHistory(data as HistoryResponse);
      setHistoryError('');
    } catch (err) {
      setHistoryError(err instanceof Error ? err.message : 'Bet history is unavailable.');
    }
  }, []);

  useEffect(() => {
    void loadEvents();
    void loadHistory();
    const eventsTimer = window.setInterval(() => void loadEvents(), 10000);
    const historyTimer = window.setInterval(() => void loadHistory(), 15000);
    return () => {
      window.clearInterval(eventsTimer);
      window.clearInterval(historyTimer);
    };
  }, [loadEvents, loadHistory]);

  const categoryTabs = useMemo(() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const value of [...categories, ...events.map((event) => event.category)]) {
      const normalized = value.trim().toUpperCase();
      if (normalized && !seen.has(normalized)) {
        seen.add(normalized);
        list.push(normalized);
      }
    }
    return ['ALL', ...list];
  }, [categories, events]);

  const shown = events.filter((event) => {
    if (category !== 'ALL' && event.category !== category) return false;
    if (statusFilter !== 'ALL' && event.status !== statusFilter) return false;
    return true;
  });

  const filteredHistory = (history?.bets ?? []).filter((bet) => historyMatches(bet, historyFilter));

  return (
    <div className="space-y-6 sm:space-y-8">
      <section className="relative overflow-hidden rounded-3xl border border-[rgb(var(--accent-rgb)/0.24)] bg-[radial-gradient(ellipse_at_85%_0%,rgb(var(--accent-secondary-rgb)/0.2),transparent_38%),linear-gradient(135deg,rgb(var(--bg-secondary-rgb)/0.96),rgb(var(--bg-rgb)/0.9))] p-5 shadow-[0_24px_70px_rgb(0_0_0/0.2)] sm:p-8">
        <div className="pointer-events-none absolute -right-16 -top-20 h-72 w-72 rounded-full bg-[rgb(var(--accent-rgb)/0.09)] blur-3xl" />
        <div className="relative flex flex-wrap items-end justify-between gap-5">
          <div>
            <p className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.28em] text-[color:var(--accent)]">
              <TrendingUp size={14} /> Parlamentum Prediction
            </p>
            <h1 className="mt-2 text-3xl font-extrabold tracking-tight text-[color:var(--text)] sm:text-4xl">
              Predict YES or NO. <span className="text-gradient-gold">Share the pool.</span>
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[color:var(--text-muted)]">
              Every event has two outcomes: YES and NO. All stakes form one pool per event. When the event
              resolves, the winning side shares the pool after a disclosed house commission.
            </p>
          </div>
          <div className="rounded-xl border border-[color:var(--border)] bg-black/20 px-4 py-3 text-right">
            <p className="text-[9px] uppercase tracking-[0.2em] text-[color:var(--text-muted)]">House commission</p>
            <p className="mt-1 text-sm font-bold text-[color:var(--accent)]">
              {Number((defaultCommission * 100).toFixed(2))}% · disclosed per event
            </p>
          </div>
        </div>
      </section>

      {!isEnabled && (
        <div role="alert" className="rounded-xl border border-[rgb(var(--warning-rgb)/0.35)] bg-[rgb(var(--warning-rgb)/0.08)] px-4 py-3 text-sm text-[color:var(--warning)]">
          Prediction is currently disabled by the administration. Browsing remains available, but new bets are
          not accepted.
        </div>
      )}

      <div className="space-y-3">
        <div className="flex gap-2 overflow-x-auto pb-1">
          {categoryTabs.map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => {
                setCategory(item);
                playAudio('prediction', 'click');
              }}
              className={clsx(
                'shrink-0 rounded-full border px-3.5 py-2 text-[10px] font-semibold uppercase tracking-[0.14em] transition',
                category === item
                  ? 'border-[rgb(var(--accent-rgb)/0.4)] bg-[rgb(var(--accent-rgb)/0.12)] text-[color:var(--accent)]'
                  : 'border-[color:var(--border)] text-[color:var(--text-muted)] hover:text-[color:var(--text)]',
              )}
            >
              {item === 'ALL' ? 'All categories' : item}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[color:var(--text-muted)]">
            Status
          </span>
          {STATUS_OPTIONS.map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => {
                setStatusFilter(item);
                playAudio('prediction', 'click');
              }}
              className={clsx(
                'rounded-full border px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[0.12em] transition',
                statusFilter === item
                  ? 'border-[rgb(var(--accent-rgb)/0.4)] bg-[rgb(var(--accent-rgb)/0.12)] text-[color:var(--accent)]'
                  : 'border-[color:var(--border)] text-[color:var(--text-muted)] hover:text-[color:var(--text)]',
              )}
            >
              {item === 'ALL' ? 'All' : item}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-[rgb(var(--danger-rgb)/0.35)] bg-[rgb(var(--danger-rgb)/0.08)] px-4 py-3 text-sm text-[color:var(--danger)]">
          {error}
        </div>
      )}

      {loading ? (
        <p className="text-sm text-[color:var(--text-muted)]">Loading prediction events…</p>
      ) : shown.length === 0 ? (
        <Card className="p-8 text-center">
          <p className="text-sm font-semibold text-[color:var(--text)]">No prediction events match these filters.</p>
          <p className="mt-1 text-xs text-[color:var(--text-muted)]">
            New events are published by administrators after their YES/NO criteria are reviewed.
          </p>
        </Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {shown.map((event) => (
            <Link key={event.id} href={`/casino/prediction/${event.id}`} onClick={() => playAudio('prediction', 'click')} className="group block">
              <Card className="relative h-full overflow-hidden p-0 transition hover:-translate-y-0.5 hover:border-[rgb(var(--accent-rgb)/0.38)]">
                <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-[rgb(var(--accent-rgb)/0.55)] to-transparent opacity-0 transition group-hover:opacity-100" />
                <div className="p-4 sm:p-5">
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-[9px] font-semibold uppercase tracking-[0.22em] text-[color:var(--accent)]">
                        {event.category}
                      </p>
                      <h2 className="mt-2 text-base font-bold leading-snug text-[color:var(--text)] sm:text-lg">
                        {event.title}
                      </h2>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <Badge variant={statusVariant(event.status)}>{event.status}</Badge>
                      <ChevronRight
                        size={17}
                        className="text-[color:var(--text-muted)] transition group-hover:translate-x-1 group-hover:text-[color:var(--accent)]"
                      />
                    </div>
                  </div>
                  <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-[color:var(--text-muted)]">
                    {event.description}
                  </p>

                  <div className="mt-4 grid grid-cols-2 gap-2">
                    <div className="rounded-xl border border-[rgb(var(--success-rgb)/0.28)] bg-[rgb(var(--success-rgb)/0.06)] px-3 py-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[color:var(--success)]">YES</span>
                        <span className="text-sm font-extrabold tabular-nums text-[color:var(--success)]">
                          {formatMultiplier(event.multipliers.yes)}
                        </span>
                      </div>
                      <p className="mt-1 text-[10px] tabular-nums text-[color:var(--text-muted)]">
                        Pool {gold(event.pools.yes)} gold
                      </p>
                    </div>
                    <div className="rounded-xl border border-[rgb(var(--danger-rgb)/0.28)] bg-[rgb(var(--danger-rgb)/0.06)] px-3 py-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[color:var(--danger)]">NO</span>
                        <span className="text-sm font-extrabold tabular-nums text-[color:var(--danger)]">
                          {formatMultiplier(event.multipliers.no)}
                        </span>
                      </div>
                      <p className="mt-1 text-[10px] tabular-nums text-[color:var(--text-muted)]">
                        Pool {gold(event.pools.no)} gold
                      </p>
                    </div>
                  </div>

                  <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[color:var(--border)] pt-3 text-[10px] text-[color:var(--text-muted)]">
                    <span className="inline-flex items-center gap-2">
                      <span>Total pool {gold(event.pools.total)} gold</span>
                      <span aria-hidden>·</span>
                      <span>Commission {Number((event.commissionRate * 100).toFixed(2))}%</span>
                    </span>
                    <LobbyEventCountdown event={event} />
                  </div>
                </div>
              </Card>
            </Link>
          ))}
        </div>
      )}

      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-[color:var(--accent)]">
              Your prediction record
            </p>
            <h2 className="mt-1 text-xl font-bold text-[color:var(--text)]">My bets</h2>
          </div>
          {history && (
            <div className="flex flex-wrap gap-2 text-[10px] text-[color:var(--text-muted)]">
              <span className="rounded-lg border border-[color:var(--border)] px-2.5 py-1.5">
                Active stake <strong className="text-[color:var(--text)]">{gold(history.summary.activeStake)}</strong> gold
              </span>
              <span className="rounded-lg border border-[color:var(--border)] px-2.5 py-1.5">
                Total staked <strong className="text-[color:var(--text)]">{gold(history.summary.totalStaked)}</strong> gold
              </span>
              <span className="rounded-lg border border-[color:var(--border)] px-2.5 py-1.5">
                Total won <strong className="text-[color:var(--text)]">{gold(history.summary.totalPayout)}</strong> gold
              </span>
              {(history.summary.totalRefunded ?? 0) > 0 && (
                <span className="rounded-lg border border-[color:var(--border)] px-2.5 py-1.5">
                  Refunded <strong className="text-[color:var(--text)]">{gold(history.summary.totalRefunded)}</strong> gold
                </span>
              )}
            </div>
          )}
        </div>

        {historyError && (
          <div role="alert" className="rounded-xl border border-[rgb(var(--danger-rgb)/0.35)] bg-[rgb(var(--danger-rgb)/0.08)] px-4 py-3 text-sm text-[color:var(--danger)]">
            {historyError}
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          {(
            [
              ['ALL', 'All bets', history?.bets.length ?? 0],
              ['ACTIVE', 'Active', history?.summary.activeCount ?? 0],
              ['SETTLED', 'Settled', history?.summary.settledCount ?? 0],
              ['LOST', 'Lost', history?.summary.lostCount ?? 0],
            ] as Array<[HistoryFilter, string, number]>
          ).map(([value, label, count]) => (
            <button
              key={value}
              type="button"
              onClick={() => setHistoryFilter(value)}
              className={clsx(
                'rounded-full border px-3.5 py-2 text-[10px] font-semibold uppercase tracking-[0.12em] transition',
                historyFilter === value
                  ? 'border-[rgb(var(--accent-rgb)/0.4)] bg-[rgb(var(--accent-rgb)/0.12)] text-[color:var(--accent)]'
                  : 'border-[color:var(--border)] text-[color:var(--text-muted)] hover:text-[color:var(--text)]',
              )}
            >
              {label} · {count}
            </button>
          ))}
        </div>

        <Card className="overflow-hidden p-0">
          {filteredHistory.length === 0 ? (
            <p className="p-6 text-sm text-[color:var(--text-muted)]">
              {history ? 'No bets in this view yet.' : 'Loading your bets…'}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-left text-xs">
                <thead className="bg-[rgb(var(--surface-rgb)/0.4)] text-[10px] uppercase tracking-wider text-[color:var(--text-muted)]">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Event</th>
                    <th className="px-4 py-3 font-semibold">Pick</th>
                    <th className="px-4 py-3 text-right font-semibold">Stake</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                    <th className="px-4 py-3 text-right font-semibold">Payout</th>
                    <th className="px-4 py-3 font-semibold">Date</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredHistory.map((bet) => (
                    <tr key={bet.id} className="border-t border-[color:var(--border)]">
                      <td className="px-4 py-3">
                        <Link
                          href={`/casino/prediction/${bet.eventId}`}
                          className="font-semibold text-[color:var(--text)] hover:text-[color:var(--accent)]"
                        >
                          {bet.eventTitle}
                        </Link>
                        <p className="mt-0.5 text-[10px] uppercase tracking-wider text-[color:var(--text-muted)]">
                          {bet.eventCategory} · event {bet.eventStatus}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <Badge variant={bet.side === 'YES' ? 'success' : 'danger'}>{bet.side}</Badge>
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums text-[color:var(--text)]">
                        {gold(bet.amount)} gold
                      </td>
                      <td className="px-4 py-3">
                        <Badge
                          variant={
                            bet.status === 'WON'
                              ? 'success'
                              : bet.status === 'LOST'
                                ? 'danger'
                                : bet.status === 'ACTIVE'
                                  ? 'info'
                                  : 'gold'
                          }
                        >
                          {bet.status}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-right tabular-nums font-semibold text-[color:var(--accent)]">
                        {bet.status === 'ACTIVE'
                          ? '—'
                          : bet.status === 'VOID'
                            ? `${gold(bet.payout)} gold refund`
                            : `${gold(bet.payout)} gold`}
                      </td>
                      <td className="px-4 py-3 text-[color:var(--text-muted)]">
                        {new Date(bet.createdAt).toLocaleString()}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </section>

      <p className="text-center text-[10px] font-medium uppercase tracking-[0.18em] text-[color:var(--text-muted)]">
        Pari-mutuel pools · Virtual gold only · House commission is disclosed before every bet
      </p>
    </div>
  );
}
