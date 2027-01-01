'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import clsx from 'clsx';

import { HorseRaceTrack3D, HorseRaceFullScreen } from '@/components/games/horse-racing/HorseRaceTrack3D';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Coins, ShieldCheck, Trophy } from '@/components/ui/Icons';
import { useBalance } from '@/hooks/use-balance';
import type { Horse, HorseBetType, HorseSelection } from '@/lib/games/horse-racing';

interface RaceBet {
  id: string;
  username: string;
  betType: string;
  selection: HorseSelection;
  amount: number;
  payout: number;
  mine: boolean;
}

interface RaceSummary {
  id: string;
  status: 'BETTING' | 'RUNNING' | 'FINISHED' | 'CANCELLED';
  bettingEndsAt: string;
  raceEndsAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  seedHash: string;
  serverSeed: string | null;
  horses: Horse[];
  finishOrder: string[] | null;
  poolTotals: Record<string, number>;
  commissionRate: number;
  carryoverPools: Record<string, number>;
}

interface RaceState {
  enabled: boolean;
  acceptingBets?: boolean;
  race: RaceSummary | null;
  probabilities?: {
    win: Record<string, number>;
    place: Record<string, number>;
    show: Record<string, number>;
    exacta: Record<string, number>;
  };
  bets: RaceBet[];
  myBets: Array<{ id: string; betType: string; selection: HorseSelection; amount: number; payout: number }>;
  recentRaces: Array<{ id: string; finishedAt: string | null; seedHash: string; serverSeed: string | null; finishOrder: string[] }>;
}

const BET_TYPES: Array<{ type: HorseBetType; title: string; detail: string }> = [
  { type: 'WIN', title: 'Win', detail: 'Pick the winner' },
  { type: 'PLACE', title: 'Place', detail: 'Finish 1st or 2nd' },
  { type: 'SHOW', title: 'Show', detail: 'Finish in the top 3' },
  { type: 'EXACTA', title: 'Exacta', detail: 'Pick 1st + 2nd in order' },
];

function formatGold(amount: number) {
  return Math.max(0, Math.floor(amount)).toLocaleString('en-US');
}

function useCountdown(target: string | null) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(timer);
  }, []);
  if (!target) return 0;
  return Math.max(0, Math.ceil((new Date(target).getTime() - now) / 1000));
}

