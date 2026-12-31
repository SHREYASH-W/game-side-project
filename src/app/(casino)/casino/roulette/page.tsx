'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { motion } from 'framer-motion';

import { BalanceBadge } from '@/components/games/BalanceBadge';
import { PayoutTable, useGameConfig } from '@/components/games/PayoutTable';
import { ResultBanner } from '@/components/games/ResultBanner';
import { useToast } from '@/components/ui/Toast';
import { useBalance } from '@/hooks/use-balance';
import { RouletteQuickBetPad } from '@/components/games/roulette/RouletteQuickBetPad';
import { playChipSound, isSoundMuted, setSoundMuted } from '@/components/games/roulette/roulette-audio';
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
      <div className="flex h-[430px] w-full items-center justify-center bg-[radial-gradient(ellipse_at_50%_20%,#2a1710_0%,#0b0607_65%)] sm:h-[520px] lg:h-[600px]">
        <span className="flex items-center gap-3 text-sm font-medium text-gold">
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
      ? 'bg-[#1a1a22] border border-white/25'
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
  const [muted, setMuted] = useState(false);

  const pendingResultRef = useRef<RouletteResult | null>(null);
  const spinTokenRef = useRef(0);

  useEffect(() => {
    setMuted(isSoundMuted());
  }, []);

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
      playChipSound(chipDenomination);
    },
    [spinning, totalStake, chipDenomination, maxBet, balanceLoaded, balance, toastWarning],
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
      if (removedChip !== null) playChipSound(removedChip);
    },
    [spinning],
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
      setBets([]);
      setHistory([]);
    }
    setSpinning(false);
  }, [setBalance]);

  const toggleSound = useCallback(() => {
    setMuted((prev) => {
      const next = !prev;
      setSoundMuted(next);
      if (!next) playChipSound(25);
      return next;
    });
  }, []);

  const canSpin = !spinning && bets.length > 0 && totalStake >= minBet && totalStake <= maxBet;

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold tracking-widest text-gold sm:text-4xl">ROULETTE</h1>
          <p className="mt-1 text-[11px] uppercase tracking-[0.25em] text-white/35">
            European Single-Zero · Live 3D Table
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleSound}
            aria-pressed={!muted}
            className="flex items-center gap-1.5 rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-xs font-medium text-white/60 transition-colors hover:border-gold/40 hover:text-gold"
            title={muted ? 'Enable sound' : 'Mute sound'}
          >
            {muted ? <SoundOffIcon /> : <SoundOnIcon />}
            <span className="hidden sm:inline">{muted ? 'Sound off' : 'Sound on'}</span>
          </button>
          <BalanceBadge balance={balance} />
        </div>
      </div>

      {gameConfigError && (
        <div className="rounded-lg border border-red-500/40 bg-red-500/10 p-4 text-red-400">
          Could not load roulette configuration. Using default bet limits.
        </div>
      )}

      <div className="overflow-hidden rounded-2xl border border-gold/25 bg-gradient-to-b from-[#141017] to-[#0a070b] shadow-2xl shadow-black/60">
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
              <div className="flex items-center gap-2 rounded-full border border-white/15 bg-black/65 px-3 py-1.5 text-xs font-semibold text-white/85 shadow-lg backdrop-blur">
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
              <div className="flex items-center gap-2 rounded-full border border-gold/25 bg-black/65 px-3 py-1.5 text-xs font-semibold text-gold shadow-lg backdrop-blur">
                <span className="h-3 w-3 animate-spin rounded-full border-2 border-gold/30 border-t-gold" />
                No more bets — spinning…
              </div>
            ) : (
              <div className="rounded-full border border-white/10 bg-black/55 px-3 py-1.5 text-xs font-medium text-white/65 shadow-lg backdrop-blur">
                Place your bets · {formatCredits(minBet)}–{formatCredits(maxBet)} credits
              </div>
            )}
          </div>

          <div className="pointer-events-none absolute right-3 top-3 z-20 hidden rounded-full border border-white/10 bg-black/45 px-3 py-1.5 text-[11px] text-white/45 backdrop-blur sm:block">
            Drag to look around · scroll to zoom
          </div>
        </div>

        {/* Control deck */}
        <div className="space-y-3 border-t border-gold/15 bg-gradient-to-b from-[#120e14] to-[#0c090d] p-4 sm:p-5">
          <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
            {/* Chip selector */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="mr-1 text-[11px] font-semibold uppercase tracking-[0.2em] text-white/40">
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
                      playChipSound(value);
                    }}
                    aria-pressed={selected}
                    aria-label={`Select ${value} credit chip`}
                    className={`relative flex h-11 w-11 items-center justify-center rounded-full border-[4px] text-xs font-extrabold shadow-lg transition-all disabled:cursor-not-allowed disabled:opacity-50 ${
                      selected
                        ? 'scale-105 ring-2 ring-gold ring-offset-2 ring-offset-[#0c090d]'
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
                <div className="text-[10px] uppercase tracking-[0.2em] text-white/40">
                  Total wager
                </div>
                <div className="text-xl font-bold tabular-nums text-gold">
                  {formatCredits(totalStake)}
                  <span className="ml-1 text-xs font-medium text-white/40">credits</span>
                </div>
              </div>

              <button
                type="button"
                onClick={undoLastChip}
                disabled={spinning || history.length === 0}
                className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 py-2.5 text-xs font-semibold text-white/70 transition-colors hover:border-gold/40 hover:text-gold disabled:cursor-not-allowed disabled:opacity-35"
              >
                <UndoIcon />
                Undo
              </button>
              <button
                type="button"
                onClick={clearBets}
                disabled={spinning || bets.length === 0}
                className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 py-2.5 text-xs font-semibold text-white/70 transition-colors hover:border-red-400/40 hover:text-red-300 disabled:cursor-not-allowed disabled:opacity-35"
              >
                <TrashIcon />
                Clear
              </button>
              <motion.button
                type="button"
                whileTap={{ scale: 0.96 }}
                onClick={() => void spin()}
                disabled={!canSpin}
                className="flex min-w-[128px] items-center justify-center gap-2 rounded-xl bg-gradient-to-b from-[#e8c96d] via-[#c9a84c] to-[#9a7a2c] px-6 py-3 text-sm font-extrabold uppercase tracking-widest text-[#1a1206] shadow-[0_8px_24px_-6px_rgba(201,168,76,0.55)] transition-all hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40 disabled:shadow-none"
              >
                {spinning ? (
                  <>
                    <span className="h-4 w-4 animate-spin rounded-full border-2 border-[#1a1206]/30 border-t-[#1a1206]" />
                    Spinning
                  </>
                ) : (
                  'Spin'
                )}
              </motion.button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/5 pt-3 text-[11px] text-white/35">
            <span>
              Click a spot on the table to add a chip · click a chip to remove one · right-click a spot to clear its stack.
            </span>
            <span className="tabular-nums">
              Min {formatCredits(minBet)} · Max {formatCredits(maxBet)}
            </span>
          </div>
          <p className="text-[10px] text-white/25">
            3D table &amp; wheel models by{' '}
            <a
              href="https://vinish.dev"
              target="_blank"
              rel="noreferrer"
              className="underline decoration-white/20 underline-offset-2 transition-colors hover:text-gold"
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

      <RouletteQuickBetPad
        bets={bets}
        winningNumber={result ? result.result : null}
        disabled={spinning}
        onPlaceBet={addBet}
        onRemoveBet={removeBet}
      />

      <PayoutTable gameSlug="roulette" config={gameConfig} configError={gameConfigError} />
    </div>
  );
}
