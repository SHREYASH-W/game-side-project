'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { motion } from 'framer-motion';

import { GamePageHeader } from '@/components/games/GamePageHeader';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { PayoutTable, useGameConfig } from '@/components/games/PayoutTable';
import { ResultBanner } from '@/components/games/ResultBanner';
import { useToast } from '@/components/ui/Toast';
import { useBalance } from '@/hooks/use-balance';
import { RouletteQuickBetPad } from '@/components/games/roulette/RouletteQuickBetPad';
import { useAudio } from '@/components/audio/AudioProvider';
import {
  CHIP_DENOMINATIONS,
  CHIP_STYLES,
  betKey,
  chipLabel,
  formatCredits,
  type BetSelection,
  type BetType,
} from '@/components/games/roulette/roulette-constants';
import type { SpinRequest } from '@/components/games/roulette/RouletteWheel3D';

const Roulette3DScene = dynamic(
  () => import('@/components/games/roulette/Roulette3D').then((m) => m.Roulette3DScene),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-[430px] w-full items-center justify-center bg-[radial-gradient(ellipse_at_50%_20%,rgb(var(--accent-rgb)/0.15)_0%,rgb(var(--bg-rgb)/0.95)_65%)] sm:h-[520px] lg:h-[600px]">
        <span className="flex items-center gap-3 text-sm font-medium text-[color:var(--accent)]">
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-gold/30 border-t-gold" />
          Preparing the table…
        </span>
      </div>
    ),
  },
);

interface RouletteResult {
  result: number;
  color: string;
  betResults: Array<{ type: string; value?: number; amount: number; won: boolean; payout: number }>;
  totalStake: number;
  totalPayout: number;
  newBalance: number;
}

interface HistoryEntry {
  type: BetType;
  value?: number;
}

const colorDotClass = (color: string) =>
  color === 'red'
    ? 'bg-[#c22a32]'
    : color === 'black'
      ? 'bg-[#1a1a22] border border-[color:var(--border)]'
      : 'bg-[#128a45]';

