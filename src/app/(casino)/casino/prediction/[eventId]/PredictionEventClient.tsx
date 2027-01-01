'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import clsx from 'clsx';

import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Modal } from '@/components/ui/Modal';
import { Coins, Lock, ShieldCheck } from '@/components/ui/Icons';
import { PredictionCountdown } from '@/components/games/prediction/PredictionCountdown';
import { useBalance } from '@/hooks/use-balance';
import { useAudio } from '@/components/audio/AudioProvider';
import { estimateStakePayout, formatCommissionPercent } from '@/lib/games/prediction';

type Side = 'YES' | 'NO';

interface EventState {
  event: {
    id: string;
    title: string;
    description: string;
    category: string;
    status: string;
    yesCriteria: string;
    noCriteria: string;
    resolutionSource: string;
    opensAt: string;
    closesAt: string;
    resolutionDeadline: string;
    commissionRate: number;
    minBet: number;
    maxBet: number;
    maxTotalStakePerUser: number | null;
    maxTotalPool: number | null;
    winningSide: string | null;
    resolutionNotes: string | null;
    voidReason: string | null;
    settledAt: string | null;
    isEnabled: boolean;
    pools: { yes: number; no: number; total: number; betCount: number };
    breakdown: { totalPool: number; houseFee: number; distributablePool: number; commissionRate: number };
    multipliers: { yes: number | null; no: number | null };
    settlement: {
      outcome: string;
      refunded: boolean;
      totalPool: number;
      houseFee: number;
      distributablePool: number;
      totalWinningStake: number;
      paidOutTotal: number;
      refundedTotal: number;
      notes: string | null;
      createdAt: string;
    } | null;
  };
  balance: number;
  positions: Array<{ side: Side; totalStaked: number; betCount: number; potentialPayout: number }>;
  settledPositions: Array<{ side: Side; totalStaked: number; totalPayout: number; betCount: number; status: string }>;
  bets: Array<{
    id: string;
    side: Side;
    amount: number;
    status: string;
    payout: number;
    createdAt: string;
    settledAt: string | null;
  }>;
  limits: {
    minBet: number;
    maxBet: number;
    maxTotalStakePerUser: number | null;
    maxTotalPool: number | null;
    remainingPerUser: number | null;
    remainingPool: number | null;
    userActiveStake: number;
  };
  config: { isEnabled: boolean; commissionRate: number; defaultMinBet: number; defaultMaxBet: number };
}

const gold = (n: number) => Math.max(0, Math.floor(n)).toLocaleString('en-US');
const fmtMult = (value: number | null) =>
  value === null || !Number.isFinite(value) || value <= 0 ? '—' : `${value.toFixed(2)}×`;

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

function betStatusVariant(status: string): 'success' | 'warning' | 'danger' | 'info' | 'gold' {
  switch (status) {
    case 'WON':
      return 'success';
    case 'LOST':
      return 'danger';
    case 'ACTIVE':
      return 'info';
    default:
      return 'gold';
  }
}

function EventPhase({ status, opensAt, closesAt, resolutionDeadline }: {
  status: string;
  opensAt: string;
  closesAt: string;
  resolutionDeadline: string;
}) {
  if (status === 'OPEN') {
    return (
      <span>
        Closes <PredictionCountdown target={closesAt} prefix="in" expiredLabel="any moment" className="font-semibold text-[color:var(--text)]" />
      </span>
    );
  }
  if (status === 'CLOSED' || status === 'RESOLVING') return <span>Betting closed · awaiting resolution</span>;
  if (status === 'PAUSED') return <span>Paused by administration</span>;
  if (status === 'SETTLED') return <span>Settled</span>;
  if (status === 'VOID') return <span>Voided</span>;
  return <span>Resolution deadline {new Date(resolutionDeadline).toLocaleString()}</span>;
}