export function HorseRacingClient({ initialBalance, minBet, maxBet, bettingSeconds, raceSeconds }: {
  initialBalance: number;
  minBet: number;
  maxBet: number;
  bettingSeconds: number;
  raceSeconds: number;
}) {
  const { balance, setBalance, refetch } = useBalance(initialBalance);
  const [state, setState] = useState<RaceState | null>(null);
  const [loading, setLoading] = useState(true);
  const [requesting, setRequesting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [betType, setBetType] = useState<HorseBetType>('WIN');
  const [horseId, setHorseId] = useState('');
  const [secondHorseId, setSecondHorseId] = useState('');
  const [amount, setAmount] = useState(String(minBet));
  const [clock, setClock] = useState(Date.now());
  const [fullScreen, setFullScreen] = useState(false);
  const raceStartedRef = useRef(false);

  const refresh = useCallback(async () => {
    try {
      const response = await fetch('/api/games/horse-racing/state', { cache: 'no-store' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message ?? 'Could not load the current race.');
      setState(data as RaceState);
      setError('');
    } catch (err) {
      if (err instanceof Error) setError(err.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const poll = window.setInterval(() => void refresh(), 1200);
    const ticker = window.setInterval(() => setClock(Date.now()), 250);
    return () => {
      window.clearInterval(poll);
      window.clearInterval(ticker);
    };
  }, [refresh]);

  const race = state?.race ?? null;
  const raceHorses = race?.horses;
  const countdown = useCountdown(race?.status === 'BETTING' ? race.bettingEndsAt : race?.status === 'RUNNING' ? race.raceEndsAt : null);
  const selectedHorse = race?.horses.find((horse) => horse.id === horseId) ?? race?.horses[0];
  const selectedSecondHorse = race?.horses.find((horse) => horse.id === secondHorseId && horse.id !== selectedHorse?.id)
    ?? race?.horses.find((horse) => horse.id !== selectedHorse?.id);
  const currentPool = useMemo(() => Object.values(race?.poolTotals ?? {}).reduce((sum, pool) => sum + pool, 0), [race?.poolTotals]);
  const myBets = state?.myBets ?? [];
  const estimatedHitChance = betType === 'EXACTA' && selectedHorse && selectedSecondHorse
    ? state?.probabilities?.exacta[`${selectedHorse.id}:${selectedSecondHorse.id}`] ?? null
    : selectedHorse && state?.probabilities
      ? state.probabilities[betType.toLowerCase() as 'win' | 'place' | 'show'][selectedHorse.id] ?? null
      : null;
  const active = race?.status === 'BETTING' && Boolean(state?.acceptingBets);
  const isRunning = race?.status === 'RUNNING';

  // Track when race transitions to running so we can prompt full screen.
  useEffect(() => {
    if (isRunning && !raceStartedRef.current) {
      raceStartedRef.current = true;
    }
    if (!isRunning) {
      raceStartedRef.current = false;
      setFullScreen(false);
    }
  }, [isRunning]);

  useEffect(() => {
    if (!raceHorses?.length) return;
    if (!raceHorses.some((horse) => horse.id === horseId)) setHorseId(raceHorses[0].id);
    if (raceHorses.length > 1 && (!secondHorseId || secondHorseId === horseId)) {
      setSecondHorseId(raceHorses.find((horse) => horse.id !== horseId)?.id ?? '');
    }
  }, [raceHorses, horseId, secondHorseId]);

  useEffect(() => {
    if (race?.status === 'FINISHED') void refetch();
  }, [race?.id, race?.status, refetch]);

  const placeBet = async () => {
    if (!race || requesting) return;
    const stake = Number(amount);
    if (!Number.isSafeInteger(stake) || stake < minBet || stake > maxBet) {
      setError(`Wagers must be between ${formatGold(minBet)} and ${formatGold(maxBet)} gold.`);
      return;
    }
    if (stake > balance) {
      setError('Your available balance is too low for this wager.');
      return;
    }

    const selection: HorseSelection = betType === 'EXACTA'
      ? [selectedHorse!.id, selectedSecondHorse!.id]
      : selectedHorse!.id;
    setRequesting(true);
    setError('');
    setNotice('');
    try {
      const response = await fetch('/api/games/horse-racing/bet', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          raceId: race.id,
          betType,
          selection,
          amount: stake,
          idempotencyKey: `hr:${crypto.randomUUID()}`,
        }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message ?? 'Wager was not accepted.');
      setBalance(data.balance);
      setNotice('Wager confirmed. Good luck at the rail.');
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Wager was not accepted.');
      void refetch();
      await refresh();
    } finally {
      setRequesting(false);
    }
  };

  const placeText = (selection: HorseSelection, horses: Horse[]) => {
    const ids = Array.isArray(selection) ? selection : [selection];
    return ids.map((id) => horses.find((horse) => horse.id === id)?.name ?? id).join(' → ');
  };

  if (loading && !state) {
    return <div className="rounded-3xl border border-[color:var(--border)] bg-[color:var(--surface)] p-8 text-sm text-[color:var(--text-muted)]">Preparing the race card…</div>;
  }

  if (state && !state.enabled) {
    return <Card className="p-8 text-center"><p className="text-xs font-semibold uppercase tracking-[0.24em] text-[color:var(--accent)]">Parlamentum Racing Club</p><h1 className="mt-3 text-3xl font-bold text-[color:var(--text)]">Racing is at the gates</h1><p className="mt-2 text-sm text-[color:var(--text-muted)]">Horse racing is temporarily closed. Check back for the next meet.</p></Card>;
  }

  // Full screen race viewer while the race is running.
  if (fullScreen && race && race.horses) {
    return (
      <HorseRaceFullScreen
        horses={race.horses}
        finishOrder={race.finishOrder}
        startedAt={race.startedAt}
        raceSeconds={raceSeconds}
        onExit={() => setFullScreen(false)}
      />
    );
  }

  return (
    <div className="space-y-6 sm:space-y-8">
      <section
        className="relative isolate overflow-hidden rounded-3xl border border-[rgb(var(--accent-rgb)/0.24)] bg-[linear-gradient(100deg,rgb(var(--bg-rgb)/0.84),rgb(var(--bg-rgb)/0.42)_55%,rgb(var(--bg-rgb)/0.78)),url('/bg-grand-royale.png')] bg-cover bg-center p-5 shadow-[0_24px_70px_rgb(0_0_0/0.24)] sm:p-8"
      >
        <div className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_80%_0%,rgb(var(--accent-rgb)/0.23),transparent_55%)]" />
        <div className="flex flex-wrap items-end justify-between gap-5">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.34em] text-[color:var(--accent)]">The Grand Stand · Live meet</p>
            <h1 className="mt-2 text-3xl font-extrabold tracking-tight text-[color:var(--text)] sm:text-4xl">Parlamentum <span className="text-gradient-gold">Racing Club</span></h1>
            <p className="mt-2 max-w-xl text-sm leading-relaxed text-[color:var(--text-muted)]">Six to ten thoroughbreds. One fair, server-drawn finish. Every race is committed before the first wager is placed.</p>
          </div>
          <div className="flex items-center gap-2 rounded-full border border-[rgb(var(--accent-rgb)/0.3)] bg-black/30 px-4 py-2.5 backdrop-blur-md">
            <Coins size={16} className="text-[color:var(--accent)]" />
            <span className="text-xs text-[color:var(--text-muted)]">Available</span>
            <span className="text-sm font-bold tabular-nums text-[color:var(--text)]">{formatGold(balance)} gold</span>
          </div>
        </div>
      </section>

      {error && <div role="alert" className="rounded-xl border border-[rgb(var(--danger-rgb)/0.35)] bg-[rgb(var(--danger-rgb)/0.08)] px-4 py-3 text-sm text-[color:var(--danger)]">{error}</div>}
      {notice && <div role="status" className="rounded-xl border border-[rgb(var(--success-rgb)/0.35)] bg-[rgb(var(--success-rgb)/0.08)] px-4 py-3 text-sm text-[color:var(--success)]">{notice}</div>}

      {race && (
        <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.65fr)_minmax(19rem,0.8fr)]">
          <div className="space-y-4">
            <Card className="overflow-hidden p-0">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[color:var(--border)] px-4 py-4 sm:px-5">
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-[color:var(--text-muted)]">Race {race.id.slice(-8).toUpperCase()}</p>
                  <p className="mt-1 text-lg font-bold text-[color:var(--text)]">The Gold Cup · 1,400m</p>
                </div>
                <div className="flex items-center gap-2">
                  <span className={clsx('h-2 w-2 rounded-full', race.status === 'BETTING' ? 'animate-pulse bg-[color:var(--success)]' : race.status === 'RUNNING' ? 'animate-pulse bg-[color:var(--danger)]' : 'bg-[color:var(--accent)]')} />
                  <span className="text-xs font-semibold uppercase tracking-[0.14em] text-[color:var(--text-muted)]">{race.status === 'BETTING' ? `Post in ${countdown}s` : race.status === 'RUNNING' ? `Finish in ${countdown}s` : race.status === 'CANCELLED' ? 'Race cancelled' : 'Race complete'}</span>
                </div>
              </div>
              <div className="relative">
                <HorseRaceTrack3D
                  horses={race.horses}
                  finishOrder={race.finishOrder}
                  startedAt={race.startedAt}
                  raceSeconds={raceSeconds}
                  onRaceFinish={() => {}}
                  fullScreen={fullScreen}
                />
                <div className="pointer-events-none absolute left-3 top-3 rounded-lg border border-white/10 bg-black/45 px-3 py-2 backdrop-blur-md">
                  <p className="text-[9px] uppercase tracking-[0.2em] text-white/55">Pool total</p>
                  <p className="mt-0.5 text-sm font-bold tabular-nums text-white">{formatGold(currentPool)} <span className="text-[10px] font-medium text-[#d6b66e]">gold</span></p>
                </div>
                {race.status === 'RUNNING' && race.finishOrder && (
                  <div className="pointer-events-none absolute right-3 top-3 rounded-lg border border-[rgb(var(--accent-rgb)/0.3)] bg-black/55 px-3 py-2 backdrop-blur-md">
                    <p className="text-[9px] uppercase tracking-[0.2em] text-[color:var(--accent)]">Finish order locked</p>
                    <p className="mt-0.5 text-xs font-semibold text-white">Live animation matches the committed result</p>
                  </div>
                )}
                {/* Full screen toggle when race starts running */}
                {isRunning && !fullScreen && (
                  <button
                    onClick={() => setFullScreen(true)}
                    className="absolute right-3 bottom-3 z-20 flex items-center gap-2 rounded-xl border border-white/20 bg-black/60 px-3 py-2 text-xs font-semibold text-white hover:bg-white/10 transition-all backdrop-blur-sm"
                  >
                    Watch full screen
                  </button>
                )}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[color:var(--border)] px-4 py-3 sm:px-5">
                <p className="flex min-w-0 items-center gap-2 text-[10px] text-[color:var(--text-muted)]"><ShieldCheck size={14} className="shrink-0 text-[color:var(--accent)]" /><span className="truncate">SHA-256 commit · <span className="font-mono">{race.seedHash.slice(0, 18)}…</span></span></p>
                <p className="text-[10px] font-medium text-[color:var(--text-muted)]">{(race.commissionRate * 100).toFixed(0)}% takeout on winning pools</p>
              </div>
            </Card>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {race.horses.map((horse, index) => {
                const rank = race.finishOrder?.indexOf(horse.id) ?? -1;
                return (
                  <div key={horse.id} className={clsx('rounded-2xl border bg-[rgb(var(--surface-rgb)/0.72)] p-3.5 transition', selectedHorse?.id === horse.id && active ? 'border-[rgb(var(--accent-rgb)/0.48)] shadow-[0_0_24px_rgb(var(--accent-rgb)/0.08)]' : 'border-[color:var(--border)]')}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/5 text-xs font-bold" style={{ color: horse.color, backgroundColor: `${horse.color}16` }}>0{index + 1}</span>
                        <div className="min-w-0"><p className="truncate text-sm font-bold text-[color:var(--text)]">{horse.name}</p><p className="truncate text-[10px] text-[color:var(--text-muted)]">{horse.stable}</p></div>
                      </div>
                      {rank >= 0 && <span className="shrink-0 text-[10px] font-bold uppercase text-[color:var(--accent)]">#{rank + 1}</span>}
                    </div>
                    <div className="mt-3 flex items-center justify-between text-[10px] text-[color:var(--text-muted)]"><span>Jockey {horse.jockey}</span><span>Win {((state?.probabilities?.win[horse.id] ?? 0) * 100).toFixed(1)}%</span></div>
                  </div>
                );
              })}
            </div>
          </div>

          <aside className="space-y-4 xl:sticky xl:top-24">
            <Card className="space-y-5 p-4 sm:p-5">
              <div className="flex items-start justify-between gap-4">
                <div><p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-[color:var(--accent)]">Wagering</p><h2 className="mt-1 text-xl font-bold text-[color:var(--text)]">Place a bet</h2></div>
                <div className="rounded-xl border border-[rgb(var(--accent-rgb)/0.22)] bg-[rgb(var(--accent-rgb)/0.08)] px-3 py-2 text-right"><p className="text-[9px] uppercase tracking-wider text-[color:var(--text-muted)]">Commission</p><p className="text-sm font-bold text-[color:var(--accent)]">4%</p></div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                {BET_TYPES.map((item) => (
                  <button key={item.type} type="button" disabled={!active} onClick={() => setBetType(item.type)} className={clsx('rounded-xl border p-3 text-left transition disabled:opacity-50', betType === item.type ? 'border-[rgb(var(--accent-rgb)/0.42)] bg-[rgb(var(--accent-rgb)/0.1)]' : 'border-[color:var(--border)] bg-[rgb(var(--surface-rgb)/0.42)] hover:border-[rgb(var(--accent-rgb)/0.25)]')}>
                    <span className="block text-xs font-bold text-[color:var(--text)]">{item.title}</span><span className="mt-1 block text-[10px] leading-snug text-[color:var(--text-muted)]">{item.detail}</span>
                  </button>
                ))}
              </div>

              <div className="space-y-3">
                <label className="block"><span className="mb-1.5 block text-[10px] font-semibold uppercase tracking-[0.16em] text-[color:var(--text-muted)]">{betType === 'EXACTA' ? '1st place' : 'Select horse'}</span>
                  <select value={selectedHorse?.id ?? ''} disabled={!active} onChange={(event) => setHorseId(event.target.value)} className="w-full rounded-xl border border-[color:var(--border)] bg-[color:var(--bg-secondary)] px-3 py-3 text-sm text-[color:var(--text)] outline-none focus:border-[color:var(--accent)]">
                    {race.horses.map((horse) => <option key={horse.id} value={horse.id}>{horse.name} · {horse.weight}% weight</option>)}
                  </select>
                </label>
                {betType === 'EXACTA' && <label className="block"><span className="mb-1.5 block text-[10px] font-semibold uppercase tracking-[0.16em] text-[color:var(--text-muted)]">2nd place</span>
                  <select value={selectedSecondHorse?.id ?? ''} disabled={!active} onChange={(event) => setSecondHorseId(event.target.value)} className="w-full rounded-xl border border-[color:var(--border)] bg-[color:var(--bg-secondary)] px-3 py-3 text-sm text-[color:var(--text)] outline-none focus:border-[color:var(--accent)]">
                    {race.horses.filter((horse) => horse.id !== selectedHorse?.id).map((horse) => <option key={horse.id} value={horse.id}>{horse.name}</option>)}
                  </select>
                </label>}
                <label className="block"><span className="mb-1.5 block text-[10px] font-semibold uppercase tracking-[0.16em] text-[color:var(--text-muted)]">Stake · {formatGold(minBet)}–{formatGold(maxBet)} gold</span>
                  <div className="flex items-center gap-2 rounded-xl border border-[color:var(--border)] bg-[color:var(--bg-secondary)] px-3 focus-within:border-[rgb(var(--accent-rgb)/0.55)]"><Coins size={15} className="shrink-0 text-[color:var(--accent)]" /><input type="number" min={minBet} max={maxBet} step={1} value={amount} disabled={!active} onChange={(event) => setAmount(event.target.value)} className="h-12 min-w-0 flex-1 bg-transparent text-sm font-semibold tabular-nums text-[color:var(--text)] outline-none" /><button type="button" onClick={() => setAmount(String(Math.min(maxBet, balance)))} disabled={!active} className="text-[10px] font-bold uppercase tracking-wider text-[color:var(--accent)] disabled:opacity-50">Max</button></div>
                </label>
              </div>

              <div className="rounded-xl border border-[color:var(--border)] bg-[rgb(var(--bg-rgb)/0.34)] px-3.5 py-3">
                <div className="flex justify-between text-xs"><span className="text-[color:var(--text-muted)]">Selection</span><span className="max-w-[65%] truncate text-right font-semibold text-[color:var(--text)]">{selectedHorse ? placeText(betType === 'EXACTA' ? [selectedHorse.id, selectedSecondHorse?.id ?? ''] : selectedHorse.id, race.horses) : '—'}</span></div>
                <div className="mt-2 flex justify-between text-xs"><span className="text-[color:var(--text-muted)]">Model hit probability</span><span className="font-semibold tabular-nums text-[color:var(--accent)]">{estimatedHitChance === null ? '—' : `${(estimatedHitChance * 100).toFixed(1)}%`}</span></div>
                <div className="mt-2 flex justify-between text-xs"><span className="text-[color:var(--text-muted)]">Pool today</span><span className="font-semibold tabular-nums text-[color:var(--text)]">{formatGold(race.poolTotals[betType] ?? 0)} gold</span></div>
                <p className="mt-2 text-[10px] leading-relaxed text-[color:var(--text-muted)]">Payouts are shared among winning tickets from this pool. Final returns depend on the pool at close; no fixed odds are promised.</p>
              </div>

              <Button onClick={placeBet} loading={requesting} disabled={!active || !race || !selectedHorse || (betType === 'EXACTA' && !selectedSecondHorse)} className="w-full">{active ? 'Confirm wager' : race.status === 'RUNNING' ? 'Wagering closed' : race.status === 'BETTING' ? 'Wagering paused' : 'Next race loading'}</Button>
              <p className="text-center text-[10px] leading-relaxed text-[color:var(--text-muted)]">Wagers are locked when the betting clock reaches zero. Results are server-generated and never depend on the pool.</p>
            </Card>

            <Card className="p-4 sm:p-5">
              <div className="mb-3 flex items-center justify-between"><h3 className="text-sm font-bold text-[color:var(--text)]">My race slip</h3><span className="rounded-full bg-[rgb(var(--accent-rgb)/0.1)] px-2 py-1 text-[10px] font-semibold text-[color:var(--accent)]">{myBets.length} bets</span></div>
              {myBets.length === 0 ? <p className="py-3 text-xs text-[color:var(--text-muted)]">Your confirmed wagers for this race will appear here.</p> : <div className="space-y-2">{myBets.map((bet) => <div key={bet.id} className="flex items-center justify-between gap-3 rounded-xl border border-[color:var(--border)] px-3 py-2.5"><div className="min-w-0"><p className="text-[10px] font-bold uppercase tracking-wider text-[color:var(--accent)]">{bet.betType}</p><p className="truncate text-xs font-medium text-[color:var(--text)]">{placeText(bet.selection, race.horses)}</p></div><div className="shrink-0 text-right"><p className="text-xs font-bold tabular-nums text-[color:var(--text)]">{formatGold(bet.amount)} gold</p>{(race.status === 'FINISHED' || race.status === 'CANCELLED') && <p className={clsx('text-[10px] font-semibold', race.status === 'CANCELLED' || bet.payout > 0 ? 'text-[color:var(--success)]' : 'text-[color:var(--text-muted)]')}>{race.status === 'CANCELLED' ? `${formatGold(bet.amount)} refunded` : bet.payout > 0 ? `+${formatGold(bet.payout)} payout` : 'No return'}</p>}</div></div>)}</div>}
            </Card>
          </aside>
        </div>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-4 sm:p-5">
          <div className="mb-4 flex items-center gap-2"><Trophy size={16} className="text-[color:var(--accent)]" /><h2 className="text-sm font-bold text-[color:var(--text)]">Last finish</h2></div>
          {race?.status === 'FINISHED' && race.finishOrder ? <div className="space-y-2">{race.finishOrder.slice(0, 3).map((id, index) => { const horse = race.horses.find((item) => item.id === id); return <div key={id} className="flex items-center gap-3 rounded-xl bg-[rgb(var(--surface-rgb)/0.55)] px-3 py-2"><span className="text-sm">{['🥇', '🥈', '🥉'][index]}</span><span className="flex-1 text-xs font-semibold text-[color:var(--text)]">{horse?.name ?? id}</span><span className="text-[10px] text-[color:var(--text-muted)]">{horse?.jockey}</span></div>; })}<p className="mt-3 break-all font-mono text-[9px] text-[color:var(--text-muted)]">Revealed seed: {race.serverSeed}</p></div> : <p className="text-xs leading-relaxed text-[color:var(--text-muted)]">The finish order is revealed when the race completes. Each result can be verified against its published SHA-256 commitment.</p>}
        </Card>
        <Card className="p-4 sm:p-5">
          <div className="mb-4 flex items-center justify-between gap-3"><h2 className="text-sm font-bold text-[color:var(--text)]">Recent results</h2><span className="text-[10px] uppercase tracking-wider text-[color:var(--text-muted)]">Provably fair</span></div>
          {state?.recentRaces.length ? <div className="space-y-2">{state.recentRaces.slice(0, 4).map((item) => <details key={item.id} className="rounded-xl bg-[rgb(var(--surface-rgb)/0.5)] px-3 py-2"><summary className="flex cursor-pointer list-none items-center gap-3"><span className="font-mono text-[10px] text-[color:var(--text-muted)]">{item.id.slice(-6).toUpperCase()}</span><span className="min-w-0 flex-1 truncate text-[10px] font-medium text-[color:var(--text)]">{item.finishOrder.slice(0, 3).map((id) => race?.horses.find((horse) => horse.id === id)?.name ?? id).join(' · ')}</span><span className="font-mono text-[9px] text-[color:var(--text-muted)]">{item.seedHash.slice(0, 8)}</span></summary><div className="mt-2 space-y-1 border-t border-[color:var(--border)] pt-2"><p className="break-all font-mono text-[9px] text-[color:var(--text-muted)]">Commitment: {item.seedHash}</p><p className="break-all font-mono text-[9px] text-[color:var(--text-muted)]">Revealed seed: {item.serverSeed ?? 'Unavailable'}</p></div></details>)}</div> : <p className="text-xs text-[color:var(--text-muted)]">Completed races will appear here.</p>}
        </Card>
      </div>
      <p className="text-center text-[10px] font-medium uppercase tracking-[0.18em] text-[color:var(--text-muted)]">Virtual credits only · Play for entertainment</p>
    </div>
  );
}