function SvgIcon({ children, size = 14 }: { children: React.ReactNode; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

const UndoIcon = () => (
  <SvgIcon>
    <path d="M9 14 4 9l5-5" />
    <path d="M4 9h10a6 6 0 0 1 0 12h-3" />
  </SvgIcon>
);

const TrashIcon = () => (
  <SvgIcon>
    <path d="M3 6h18" />
    <path d="M8 6V4h8v2" />
    <path d="m19 6-1 14H6L5 6" />
  </SvgIcon>
);

const SoundOnIcon = () => (
  <SvgIcon>
    <path d="M11 5 6 9H2v6h4l5 4V5z" />
    <path d="M15.5 8.5a5 5 0 0 1 0 7" />
    <path d="M18.5 5.5a9 9 0 0 1 0 13" />
  </SvgIcon>
);

const SoundOffIcon = () => (
  <SvgIcon>
    <path d="M11 5 6 9H2v6h4l5 4V5z" />
    <path d="m16 9 6 6" />
    <path d="m22 9-6 6" />
  </SvgIcon>
);

export default function RoulettePage() {
  const { balance, setBalance, refetch } = useBalance(0);
  const {
    config: gameConfig,
    error: gameConfigError,
    minBet: configuredMinBet,
    maxBet: configuredMaxBet,
  } = useGameConfig('roulette');
  const { error: toastError, warning: toastWarning } = useToast();

  const minBet = configuredMinBet ?? 1;
  const maxBet = configuredMaxBet ?? 1000;

  const [balanceLoaded, setBalanceLoaded] = useState(false);
  const [chipDenomination, setChipDenomination] = useState(10);
  const [bets, setBets] = useState<BetSelection[]>([]);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [spinning, setSpinning] = useState(false);
  const [spinRequest, setSpinRequest] = useState<SpinRequest | null>(null);
  const [result, setResult] = useState<RouletteResult | null>(null);
  const [recentResults, setRecentResults] = useState<Array<{ result: number; color: string }>>([]);
  const { settings: audioSettings, updateSettings: updateAudioSettings, play: playAudio } = useAudio();
  const muted = audioSettings.muted || !audioSettings.games.roulette.enabled;

  const pendingResultRef = useRef<RouletteResult | null>(null);
  const spinTokenRef = useRef(0);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      await refetch();
      if (!cancelled) setBalanceLoaded(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [refetch]);

  // Cleanup cursor if the page unmounts while hovering a spot
  useEffect(() => {
    return () => {
      document.body.style.cursor = '';
    };
  }, []);

  const totalStake = useMemo(() => bets.reduce((sum, b) => sum + b.amount, 0), [bets]);

  const addBet = useCallback(
    (type: BetType, value?: number) => {
      if (spinning) return;
      if (totalStake + chipDenomination > maxBet) {
        toastWarning(
          'Bet limit reached',
          `The table maximum is ${formatCredits(maxBet)} credits per spin.`,
        );
        return;
      }
      if (balanceLoaded && totalStake + chipDenomination > balance) {
        toastWarning(
          'Not enough credits',
          `Your balance is ${formatCredits(balance)} credits.`,
        );
        return;
      }
      setHistory((prev) => [...prev, { type, value }]);
      setBets((prev) => {
        const idx = prev.findIndex((b) => b.type === type && b.value === value);
        if (idx >= 0) {
          const next = [...prev];
          const existing = next[idx];
          next[idx] = {
            ...existing,
            amount: existing.amount + chipDenomination,
            chips: [...existing.chips, chipDenomination],
          };
          return next;
        }
        return [...prev, { type, value, amount: chipDenomination, chips: [chipDenomination] }];
      });
      playAudio('roulette', 'chip', { value: chipDenomination });
    },
    [spinning, totalStake, chipDenomination, maxBet, balanceLoaded, balance, toastWarning, playAudio],
  );

  const removeChip = useCallback(
    (type: BetType, value?: number) => {
      if (spinning) return;
      const key = betKey(type, value);
      let removedChip: number | null = null;
      setBets((prev) => {
        const idx = prev.findIndex((b) => b.type === type && b.value === value);
        if (idx < 0) return prev;
        const bet = prev[idx];
        if (bet.chips.length === 0) return prev;
        const remaining = bet.chips.slice(0, -1);
        removedChip = bet.chips[bet.chips.length - 1];
        if (remaining.length === 0) return prev.filter((_, i) => i !== idx);
        const next = [...prev];
        next[idx] = {
          ...bet,
          chips: remaining,
          amount: remaining.reduce((s, c) => s + c, 0),
        };
        return next;
      });
      setHistory((prev) => {
        const idx = prev.map((h) => betKey(h.type, h.value)).lastIndexOf(key);
        if (idx < 0) return prev;
        const next = [...prev];
        next.splice(idx, 1);
        return next;
      });
      if (removedChip !== null) playAudio('roulette', 'chip', { value: removedChip });
    },
    [spinning, playAudio],
  );

  const removeBet = useCallback(
    (type: BetType, value?: number) => {
      if (spinning) return;
      const key = betKey(type, value);
      setBets((prev) => prev.filter((b) => !(b.type === type && b.value === value)));
      setHistory((prev) => prev.filter((h) => betKey(h.type, h.value) !== key));
    },
    [spinning],
  );

  const clearBets = useCallback(() => {
    if (spinning) return;
    setBets([]);
    setHistory([]);
  }, [spinning]);

  const undoLastChip = useCallback(() => {
    if (spinning) return;
    const last = history[history.length - 1];
    if (!last) return;
    removeChip(last.type, last.value);
  }, [history, removeChip, spinning]);

  const spin = useCallback(async () => {
    if (spinning || bets.length === 0) return;
    if (totalStake < minBet) {
      toastWarning(
        'Bet below minimum',
        `The table minimum is ${formatCredits(minBet)} credits per spin.`,
      );
      return;
    }
    if (totalStake > maxBet) {
      toastWarning(
        'Bet above maximum',
        `The table maximum is ${formatCredits(maxBet)} credits per spin.`,
      );
      return;
    }
    if (balanceLoaded && totalStake > balance) {
      toastWarning('Not enough credits', `Your balance is ${formatCredits(balance)} credits.`);
      return;
    }

    setSpinning(true);
    setResult(null);
    pendingResultRef.current = null;

    const idempotencyKey = `rou-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const payload = {
      bets: bets.map(({ type, value, amount }) => ({ type, value, amount })),
      idempotencyKey,
    };

    try {
      const res = await fetch('/api/games/roulette/play', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => null);

      if (!res.ok || !data || typeof data.result !== 'number') {
        toastError(
          'Spin failed',
          data?.message ?? data?.error ?? 'Something went wrong. Please try again.',
        );
        setSpinning(false);
        return;
      }

      // The backend has already determined and validated the winning number.
      // Feed it to the 3D wheel so the ball lands in that exact pocket.
      pendingResultRef.current = data as RouletteResult;
      spinTokenRef.current += 1;
      setSpinRequest({ number: data.result, token: spinTokenRef.current });
    } catch {
      toastError('Network error', 'Could not reach the server. Please try again.');
      setSpinning(false);
    }
  }, [
    spinning,
    bets,
    totalStake,
    minBet,
    maxBet,
    balanceLoaded,
    balance,
    toastError,
    toastWarning,
  ]);

  const handleSpinComplete = useCallback(() => {
    const data = pendingResultRef.current;
    pendingResultRef.current = null;
    if (data) {
      setResult(data);
      setBalance(data.newBalance);
      setRecentResults((prev) =>
        [{ result: data.result, color: data.color }, ...prev].slice(0, 12),
      );
      setBets([]);
      setHistory([]);
      playAudio('roulette', data.totalPayout > 0 ? 'win' : 'lose');
    }
    setSpinning(false);
  }, [setBalance, playAudio]);

  const toggleSound = useCallback(() => {
    const next = !audioSettings.muted;
    updateAudioSettings({ muted: next });
    if (!next) playAudio('roulette', 'chip', { value: 25 });
  }, [audioSettings.muted, updateAudioSettings, playAudio]);

  const canSpin = !spinning && bets.length > 0 && totalStake >= minBet && totalStake <= maxBet;

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <GamePageHeader emoji="🎡" title="Roulette" breadcrumb="Roulette">
        <span className="hidden text-[11px] uppercase tracking-[0.25em] text-[color:var(--text-muted)] lg:inline">
          European Single-Zero · Live 3D Table
        </span>
        <button
          type="button"
          onClick={toggleSound}
          aria-pressed={!muted}
          className="flex items-center gap-1.5 rounded-full border border-[color:var(--border)] bg-[rgb(var(--surface-rgb)/0.6)] px-3 py-1.5 text-xs font-medium text-[color:var(--text-muted)] transition-colors hover:border-gold/40 hover:text-gold"
          title={muted ? 'Enable sound' : 'Mute sound'}
        >
          {muted ? <SoundOffIcon /> : <SoundOnIcon />}
          <span className="hidden sm:inline">{muted ? 'Sound off' : 'Sound on'}</span>
        </button>
      </GamePageHeader>

      {gameConfigError && (
        <div className="rounded-lg border border-danger/40 bg-danger/10 p-4 text-[color:var(--danger)]">
          Could not load roulette configuration. Using default bet limits.
        </div>
      )}

      <div className="overflow-hidden rounded-2xl border border-gold/25 bg-[color:var(--surface)] shadow-2xl shadow-black/60">
        {/* 3D table + wheel */}
        <div className="relative">
          <Roulette3DScene
            bets={bets}
            winningNumber={result ? result.result : null}
            spinRequest={spinRequest}
            disabled={spinning}
            onPlaceBet={addBet}
            onRemoveChip={removeChip}
            onRemoveBet={removeBet}
            onSpinComplete={handleSpinComplete}
          />

          {/* HUD overlay: status / last result */}
          <div className="pointer-events-none absolute left-3 top-3 z-20 flex items-center gap-2">
            {result ? (
              <div className="flex items-center gap-2 rounded-full border border-[color:var(--border)] bg-[rgb(var(--bg-rgb)/0.65)] px-3 py-1.5 text-xs font-semibold text-[color:var(--text)] shadow-lg backdrop-blur">
                <span
                  className={`flex h-6 w-6 items-center justify-center rounded-full text-[13px] font-bold text-white ${colorDotClass(
                    result.color,
                  )}`}
                >
                  {result.result}
                </span>
                <span className="uppercase tracking-wider">{result.color}</span>
                {result.totalPayout > 0 && (
                  <span className="text-gold">+{formatCredits(result.totalPayout)}</span>
                )}
              </div>
            ) : spinning ? (
              <div className="flex items-center gap-2 rounded-full border border-gold/25 bg-[rgb(var(--bg-rgb)/0.65)] px-3 py-1.5 text-xs font-semibold text-gold shadow-lg backdrop-blur">
                <span className="h-3 w-3 animate-spin rounded-full border-2 border-gold/30 border-t-gold" />
                No more bets — spinning…
              </div>
            ) : (
              <div className="rounded-full border border-[color:var(--border)] bg-[rgb(var(--bg-rgb)/0.55)] px-3 py-1.5 text-xs font-medium text-[color:var(--text-muted)] shadow-lg backdrop-blur">
                Place your bets · {formatCredits(minBet)}–{formatCredits(maxBet)} credits
              </div>
            )}
          </div>

          <div className="pointer-events-none absolute right-3 top-3 z-20 hidden rounded-full border border-[color:var(--border)] bg-[rgb(var(--bg-rgb)/0.45)] px-3 py-1.5 text-[11px] text-[color:var(--text-muted)] backdrop-blur sm:block">
            Drag to look around · scroll to zoom
          </div>
        </div>

        {/* Control deck */}
        <div className="space-y-3 border-t border-gold/15 bg-[color:var(--bg-secondary)] p-4 sm:p-5">
          <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
            {/* Chip selector */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="mr-1 text-[11px] font-semibold uppercase tracking-[0.2em] text-[color:var(--text-muted)]">
                Chip
              </span>
              {CHIP_DENOMINATIONS.map((value) => {
                const style = CHIP_STYLES[value];
                const selected = value === chipDenomination;
                return (
                  <motion.button
                    key={value}
                    type="button"
                    disabled={spinning}
                    whileTap={{ scale: 0.92 }}
                    onClick={() => {
                      setChipDenomination(value);
                      playAudio('roulette', 'chip', { value });
                    }}
                    aria-pressed={selected}
                    aria-label={`Select ${value} credit chip`}
                    className={`relative flex h-11 w-11 items-center justify-center rounded-full border-[4px] text-xs font-extrabold shadow-lg transition-all disabled:cursor-not-allowed disabled:opacity-50 ${
                      selected
                        ? 'scale-105 ring-2 ring-gold ring-offset-2 ring-offset-[color:var(--bg)]'
                        : 'opacity-80 hover:scale-105 hover:opacity-100'
                    }`}
                    style={{
                      background: `radial-gradient(circle at 35% 30%, rgba(255,255,255,0.35), transparent 48%), ${style.base}`,
                      borderColor: style.stripe,
                      color: style.text,
                    }}
                  >
                    {chipLabel(value)}
                  </motion.button>
                );
              })}
            </div>

            {/* Wager + actions */}
            <div className="flex flex-wrap items-center gap-3 sm:gap-4">
              <div className="mr-auto sm:mr-2">
                <div className="text-[10px] uppercase tracking-[0.2em] text-[color:var(--text-muted)]">
                  Total wager
                </div>
                <div className="text-xl font-bold tabular-nums text-gold">
                  {formatCredits(totalStake)}
                  <span className="ml-1 text-xs font-medium text-[color:var(--text-muted)]">credits</span>
                </div>
              </div>

              <Button
                variant="secondary"
                size="sm"
                onClick={undoLastChip}
                disabled={spinning || history.length === 0}
              >
                <UndoIcon />
                Undo
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={clearBets}
                disabled={spinning || bets.length === 0}
              >
                <TrashIcon />
                Clear
              </Button>
              <motion.button
                type="button"
                whileTap={{ scale: 0.96 }}
                onClick={() => void spin()}
                disabled={!canSpin}
                className="flex min-w-[128px] items-center justify-center gap-2 rounded-xl bg-[color:var(--accent)] px-6 py-3 text-sm font-extrabold uppercase tracking-widest text-[color:var(--bg)] shadow-[0_8px_24px_-6px_rgb(var(--accent-rgb)/0.55)] transition-all hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none"
              >
                {spinning ? (
                  <>
                    <span className="h-4 w-4 animate-spin rounded-full border-2 border-[rgb(var(--bg-rgb)/0.3)] border-t-[color:var(--bg)]" />
                    Spinning
                  </>
                ) : (
                  'Spin'
                )}
              </motion.button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[rgb(var(--border-rgb)/0.5)] pt-3 text-[11px] text-[color:var(--text-muted)]">
            <span>
              Click a spot on the table to add a chip · click a chip to remove one · right-click a spot to clear its stack.
            </span>
            <span className="tabular-nums">
              Min {formatCredits(minBet)} · Max {formatCredits(maxBet)}
            </span>
          </div>
          <p className="text-[10px] text-[rgb(var(--text-muted-rgb)/0.6)]">
            3D table &amp; wheel models by{' '}
            <a
              href="https://vinish.dev"
              target="_blank"
              rel="noreferrer"
              className="underline decoration-[rgb(var(--text-muted-rgb)/0.4)] underline-offset-2 transition-colors hover:text-gold"
            >
              vinish.dev
            </a>{' '}
            · CC BY 4.0
          </p>
        </div>
      </div>

      {result && (
        <ResultBanner
          won={result.totalPayout > 0}
          message={
            result.totalPayout > 0
              ? `Ball landed on ${result.result} ${result.color}! You won ${formatCredits(
                  result.totalPayout,
                )} credits!`
              : `Ball landed on ${result.result} ${result.color}. No wins this round.`
          }
          payout={result.totalPayout}
        />
      )}

      {/* Recent results */}
      {recentResults.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-[0.2em] text-[color:var(--text-muted)]">
            Recent
          </span>
          {recentResults.map((entry, index) => (
            <span
              key={`${entry.result}-${index}`}
              className={`flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold text-white ${colorDotClass(entry.color)}`}
            >
              {entry.result}
            </span>
          ))}
        </div>
      )}

      {/* Betting surface — casino felt table */}
      <Card className="overflow-hidden">
        <div className="bg-[linear-gradient(var(--felt-1),var(--felt-2))] p-4 sm:p-6">
          <RouletteQuickBetPad
            bets={bets}
            winningNumber={result ? result.result : null}
            disabled={spinning}
            onPlaceBet={addBet}
            onRemoveBet={removeBet}
          />
        </div>
      </Card>

      <PayoutTable gameSlug="roulette" config={gameConfig} configError={gameConfigError} />
    </div>
  );
}