export function PredictionEventClient({ eventId, initialBalance }: { eventId: string; initialBalance: number }) {
  const { balance, setBalance, refetch } = useBalance(initialBalance);
  const { play: playAudio } = useAudio();
  const prevStatusRef = useRef<string | null>(null);
  const [data, setData] = useState<EventState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [side, setSide] = useState<Side>('YES');
  const [amount, setAmount] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmKey, setConfirmKey] = useState('');
  const [now, setNow] = useState<number | null>(null);

  useEffect(() => {
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const refresh = useCallback(async () => {
    try {
      const response = await fetch(`/api/games/prediction/events/${eventId}`, { cache: 'no-store' });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message ?? 'Event is unavailable.');
      setData(result as EventState);
      if (typeof result.balance === 'number') setBalance(result.balance);
      setError('');
    } catch (err) {
      if (err instanceof Error) setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [eventId, setBalance]);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), 5000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  // Settlement cue when the event transitions to SETTLED or VOID.
  useEffect(() => {
    if (!data?.event) return;
    const key = `${data.event.id}:${data.event.status}`;
    const prev = prevStatusRef.current;
    if (prev && prev.startsWith(`${data.event.id}:`)) {
      const prevStatus = prev.slice(data.event.id.length + 1);
      if (prevStatus !== data.event.status) {
        if (data.event.status === 'SETTLED') {
          const won = data.settledPositions.some((position) => position.totalPayout > 0);
          playAudio('prediction', won ? 'win' : 'lose');
        } else if (data.event.status === 'VOID') {
          playAudio('prediction', 'push');
        }
      }
    }
    prevStatusRef.current = key;
  }, [data, playAudio]);

  const event = data?.event;
  const commissionRate = event?.commissionRate ?? 0.04;
  const opensMs = event ? new Date(event.opensAt).getTime() : 0;
  const closesMs = event ? new Date(event.closesAt).getTime() : 0;

  const statusReason = useMemo(() => {
    if (!data || !event) return '';
    if (!event.isEnabled || !data.config.isEnabled) return 'Prediction is currently disabled by the administration.';
    if (event.status === 'PAUSED') return 'This event is paused by the administration and not accepting bets.';
    if (event.status === 'CLOSED' || event.status === 'RESOLVING') return 'Betting is closed for this event.';
    if (event.status === 'SETTLED') return 'This event has been settled.';
    if (event.status === 'VOID') return 'This event was voided and all stakes were refunded.';
    if (event.status !== 'OPEN') return 'This event is not accepting bets.';
    if (now !== null && now < opensMs) return `Betting opens ${new Date(event.opensAt).toLocaleString()}.`;
    if (now !== null && now >= closesMs) return 'Betting has closed for this event.';
    if (data.limits.remainingPool === 0) return 'This event has reached its maximum total pool.';
    if (data.limits.remainingPerUser === 0) return 'You have reached the per-player stake limit for this event.';
    return '';
  }, [data, event, now, opensMs, closesMs]);

  const canBet = Boolean(data && event && !statusReason && event.isEnabled && data.config.isEnabled);

  const maxAllowed = useMemo(() => {
    if (!data) return 0;
    let max = Math.min(data.limits.maxBet, balance);
    if (data.limits.remainingPerUser !== null) max = Math.min(max, data.limits.remainingPerUser);
    if (data.limits.remainingPool !== null) max = Math.min(max, data.limits.remainingPool);
    return Math.max(0, Math.floor(max));
  }, [data, balance]);

  const parsedAmount = useMemo(() => {
    const trimmed = amount.trim();
    if (!/^\d+$/.test(trimmed)) return null;
    const value = Number(trimmed);
    if (!Number.isSafeInteger(value) || value <= 0) return null;
    return value;
  }, [amount]);

  const amountError = useMemo(() => {
    if (!data) return null;
    if (amount.trim() === '') return null;
    if (parsedAmount === null) return 'Enter a whole number of gold.';
    if (parsedAmount < data.limits.minBet) return `Minimum stake is ${gold(data.limits.minBet)} gold.`;
    if (parsedAmount > data.limits.maxBet) return `Maximum stake is ${gold(data.limits.maxBet)} gold.`;
    if (parsedAmount > balance) return 'Stake exceeds your available gold balance.';
    if (data.limits.remainingPerUser !== null && parsedAmount > data.limits.remainingPerUser) {
      return `Only ${gold(data.limits.remainingPerUser)} gold of your per-player limit remains.`;
    }
    if (data.limits.remainingPool !== null && parsedAmount > data.limits.remainingPool) {
      return `Only ${gold(data.limits.remainingPool)} gold of the event pool limit remains.`;
    }
    return null;
  }, [amount, parsedAmount, balance, data]);

  const estimate = useMemo(() => {
    if (!event || parsedAmount === null || parsedAmount <= 0) return null;
    const sidePool = side === 'YES' ? event.pools.yes : event.pools.no;
    const otherPool = side === 'YES' ? event.pools.no : event.pools.yes;
    try {
      return estimateStakePayout(
        { stake: parsedAmount, sidePool, otherPool, commissionRate: event.commissionRate },
        side,
      );
    } catch {
      return null;
    }
  }, [event, parsedAmount, side]);

  function openConfirm() {
    if (!data || !event || !canBet || parsedAmount === null || amountError) return;
    setConfirmKey(typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`);
    playAudio('prediction', 'click');
    setConfirmOpen(true);
  }

  async function confirmBet() {
    if (!data || !event || !parsedAmount || busy) return;
    setBusy(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch(`/api/games/prediction/events/${eventId}/bets`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          side,
          amount: parsedAmount,
          idempotencyKey: confirmKey || `${Date.now()}-${Math.random()}`,
        }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.message ?? 'Bet could not be placed.');
      if (typeof result.balance === 'number') setBalance(result.balance);
      playAudio('prediction', 'bet');
      setNotice(
        `Bet accepted: ${gold(parsedAmount)} gold on ${side}. Your position is now aggregated with any earlier ${side} stake on this event.`,
      );
      setConfirmOpen(false);
      setAmount('');
      await refresh();
    } catch (err) {
      playAudio('prediction', 'lose');
      setError(err instanceof Error ? err.message : 'Bet could not be placed.');
      void refetch();
    } finally {
      setBusy(false);
    }
  }

  function quickAmount(value: number) {
    setAmount(String(Math.max(1, Math.floor(value))));
  }

  if (loading && !data) {
    return (
      <div className="rounded-3xl border border-[color:var(--border)] bg-[color:var(--surface)] p-8 text-sm text-[color:var(--text-muted)]">
        Loading prediction event…
      </div>
    );
  }

  if (!data || !event) {
    return (
      <Card className="space-y-3 p-8">
        <p className="text-sm text-[color:var(--text-muted)]">{error || 'Event not found.'}</p>
        <Link href="/casino/prediction" className="text-xs font-semibold text-[color:var(--accent)]">
          ← Back to prediction lobby
        </Link>
      </Card>
    );
  }

  const activePositionForSide = data.positions.find((position) => position.side === side);

  return (
    <div className="space-y-5 sm:space-y-6">
      <section className="relative overflow-hidden rounded-3xl border border-[rgb(var(--accent-rgb)/0.24)] bg-[radial-gradient(ellipse_at_85%_0%,rgb(var(--accent-secondary-rgb)/0.16),transparent_35%),linear-gradient(135deg,rgb(var(--bg-secondary-rgb)/0.96),rgb(var(--bg-rgb)/0.9))] p-5 sm:p-7">
        <div className="flex flex-wrap items-start justify-between gap-5">
          <div className="min-w-0 flex-1">
            <Link
              href="/casino/prediction"
              className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[color:var(--text-muted)] hover:text-[color:var(--accent)]"
            >
              ← Prediction lobby
            </Link>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <p className="text-[10px] font-semibold uppercase tracking-[0.24em] text-[color:var(--accent)]">
                {event.category}
              </p>
              <Badge variant={statusVariant(event.status)}>{event.status}</Badge>
              {event.status === 'OPEN' && now !== null && now >= opensMs && now < closesMs && (
                <Badge variant="success">LIVE</Badge>
              )}
            </div>
            <h1 className="mt-2 max-w-4xl text-2xl font-extrabold leading-tight tracking-tight text-[color:var(--text)] sm:text-3xl">
              {event.title}
            </h1>
            <p className="mt-3 max-w-3xl text-sm leading-relaxed text-[color:var(--text-muted)]">{event.description}</p>
          </div>
          <div className="flex items-center gap-2 rounded-full border border-[rgb(var(--accent-rgb)/0.28)] bg-black/20 px-4 py-2.5">
            <Coins size={15} className="text-[color:var(--accent)]" />
            <span className="text-sm font-bold tabular-nums text-[color:var(--text)]">{gold(balance)} gold</span>
          </div>
        </div>

        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-[color:var(--border)] bg-black/15 p-3">
            <p className="text-[9px] uppercase tracking-[0.18em] text-[color:var(--text-muted)]">Betting opens</p>
            <p className="mt-1 text-xs font-semibold text-[color:var(--text)]">
              {new Date(event.opensAt).toLocaleString()}
            </p>
          </div>
          <div className="rounded-xl border border-[color:var(--border)] bg-black/15 p-3">
            <p className="text-[9px] uppercase tracking-[0.18em] text-[color:var(--text-muted)]">Betting closes</p>
            <p className="mt-1 text-xs font-semibold text-[color:var(--text)]">
              {new Date(event.closesAt).toLocaleString()}
            </p>
            <p className="mt-0.5 text-[10px] text-[color:var(--accent)]">
              <EventPhase
                status={event.status}
                opensAt={event.opensAt}
                closesAt={event.closesAt}
                resolutionDeadline={event.resolutionDeadline}
              />
            </p>
          </div>
          <div className="rounded-xl border border-[color:var(--border)] bg-black/15 p-3">
            <p className="text-[9px] uppercase tracking-[0.18em] text-[color:var(--text-muted)]">Resolution deadline</p>
            <p className="mt-1 text-xs font-semibold text-[color:var(--text)]">
              {new Date(event.resolutionDeadline).toLocaleString()}
            </p>
          </div>
          <div className="rounded-xl border border-[color:var(--border)] bg-black/15 p-3">
            <p className="text-[9px] uppercase tracking-[0.18em] text-[color:var(--text-muted)]">House commission</p>
            <p className="mt-1 text-xs font-semibold text-[color:var(--accent)]">
              {formatCommissionPercent(commissionRate)} of total pool
            </p>
            <p className="mt-0.5 text-[10px] text-[color:var(--text-muted)]">
              Only charged when winners are paid
            </p>
          </div>
        </div>
      </section>

      {error && (
        <div role="alert" className="rounded-xl border border-[rgb(var(--danger-rgb)/0.35)] bg-[rgb(var(--danger-rgb)/0.08)] px-4 py-3 text-sm text-[color:var(--danger)]">
          {error}
        </div>
      )}
      {notice && (
        <div role="status" className="rounded-xl border border-[rgb(var(--success-rgb)/0.35)] bg-[rgb(var(--success-rgb)/0.08)] px-4 py-3 text-sm text-[color:var(--success)]">
          {notice}
        </div>
      )}
      {statusReason && !error && (
        <div role="status" className="rounded-xl border border-[rgb(var(--info-rgb)/0.35)] bg-[rgb(var(--info-rgb)/0.08)] px-4 py-3 text-sm text-[color:var(--info)]">
          {statusReason}
        </div>
      )}

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.5fr)_minmax(20rem,0.9fr)]">
        <div className="space-y-4">
          <Card className="p-4 sm:p-5">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[color:var(--accent)]">
                  Pari-mutuel pools
                </p>
                <h2 className="mt-1 text-base font-bold text-[color:var(--text)]">
                  {gold(event.pools.total)} gold total pool
                </h2>
              </div>
              <span className="text-[10px] text-[color:var(--text-muted)]">
                {event.pools.betCount} accepted bet{event.pools.betCount === 1 ? '' : 's'}
              </span>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-2xl border border-[rgb(var(--success-rgb)/0.32)] bg-[rgb(var(--success-rgb)/0.06)] p-4">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-extrabold uppercase tracking-wide text-[color:var(--success)]">YES</span>
                  <span className="text-xl font-extrabold tabular-nums text-[color:var(--success)]">
                    {fmtMult(event.multipliers.yes)}
                  </span>
                </div>
                <p className="mt-2 text-xs tabular-nums text-[color:var(--text)]">
                  {gold(event.pools.yes)} gold staked
                </p>
                <p className="mt-1 text-[10px] text-[color:var(--text-muted)]">
                  Estimated gross return per 1 gold if YES wins (stake included).
                </p>
              </div>
              <div className="rounded-2xl border border-[rgb(var(--danger-rgb)/0.32)] bg-[rgb(var(--danger-rgb)/0.06)] p-4">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-extrabold uppercase tracking-wide text-[color:var(--danger)]">NO</span>
                  <span className="text-xl font-extrabold tabular-nums text-[color:var(--danger)]">
                    {fmtMult(event.multipliers.no)}
                  </span>
                </div>
                <p className="mt-2 text-xs tabular-nums text-[color:var(--text)]">
                  {gold(event.pools.no)} gold staked
                </p>
                <p className="mt-1 text-[10px] text-[color:var(--text-muted)]">
                  Estimated gross return per 1 gold if NO wins (stake included).
                </p>
              </div>
            </div>

            <div className="mt-4 grid gap-2 rounded-xl border border-[color:var(--border)] bg-[rgb(var(--surface-rgb)/0.35)] p-3 text-[11px] sm:grid-cols-3">
              <div>
                <p className="text-[9px] uppercase tracking-wider text-[color:var(--text-muted)]">Total pool</p>
                <p className="mt-0.5 font-bold tabular-nums text-[color:var(--text)]">
                  {gold(event.breakdown.totalPool)} gold
                </p>
              </div>
              <div>
                <p className="text-[9px] uppercase tracking-wider text-[color:var(--text-muted)]">
                  House fee · {formatCommissionPercent(commissionRate)}
                </p>
                <p className="mt-0.5 font-bold tabular-nums text-[color:var(--text)]">
                  {gold(event.breakdown.houseFee)} gold
                </p>
              </div>
              <div>
                <p className="text-[9px] uppercase tracking-wider text-[color:var(--text-muted)]">
                  Distributable to winners
                </p>
                <p className="mt-0.5 font-bold tabular-nums text-[color:var(--accent)]">
                  {gold(event.breakdown.distributablePool)} gold
                </p>
              </div>
            </div>

            <p className="mt-3 text-[10px] leading-relaxed text-[color:var(--text-muted)]">
              House fee = total pool × {formatCommissionPercent(commissionRate)} (rounded down to whole gold).
              Winners receive the distributable pool in proportion to their winning stake, rounded down with
              leftover gold distributed by largest remainder. Estimated multipliers update as new bets arrive.
              Voided events and events with no winning stakes refund every stake with zero commission.
            </p>

            {event.settlement && (
              <div className="mt-4 rounded-xl border border-[rgb(var(--accent-rgb)/0.3)] bg-[rgb(var(--accent-rgb)/0.06)] p-3.5 text-xs">
                <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[color:var(--accent)]">
                  Settlement result
                </p>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  <p>
                    <span className="text-[color:var(--text-muted)]">Outcome: </span>
                    <strong className="text-[color:var(--text)]">
                      {event.settlement.outcome === 'VOID' ? 'VOID — all stakes refunded' : event.settlement.outcome}
                    </strong>
                  </p>
                  <p>
                    <span className="text-[color:var(--text-muted)]">Total pool: </span>
                    <strong className="tabular-nums text-[color:var(--text)]">
                      {gold(event.settlement.totalPool)} gold
                    </strong>
                  </p>
                  <p>
                    <span className="text-[color:var(--text-muted)]">House commission: </span>
                    <strong className="tabular-nums text-[color:var(--text)]">
                      {gold(event.settlement.houseFee)} gold
                    </strong>
                  </p>
                  <p>
                    <span className="text-[color:var(--text-muted)]">Paid to winners: </span>
                    <strong className="tabular-nums text-[color:var(--text)]">
                      {gold(event.settlement.paidOutTotal)} gold
                    </strong>
                  </p>
                  {event.settlement.refundedTotal > 0 && (
                    <p className="sm:col-span-2">
                      <span className="text-[color:var(--text-muted)]">Refunded to players: </span>
                      <strong className="tabular-nums text-[color:var(--text)]">
                        {gold(event.settlement.refundedTotal)} gold
                      </strong>
                      {event.settlement.refunded && (
                        <span className="text-[color:var(--text-muted)]"> (no commission charged)</span>
                      )}
                    </p>
                  )}
                  {event.settlement.notes && (
                    <p className="sm:col-span-2 text-[color:var(--text-muted)]">
                      Notes: <span className="text-[color:var(--text)]">{event.settlement.notes}</span>
                    </p>
                  )}
                </div>
              </div>
            )}

            {event.status === 'VOID' && event.voidReason && !event.settlement && (
              <p className="mt-3 text-xs text-[color:var(--danger)]">Void reason: {event.voidReason}</p>
            )}
            {event.status === 'RESOLVING' && event.winningSide && (
              <div className="mt-4 rounded-xl border border-[rgb(var(--warning-rgb)/0.32)] bg-[rgb(var(--warning-rgb)/0.08)] p-3 text-xs text-[color:var(--warning)]">
                Resolution declared: <strong>{event.winningSide}</strong>. Payouts are finalized by the
                administration. {event.resolutionNotes ? `Notes: ${event.resolutionNotes}` : ''}
              </div>
            )}
          </Card>

          <Card className="p-4 sm:p-5">
            <div className="mb-3 flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-[color:var(--text)]">Your position in this event</h2>
              <span className="text-[10px] text-[color:var(--text-muted)]">
                One aggregated position per outcome
              </span>
            </div>
            {data.positions.length === 0 && data.settledPositions.length === 0 ? (
              <p className="text-xs text-[color:var(--text-muted)]">
                You have no position in this event yet. Pick YES or NO and place a bet.
              </p>
            ) : (
              <div className="space-y-3">
                {data.positions.map((position) => (
                  <div
                    key={`active-${position.side}`}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[color:var(--border)] px-3 py-2.5"
                  >
                    <div className="flex items-center gap-2">
                      <Badge variant={position.side === 'YES' ? 'success' : 'danger'}>{position.side}</Badge>
                      <span className="text-xs text-[color:var(--text)]">
                        {gold(position.totalStaked)} gold staked · {position.betCount} bet
                        {position.betCount === 1 ? '' : 's'}
                      </span>
                    </div>
                    <span className="text-xs font-bold tabular-nums text-[color:var(--accent)]">
                      Est. payout if {position.side} wins: {gold(position.potentialPayout)} gold
                    </span>
                  </div>
                ))}
                {data.settledPositions.map((position) => (
                  <div
                    key={`settled-${position.side}`}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[color:var(--border)] bg-[rgb(var(--surface-rgb)/0.35)] px-3 py-2.5"
                  >
                    <div className="flex items-center gap-2">
                      <Badge variant={position.side === 'YES' ? 'success' : 'danger'}>{position.side}</Badge>
                      <Badge variant={betStatusVariant(position.status)}>{position.status}</Badge>
                      <span className="text-xs text-[color:var(--text)]">
                        {gold(position.totalStaked)} gold staked · {position.betCount} bet
                        {position.betCount === 1 ? '' : 's'}
                      </span>
                    </div>
                    <span className="text-xs font-bold tabular-nums text-[color:var(--accent)]">
                      {position.status === 'VOID' ? 'Refunded' : 'Paid out'}: {gold(position.totalPayout)} gold
                    </span>
                  </div>
                ))}
              </div>
            )}
          </Card>

          <Card className="p-4 sm:p-5">
            <h2 className="mb-3 text-sm font-bold text-[color:var(--text)]">Your bet history on this event</h2>
            {data.bets.length === 0 ? (
              <p className="text-xs text-[color:var(--text-muted)]">No bets placed on this event yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[480px] text-left text-[10px]">
                  <thead className="text-[color:var(--text-muted)]">
                    <tr>
                      <th className="pb-2 font-semibold">Pick</th>
                      <th className="pb-2 text-right font-semibold">Stake</th>
                      <th className="pb-2 font-semibold">Status</th>
                      <th className="pb-2 text-right font-semibold">Payout</th>
                      <th className="pb-2 text-right font-semibold">Placed</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.bets.map((bet) => (
                      <tr key={bet.id} className="border-t border-[color:var(--border)]">
                        <td className="py-2">
                          <Badge variant={bet.side === 'YES' ? 'success' : 'danger'}>{bet.side}</Badge>
                        </td>
                        <td className="py-2 text-right tabular-nums text-[color:var(--text)]">
                          {gold(bet.amount)} gold
                        </td>
                        <td className="py-2">
                          <Badge variant={betStatusVariant(bet.status)}>{bet.status}</Badge>
                        </td>
                        <td className="py-2 text-right tabular-nums text-[color:var(--text)]">
                          {bet.status === 'ACTIVE'
                            ? '—'
                            : bet.status === 'VOID'
                              ? `${gold(bet.payout)} gold refund`
                              : `${gold(bet.payout)} gold`}
                        </td>
                        <td className="py-2 text-right text-[color:var(--text-muted)]">
                          {new Date(bet.createdAt).toLocaleString()}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card className="space-y-4 p-4 sm:p-5">
            <div className="flex items-center gap-2">
              <ShieldCheck size={15} className="text-[color:var(--accent)]" />
              <h2 className="text-sm font-bold text-[color:var(--text)]">Resolution rules</h2>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-[rgb(var(--success-rgb)/0.28)] bg-[rgb(var(--success-rgb)/0.05)] p-3">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-[color:var(--success)]">
                  Resolves YES if
                </p>
                <p className="mt-1.5 text-xs leading-relaxed text-[color:var(--text)]">{event.yesCriteria}</p>
              </div>
              <div className="rounded-xl border border-[rgb(var(--danger-rgb)/0.28)] bg-[rgb(var(--danger-rgb)/0.05)] p-3">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-[color:var(--danger)]">
                  Resolves NO if
                </p>
                <p className="mt-1.5 text-xs leading-relaxed text-[color:var(--text)]">{event.noCriteria}</p>
              </div>
            </div>
            <div className="flex gap-2 text-[11px] text-[color:var(--text-muted)]">
              <Lock size={12} className="mt-0.5 shrink-0" />
              <span>
                <span className="font-semibold text-[color:var(--text)]">Resolution source: </span>
                {event.resolutionSource}
              </span>
            </div>
          </Card>
        </div>

        <aside className="space-y-4 xl:sticky xl:top-24">
          <Card className="space-y-4 p-4 sm:p-5">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[color:var(--accent)]">
                Place a bet
              </p>
              <h2 className="mt-1 text-xl font-bold text-[color:var(--text)]">Choose YES or NO</h2>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {(['YES', 'NO'] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  disabled={!canBet}
                  onClick={() => {
                    setSide(option);
                    playAudio('prediction', 'click');
                  }}
                  aria-pressed={side === option}
                  className={clsx(
                    'rounded-xl border py-3 text-sm font-extrabold tracking-wide transition disabled:cursor-not-allowed disabled:opacity-50',
                    option === 'YES'
                      ? side === option
                        ? 'border-[rgb(var(--success-rgb)/0.55)] bg-[rgb(var(--success-rgb)/0.14)] text-[color:var(--success)]'
                        : 'border-[color:var(--border)] text-[color:var(--text-muted)] hover:border-[rgb(var(--success-rgb)/0.4)]'
                      : side === option
                        ? 'border-[rgb(var(--danger-rgb)/0.55)] bg-[rgb(var(--danger-rgb)/0.14)] text-[color:var(--danger)]'
                        : 'border-[color:var(--border)] text-[color:var(--text-muted)] hover:border-[rgb(var(--danger-rgb)/0.4)]',
                  )}
                >
                  {option}
                </button>
              ))}
            </div>

            <div>
              <label className="block">
                <span className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-[color:var(--text-muted)]">
                  Stake (gold)
                </span>
                <input
                  type="number"
                  min={data.limits.minBet}
                  max={maxAllowed || undefined}
                  step={1}
                  inputMode="numeric"
                  value={amount}
                  disabled={!canBet}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder={`${data.limits.minBet} – ${maxAllowed || data.limits.maxBet}`}
                  className="h-11 w-full rounded-xl border border-[color:var(--border)] bg-[color:var(--bg-secondary)] px-3 text-sm tabular-nums text-[color:var(--text)] outline-none focus:border-[color:var(--accent)] disabled:opacity-50"
                />
              </label>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {Array.from(
                  new Set(
                    [
                      data.limits.minBet,
                      100,
                      500,
                      Math.floor(maxAllowed / 2),
                      maxAllowed,
                    ]
                      .filter((value) => Number.isFinite(value) && value >= data.limits.minBet && value <= maxAllowed && value > 0)
                      .map((value) => Math.floor(value)),
                  ),
                )
                  .slice(0, 5)
                  .map((value) => (
                    <button
                      key={value}
                      type="button"
                      disabled={!canBet}
                      onClick={() => quickAmount(value)}
                      className="rounded-lg border border-[color:var(--border)] px-2 py-1 text-[10px] font-semibold tabular-nums text-[color:var(--text-muted)] transition hover:border-[rgb(var(--accent-rgb)/0.4)] hover:text-[color:var(--accent)] disabled:opacity-50"
                    >
                      {gold(value)}
                    </button>
                  ))}
              </div>
              {amountError && <p className="mt-1.5 text-xs text-[color:var(--danger)]">{amountError}</p>}
              <p className="mt-1.5 text-[10px] text-[color:var(--text-muted)]">
                Min {gold(data.limits.minBet)} · Max {gold(data.limits.maxBet)} gold
                {data.limits.maxTotalStakePerUser !== null
                  ? ` · Per-player max ${gold(data.limits.maxTotalStakePerUser)} gold (${gold(
                      data.limits.remainingPerUser ?? 0,
                    )} remaining)`
                  : ''}
                {data.limits.maxTotalPool !== null
                  ? ` · Pool cap ${gold(data.limits.maxTotalPool)} gold`
                  : ''}
              </p>
            </div>

            <div className="rounded-xl border border-[color:var(--border)] bg-[rgb(var(--surface-rgb)/0.35)] p-3 text-xs">
              {estimate ? (
                <div className="space-y-1.5">
                  <p className="flex justify-between gap-3">
                    <span className="text-[color:var(--text-muted)]">Your pick</span>
                    <span className={side === 'YES' ? 'font-bold text-[color:var(--success)]' : 'font-bold text-[color:var(--danger)]'}>
                      {side}
                    </span>
                  </p>
                  <p className="flex justify-between gap-3">
                    <span className="text-[color:var(--text-muted)]">Estimated multiplier</span>
                    <span className="font-bold tabular-nums text-[color:var(--text)]">
                      {estimate.multiplier.toFixed(2)}×
                    </span>
                  </p>
                  <p className="flex justify-between gap-3">
                    <span className="text-[color:var(--text-muted)]">Estimated payout if {side} wins</span>
                    <span className="font-bold tabular-nums text-[color:var(--accent)]">
                      {gold(estimate.estimatedPayout)} gold
                    </span>
                  </p>
                  <p className="flex justify-between gap-3 border-t border-[color:var(--border)] pt-1.5">
                    <span className="text-[color:var(--text-muted)]">Commission after your stake</span>
                    <span className="tabular-nums text-[color:var(--text)]">
                      {formatCommissionPercent(commissionRate)} = {gold(estimate.houseFee)} gold of{' '}
                      {gold(estimate.totalPool)}
                    </span>
                  </p>
                  <p className="text-[10px] leading-relaxed text-[color:var(--text-muted)]">
                    Estimate uses the current pools plus your stake. Final payouts depend on the total pools when
                    betting closes and may be higher or lower.
                  </p>
                </div>
              ) : (
                <p className="text-[10px] leading-relaxed text-[color:var(--text-muted)]">
                  Enter a stake to see the estimated payout. House commission of{' '}
                  {formatCommissionPercent(commissionRate)} is deducted from the total pool before winners are
                  paid; voided events and events with no winning bets refund all stakes with no fee.
                </p>
              )}
            </div>

            {activePositionForSide && (
              <p className="text-[10px] text-[color:var(--text-muted)]">
                Existing {side} position: <strong className="text-[color:var(--text)]">{gold(activePositionForSide.totalStaked)} gold</strong>{' '}
                ({activePositionForSide.betCount} bet{activePositionForSide.betCount === 1 ? '' : 's'}). Additional {side}{' '}
                stakes aggregate into this position.
              </p>
            )}

            <Button
              className="w-full"
              disabled={!canBet || !parsedAmount || Boolean(amountError) || busy}
              onClick={openConfirm}
            >
              {canBet ? `Review ${side} bet` : 'Betting unavailable'}
            </Button>
            <p className="text-center text-[10px] text-[color:var(--text-muted)]">
              Balance updates instantly after confirmation. Bets are final once accepted; only a void event
              refunds stakes.
            </p>
          </Card>
        </aside>
      </div>

      <p className="text-center text-[10px] font-medium uppercase tracking-[0.18em] text-[color:var(--text-muted)]">
        YES/NO pari-mutuel · Virtual gold only · Commission disclosed before confirmation
      </p>

      <Modal
        open={confirmOpen}
        onClose={() => {
          if (!busy) setConfirmOpen(false);
        }}
        title={`Confirm ${side} bet`}
      >
        {event && parsedAmount && estimate && (
          <div className="space-y-4">
            <p className="text-sm leading-relaxed text-[color:var(--text-muted)]">
              You are staking{' '}
              <strong className="text-[color:var(--text)]">{gold(parsedAmount)} gold</strong> on{' '}
              <strong className={side === 'YES' ? 'text-[color:var(--success)]' : 'text-[color:var(--danger)]'}>
                {side}
              </strong>{' '}
              for <strong className="text-[color:var(--text)]">{event.title}</strong>.
            </p>
            <div className="space-y-2 rounded-xl border border-[color:var(--border)] bg-[rgb(var(--surface-rgb)/0.45)] p-3 text-xs">
              <p className="flex justify-between gap-3">
                <span className="text-[color:var(--text-muted)]">House commission rate</span>
                <span className="font-semibold text-[color:var(--text)]">
                  {formatCommissionPercent(commissionRate)} of total pool
                </span>
              </p>
              <p className="flex justify-between gap-3">
                <span className="text-[color:var(--text-muted)]">Total pool after this bet</span>
                <span className="tabular-nums text-[color:var(--text)]">{gold(estimate.totalPool)} gold</span>
              </p>
              <p className="flex justify-between gap-3">
                <span className="text-[color:var(--text-muted)]">
                  House fee ({formatCommissionPercent(commissionRate)})
                </span>
                <span className="tabular-nums text-[color:var(--text)]">{gold(estimate.houseFee)} gold</span>
              </p>
              <p className="flex justify-between gap-3">
                <span className="text-[color:var(--text-muted)]">Distributable to winners</span>
                <span className="tabular-nums text-[color:var(--text)]">
                  {gold(estimate.distributablePool)} gold
                </span>
              </p>
              <p className="flex justify-between gap-3 border-t border-[color:var(--border)] pt-2">
                <span className="text-[color:var(--text-muted)]">Estimated multiplier</span>
                <span className="font-bold tabular-nums text-[color:var(--text)]">
                  {estimate.multiplier.toFixed(2)}×
                </span>
              </p>
              <p className="flex justify-between gap-3">
                <span className="text-[color:var(--text-muted)]">Estimated payout if {side} wins</span>
                <span className="font-bold tabular-nums text-[color:var(--accent)]">
                  {gold(estimate.estimatedPayout)} gold
                </span>
              </p>
            </div>
            <ul className="list-disc space-y-1 pl-5 text-[11px] leading-relaxed text-[color:var(--text-muted)]">
              <li>The commission is deducted from the final total pool, not from your stake separately.</li>
              <li>Estimated payout can change while other players place bets before closing.</li>
              <li>If the event is voided or has no winning stakes, every stake is refunded with no fee.</li>
              <li>Your stake is deducted immediately and held in the event pool until settlement.</li>
            </ul>
            <div className="flex justify-end gap-2">
              <Button variant="secondary" disabled={busy} onClick={() => setConfirmOpen(false)}>
                Cancel
              </Button>
              <Button loading={busy} onClick={() => void confirmBet()}>
                Confirm {side} bet · {gold(parsedAmount)} gold
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
