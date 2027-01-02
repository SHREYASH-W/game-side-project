'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import clsx from 'clsx';

import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Coins, ShieldCheck } from '@/components/ui/Icons';
import { useBalance } from '@/hooks/use-balance';
import { useAudio } from '@/components/audio/AudioProvider';

const Flightline3DScene = dynamic(
  () => import('@/components/games/aviator/Flightline3D').then((m) => m.Flightline3DScene),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-full w-full items-center justify-center bg-[#071026] text-sm text-[color:var(--text-muted)]">
        Loading Flightline...
      </div>
    ),
  }
);

interface CrashBet {
  id: string;
  username: string;
  amount: number;
  autoCashout: number | null;
  status: 'ACTIVE' | 'CASHED_OUT' | 'LOST';
  cashoutMultiplier: number | null;
  payout: number;
  mine: boolean;
}
interface CrashRound {
  id: string;
  status: 'BETTING' | 'RUNNING' | 'CRASHED';
  bettingEndsAt: string;
  startedAt: string | null;
  crashedAt: string | null;
  seedHash: string;
  serverSeed: string | null;
  crashPoint: number | null;
  currentMultiplier: number | null;
  houseEdge: number;
  maxMultiplier: number;
  growthRate: number;
  bettingSeconds: number;
}
interface CrashState {
  balance?: number;
  enabled: boolean;
  acceptingBets: boolean;
  serverNow: string;
  round: CrashRound | null;
  bets: CrashBet[];
  myBet: Pick<CrashBet, 'id' | 'amount' | 'autoCashout' | 'status' | 'cashoutMultiplier' | 'payout'> | null;
  recentRounds: Array<{ id: string; crashPoint: number; seedHash: string; serverSeed: string; crashedAt: string | null }>;
}

function gold(amount: number) { return Math.max(0, Math.floor(amount)).toLocaleString('en-US'); }
function multiplierLabel(amount: number) { return `${Math.max(1, amount).toFixed(2)}x`; }
function signedGold(amount: number) {
  if (amount > 0) return `+${gold(amount)}`;
  if (amount < 0) return `-${gold(-amount)}`;
  return '0';
}

export function FlightlineClient({ initialBalance, minBet, maxBet }: { initialBalance: number; minBet: number; maxBet: number }) {
  const { balance, setBalance, refetch } = useBalance(initialBalance);
  const { play: playAudio } = useAudio();
  const [state, setState] = useState<CrashState | null>(null);
  const [amount, setAmount] = useState(String(minBet));
  const [autoCashout, setAutoCashout] = useState('');
  const [busy, setBusy] = useState<'bet' | 'cashout' | null>(null);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [localNow, setLocalNow] = useState(Date.now());
  const [serverOffset, setServerOffset] = useState(0);

  const prevRoundRef = useRef<{ id: string; status: string } | null>(null);
  const tickSecondRef = useRef(-1);

  const refresh = useCallback(async () => {
    try {
      const response = await fetch('/api/games/crash/state', { cache: 'no-store' });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message ?? 'Flightline is temporarily unavailable.');
      setState(data as CrashState);
      if (typeof data.balance === 'number') setBalance(data.balance);
      setServerOffset(new Date(data.serverNow).getTime() - Date.now());
      setError('');
    } catch (err) {
      if (err instanceof Error) setError(err.message);
    }
  }, [setBalance]);

  useEffect(() => {
    void refresh();
    const poll = window.setInterval(() => void refresh(), 700);
    const tick = window.setInterval(() => setLocalNow(Date.now()), 50);
    return () => { window.clearInterval(poll); window.clearInterval(tick); };
  }, [refresh]);

  const round = state?.round ?? null;
  const ownBet = state?.myBet ?? null;
  const active = state?.acceptingBets && round?.status === 'BETTING';
  const isRunning = round?.status === 'RUNNING' && Boolean(round.startedAt);
  const serverClock = localNow + serverOffset;
  const secondsLeft = active && round
    ? Math.max(0, Math.ceil((new Date(round.bettingEndsAt).getTime() - serverClock) / 1000))
    : 0;
  const displayMultiplier = useMemo(() => {
    if (round?.status === 'CRASHED') return round.crashPoint ?? 1;
    if (!round?.startedAt || round.status !== 'RUNNING') return 1;
    const elapsed = Math.max(0, (serverClock - new Date(round.startedAt).getTime()) / 1000);
    return Math.min(round.maxMultiplier, Math.exp(round.growthRate * elapsed));
  }, [round?.startedAt, round?.status, round?.maxMultiplier, round?.growthRate, round?.crashPoint, serverClock]);
  const betCount = state?.bets.length ?? 0;

  // Round lifecycle cues: take-off and crash.
  useEffect(() => {
    if (!round) {
      prevRoundRef.current = null;
      return;
    }
    const prev = prevRoundRef.current;
    if (prev && prev.id === round.id && prev.status !== round.status) {
      if (round.status === 'RUNNING') playAudio('crash', 'bet');
      if (round.status === 'CRASHED') playAudio('crash', 'crash');
    }
    prevRoundRef.current = { id: round.id, status: round.status };
  }, [round, playAudio]);

  // Subtle multiplier tick once per whole multiplier while climbing.
  useEffect(() => {
    if (!isRunning) {
      tickSecondRef.current = -1;
      return;
    }
    const second = Math.floor(displayMultiplier);
    if (tickSecondRef.current === -1) {
      tickSecondRef.current = second;
      return;
    }
    if (second > tickSecondRef.current) {
      tickSecondRef.current = second;
      playAudio('crash', 'tick');
    }
  }, [displayMultiplier, isRunning, playAudio]);

  const placeBet = async () => {
    if (!round || busy) return;
    const stake = Number(amount);
    if (!Number.isSafeInteger(stake) || stake < minBet || stake > maxBet) {
      setError(`Bet between ${gold(minBet)} and ${gold(maxBet)} gold.`);
      return;
    }
    if (stake > balance) { setError('Your available gold is too low for this bet.'); return; }
    const target = autoCashout.trim() ? Number(autoCashout) : null;
    if (target !== null && (!Number.isFinite(target) || target < 1.01 || target > round.maxMultiplier)) {
      setError(`Auto cashout must be from 1.01x to ${round.maxMultiplier.toFixed(2)}x.`);
      return;
    }
    setBusy('bet'); setError(''); setMessage('');
    try {
      const response = await fetch('/api/games/crash/bet', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roundId: round.id, amount: stake, autoCashout: target, idempotencyKey: `flight:${crypto.randomUUID()}` }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message ?? 'Bet was not accepted.');
      setBalance(data.balance);
      setMessage('Bet locked in. The flight outcome is already committed.');
      playAudio('crash', 'bet');
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Bet was not accepted.');
      void refetch(); void refresh();
    } finally { setBusy(null); }
  };

  const cashOut = async () => {
    if (!round || !ownBet || busy) return;
    setBusy('cashout'); setError(''); setMessage('');
    try {
      const response = await fetch('/api/games/crash/cashout', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ roundId: round.id }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message ?? 'Cashout was not accepted.');
      setBalance(data.balance);
      setMessage(`Cashed out at ${multiplierLabel(data.multiplier)} - ${gold(data.payout)} gold returned.`);
      playAudio('crash', 'cashout');
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cashout was not accepted.');
      void refetch(); void refresh();
    } finally { setBusy(null); }
  };

  // Spacebar cashes out instantly while a bet is live in flight.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.code !== 'Space') return;
      const target = event.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (!round || ownBet?.status !== 'ACTIVE' || round.status !== 'RUNNING' || busy) return;
      event.preventDefault();
      void cashOut();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  if (!state) return <div className="rounded-3xl border border-[color:var(--border)] bg-[color:var(--surface)] p-8 text-sm text-[color:var(--text-muted)]">Connecting to Flightline...</div>;
  if (!state.enabled || !round) return <Card className="p-8 text-center"><p className="text-xs font-semibold uppercase tracking-[0.24em] text-[color:var(--accent)]">Flightline - Crash</p><h1 className="mt-3 text-3xl font-bold text-[color:var(--text)]">The runway is closed</h1><p className="mt-2 text-sm text-[color:var(--text-muted)]">Flightline is temporarily unavailable. No wagers are being accepted.</p></Card>;

  const potentialCashout = ownBet?.status === 'ACTIVE' && isRunning
    ? Math.floor(ownBet.amount * displayMultiplier)
    : 0;
  const liveProfit = potentialCashout - (ownBet?.amount ?? 0);
  const settledResult = ownBet && ownBet.status !== 'ACTIVE'
    ? {
        won: ownBet.status === 'CASHED_OUT',
        profit: ownBet.payout - ownBet.amount,
        payout: ownBet.payout,
        stake: ownBet.amount,
      }
    : null;

  return (
    <div className="space-y-6">
      <section className="relative overflow-hidden rounded-3xl border border-[rgb(var(--accent-rgb)/0.24)] bg-[radial-gradient(ellipse_at_78%_4%,rgb(var(--accent-secondary-rgb)/0.18),transparent_35%),linear-gradient(135deg,#090d18,#101629_60%,#090d12)] p-5 shadow-[0_24px_70px_rgb(0_0_0/0.28)] sm:p-8">
        <div className="pointer-events-none absolute -right-16 -top-24 h-72 w-72 rounded-full bg-[rgb(var(--accent-rgb)/0.09)] blur-3xl" />
        <div className="relative flex flex-wrap items-end justify-between gap-5">
          <div><p className="text-[10px] font-semibold uppercase tracking-[0.34em] text-[color:var(--accent)]">Parlamentum - Flightline</p><h1 className="mt-2 text-3xl font-extrabold tracking-tight text-[color:var(--text)] sm:text-4xl">Climb with <span className="text-gradient-gold">the curve.</span></h1><p className="mt-2 max-w-xl text-sm leading-relaxed text-[color:var(--text-muted)]">Cash out while the aircraft is in flight. The crash point is committed before betting opens and generated without reference to player activity.</p></div>
          <div className="flex items-center gap-2 rounded-full border border-[rgb(var(--accent-rgb)/0.3)] bg-black/30 px-4 py-2.5 backdrop-blur-md"><Coins size={16} className="text-[color:var(--accent)]" /><span className="text-xs text-[color:var(--text-muted)]">Available</span><span className="text-sm font-bold tabular-nums text-[color:var(--text)]">{gold(balance)} gold</span></div>
        </div>
      </section>

      {error && <div role="alert" className="rounded-xl border border-[rgb(var(--danger-rgb)/0.35)] bg-[rgb(var(--danger-rgb)/0.08)] px-4 py-3 text-sm text-[color:var(--danger)]">{error}</div>}
      {message && <div role="status" className="rounded-xl border border-[rgb(var(--success-rgb)/0.35)] bg-[rgb(var(--success-rgb)/0.08)] px-4 py-3 text-sm text-[color:var(--success)]">{message}</div>}

      <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.7fr)_minmax(19rem,0.8fr)]">
        <div className="space-y-4">
          <Card className="overflow-hidden p-0">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[color:var(--border)] px-4 py-4 sm:px-5"><div><p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-[color:var(--text-muted)]">Round {round.id.slice(-8).toUpperCase()}</p><p className="mt-1 text-sm font-semibold text-[color:var(--text)]">Flightline - Provably fair</p></div><span className={clsx('rounded-full border px-3 py-1.5 text-[10px] font-bold uppercase tracking-[0.16em]', active ? 'border-[rgb(var(--success-rgb)/0.35)] bg-[rgb(var(--success-rgb)/0.08)] text-[color:var(--success)]' : isRunning ? 'border-[rgb(var(--accent-rgb)/0.35)] bg-[rgb(var(--accent-rgb)/0.08)] text-[color:var(--accent)]' : 'border-[color:var(--border)] bg-[rgb(var(--surface-rgb)/0.6)] text-[color:var(--text-muted)]')}>{active ? `Boarding - ${secondsLeft}s` : isRunning ? 'In flight' : 'Aircraft down'}</span></div>
            <div className="relative h-[330px] sm:h-[470px] lg:h-[580px] bg-[#071026] rounded-xl border border-[color:var(--border)]/50 overflow-hidden">
              <Flightline3DScene
                multiplier={displayMultiplier}
                maxMultiplier={round.maxMultiplier}
                status={round.status}
                crashPoint={round.status === 'CRASHED' ? round.crashPoint : null}
              />
              <div className={clsx('pointer-events-none absolute inset-0 flex flex-col items-center justify-end gap-2', ownBet?.status === 'ACTIVE' ? 'pb-28 sm:pb-24' : 'pb-10 sm:pb-14')}>
                <span className={clsx('rounded-full border border-white/10 bg-black/50 px-6 py-2 font-mono text-5xl font-black tracking-tight backdrop-blur-sm sm:text-6xl', round.status === 'CRASHED' ? 'text-[color:var(--danger)]' : 'text-[color:var(--accent)]')}>
                  {round.status === 'CRASHED' ? `${round.crashPoint?.toFixed(2)}x` : `${displayMultiplier.toFixed(2)}x`}
                </span>
                {ownBet?.status === 'ACTIVE' && isRunning && (
                  <span className={clsx('rounded-full border px-3 py-1 text-xs font-bold tabular-nums backdrop-blur-sm', liveProfit >= 0 ? 'border-[rgb(var(--success-rgb)/0.45)] bg-black/55 text-[color:var(--success)]' : 'border-[rgb(var(--danger-rgb)/0.45)] bg-black/55 text-[color:var(--danger)]')}>
                    {signedGold(liveProfit)} gold profit if you cash out now
                  </span>
                )}
                {settledResult && (
                  <span className={clsx('rounded-full border px-5 py-2 text-center backdrop-blur-sm', settledResult.won ? 'border-[rgb(var(--success-rgb)/0.5)] bg-black/60 text-[color:var(--success)]' : 'border-[rgb(var(--danger-rgb)/0.5)] bg-black/60 text-[color:var(--danger)]')}>
                    <span className="block text-lg font-extrabold sm:text-xl">{settledResult.won ? `You won ${signedGold(settledResult.profit)} gold` : `You lost -${gold(settledResult.stake)} gold`}</span>
                    <span className="block text-[11px] font-medium text-white/75">{settledResult.won ? `Received ${gold(settledResult.payout)} gold back from your ${gold(settledResult.stake)} gold stake` : `Your ${gold(settledResult.stake)} gold stake was lost in the crash`}</span>
                  </span>
                )}
              </div>
              {ownBet?.status === 'ACTIVE' && (
                <div className="absolute inset-x-4 bottom-4 flex flex-col items-stretch gap-1 sm:inset-x-auto sm:right-4 sm:items-end">
                  <Button onClick={cashOut} loading={busy === 'cashout'} disabled={!isRunning || Boolean(busy)} variant="success" className={clsx('px-6 py-3 text-base shadow-[0_10px_30px_rgb(0_0_0/0.45)]', isRunning && 'animate-pulse')}>
                    {isRunning ? `Cash out - ${gold(potentialCashout)} gold` : 'Cash out - waiting for takeoff'}
                  </Button>
                  <p className="hidden text-center text-[10px] font-medium text-white/60 sm:block">or press Space to cash out</p>
                </div>
              )}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[color:var(--border)] px-4 py-3 sm:px-5"><p className="flex min-w-0 items-center gap-2 text-[10px] text-[color:var(--text-muted)]"><ShieldCheck size={14} className="shrink-0 text-[color:var(--accent)]"/><span className="truncate">SHA-256 commit - <span className="font-mono">{round.seedHash.slice(0, 18)}...</span></span></p><p className="text-[10px] text-[color:var(--text-muted)]">{(round.houseEdge * 100).toFixed(0)}% disclosed edge</p></div>
          </Card>
          {state.bets.length === 0 ? <Card className="p-4 sm:p-5"><p className="py-3 text-xs text-[color:var(--text-muted)]">Be first aboard when betting opens.</p></Card> : <Card className="p-4 sm:p-5"><div className="mb-3 flex items-center justify-between"><h2 className="text-sm font-bold text-[color:var(--text)]">Live flight board</h2><span className="text-[10px] text-[color:var(--text-muted)]">{betCount} {betCount === 1 ? 'pilot' : 'pilots'}</span></div><div className="grid gap-2 sm:grid-cols-2">{state.bets.slice(0, 12).map((bet) => <div key={bet.id} className="flex items-center justify-between gap-3 rounded-xl border border-[color:var(--border)] bg-[rgb(var(--surface-rgb)/0.44)] px-3 py-2.5"><span className="min-w-0 truncate text-xs font-medium text-[color:var(--text)]">{bet.mine ? 'You' : bet.username}</span><span className="shrink-0 text-[10px] tabular-nums text-[color:var(--text-muted)]">{gold(bet.amount)} gold</span><span className={clsx('shrink-0 text-[10px] font-bold', bet.status === 'CASHED_OUT' ? 'text-[color:var(--success)]' : bet.status === 'LOST' ? 'text-[color:var(--danger)]' : 'text-[color:var(--accent)]')}>{bet.status === 'CASHED_OUT' ? multiplierLabel(bet.cashoutMultiplier ?? 1) : bet.status === 'LOST' ? 'Crashed' : bet.autoCashout ? `Auto ${bet.autoCashout.toFixed(2)}x` : 'Flying'}</span></div>)}</div></Card>}
        </div>

        <aside className="space-y-4 xl:sticky xl:top-24">
          <Card className="space-y-5 p-4 sm:p-5"><div><p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-[color:var(--accent)]">Flight controls</p><h2 className="mt-1 text-xl font-bold text-[color:var(--text)]">Your bet</h2></div>
            <label className="block"><span className="mb-1.5 block text-[10px] font-semibold uppercase tracking-[0.16em] text-[color:var(--text-muted)]">Stake {gold(minBet)}-{gold(maxBet)} gold</span><div className="flex items-center gap-2 rounded-xl border border-[color:var(--border)] bg-[color:var(--bg-secondary)] px-3 focus-within:border-[rgb(var(--accent-rgb)/0.55)]"><Coins size={15} className="text-[color:var(--accent)]"/><input type="number" min={minBet} max={maxBet} step={1} value={amount} disabled={!active || Boolean(ownBet)} onChange={(event) => setAmount(event.target.value)} className="h-12 min-w-0 flex-1 bg-transparent text-sm font-semibold tabular-nums text-[color:var(--text)] outline-none"/><button type="button" onClick={() => setAmount(String(Math.min(maxBet, balance)))} disabled={!active || Boolean(ownBet)} className="text-[10px] font-bold uppercase tracking-wider text-[color:var(--accent)] disabled:opacity-50">Max</button></div></label>
            <label className="block"><span className="mb-1.5 block text-[10px] font-semibold uppercase tracking-[0.16em] text-[color:var(--text-muted)]">Auto cashout <span className="font-normal normal-case tracking-normal">- optional</span></span><input type="number" min="1.01" max={round.maxMultiplier} step="0.01" value={autoCashout} disabled={!active || Boolean(ownBet)} onChange={(event) => setAutoCashout(event.target.value)} placeholder="Manual cashout" className="h-12 w-full rounded-xl border border-[color:var(--border)] bg-[color:var(--bg-secondary)] px-3 text-sm text-[color:var(--text)] outline-none placeholder:text-[color:var(--text-muted)] focus:border-[color:var(--accent)]"/></label>
            {!ownBet ? <Button onClick={placeBet} loading={busy === 'bet'} disabled={!active || Boolean(busy)} className="w-full">{active ? 'Lock in bet' : isRunning ? 'Flight in progress' : round.status === 'CRASHED' ? 'Next round loading' : 'Betting paused'}</Button> : ownBet.status === 'ACTIVE' ? (
              <div className="space-y-3">
                <Button onClick={cashOut} loading={busy === 'cashout'} disabled={!isRunning || Boolean(busy)} variant="success" className="w-full text-lg">{isRunning ? `Cash out now - ${gold(potentialCashout)} gold` : 'Cash out - waiting for takeoff'}</Button>
                <p className="text-[10px] leading-relaxed text-center text-[color:var(--text-muted)]">Cashing out locks in the current multiplier. Wait too long and the aircraft crashes.</p>
              </div>
            ) : <div className={clsx('rounded-xl border px-4 py-3 text-center', ownBet.status === 'CASHED_OUT' ? 'border-[rgb(var(--success-rgb)/0.35)] bg-[rgb(var(--success-rgb)/0.08)] text-[color:var(--success)]' : 'border-[rgb(var(--danger-rgb)/0.35)] bg-[rgb(var(--danger-rgb)/0.08)] text-[color:var(--danger)]')}>
              <p className="text-base font-extrabold">{ownBet.status === 'CASHED_OUT' ? `Won ${signedGold(ownBet.payout - ownBet.amount)} gold profit` : `Lost -${gold(ownBet.amount)} gold`}</p>
              <p className="mt-1 text-xs font-medium opacity-90">{ownBet.status === 'CASHED_OUT' ? `Cashed at ${multiplierLabel(ownBet.cashoutMultiplier ?? 1)} - received ${gold(ownBet.payout)} gold (stake ${gold(ownBet.amount)})` : `Crashed at ${multiplierLabel(round.crashPoint ?? 1)} - your ${gold(ownBet.amount)} gold stake was lost`}</p>
            </div>}
            <div className="rounded-xl border border-[color:var(--border)] bg-[rgb(var(--bg-rgb)/0.34)] px-3.5 py-3"><p className="flex justify-between text-xs"><span className="text-[color:var(--text-muted)]">Potential return</span><span className="font-semibold tabular-nums text-[color:var(--text)]">{ownBet?.status === 'ACTIVE' && isRunning ? `${gold(potentialCashout)} gold (${signedGold(liveProfit)})` : ownBet?.status === 'CASHED_OUT' ? `${gold(ownBet.payout)} gold (${signedGold(ownBet.payout - ownBet.amount)})` : ownBet?.status === 'LOST' ? `0 gold (-${gold(ownBet.amount)})` : 'Stake x cashout'}</span></p><p className="mt-2 text-[10px] leading-relaxed text-[color:var(--text-muted)]">Display multiplier is an estimate for animation only. The server checks its own clock and crash point before every payout.</p></div>
            <p className="text-center text-[10px] leading-relaxed text-[color:var(--text-muted)]">Commitment is published before betting closes. The server seed is revealed after the crash for independent verification.</p>
          </Card>

          <Card className="p-4 sm:p-5"><div className="mb-3 flex items-center justify-between"><h3 className="text-sm font-bold text-[color:var(--text)]">Recent flights</h3><span className="text-[10px] uppercase tracking-wider text-[color:var(--text-muted)]">History</span></div>{state.recentRounds.length === 0 ? <p className="text-xs text-[color:var(--text-muted)]">Completed rounds will appear here.</p> : <div className="space-y-2">{state.recentRounds.slice(0, 6).map((item) => <details key={item.id} className="rounded-xl bg-[rgb(var(--surface-rgb)/0.5)] px-3 py-2"><summary className="flex cursor-pointer list-none items-center gap-3"><span className="font-mono text-[10px] text-[color:var(--text-muted)]">{item.id.slice(-6).toUpperCase()}</span><span className={clsx('min-w-0 flex-1 text-sm font-bold tabular-nums', item.crashPoint < 2 ? 'text-[color:var(--danger)]' : 'text-[color:var(--success)]')}>{item.crashPoint.toFixed(2)}x</span><span className="font-mono text-[9px] text-[color:var(--text-muted)]">{item.seedHash.slice(0, 8)}</span></summary><div className="mt-2 space-y-1 border-t border-[color:var(--border)] pt-2"><p className="break-all font-mono text-[9px] text-[color:var(--text-muted)]">Commitment: {item.seedHash}</p><p className="break-all font-mono text-[9px] text-[color:var(--text-muted)]">Revealed seed: {item.serverSeed}</p></div></details>)}</div>}</Card>
        </aside>
      </div>
      <p className="text-center text-[10px] font-medium uppercase tracking-[0.18em] text-[color:var(--text-muted)]">Virtual credits only - Play for entertainment</p>
    </div>
  );
}
