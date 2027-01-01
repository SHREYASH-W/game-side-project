'use client';

import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';

// ---------------------------------------------------------------------------
// Types for per-game parsed configs (mirrors src/lib/games/config.ts shapes)
// ---------------------------------------------------------------------------

interface CoinflipParsed {
  houseEdge: number;
  payoutMultiplier: number;
}

interface DiceParsed {
  diceCount: number;
  sides: number;
  houseEdge: number;
}

interface RouletteParsed {
  evenMoney: number;
  dozen: number;
  column: number;
  single: number;
}

interface SlotsParsed {
  paytable: Record<string, number>;
  symbols: Array<{ name: string; weight: number }>;
  jackpot: { enabled: boolean; seed: number; contributionRate: number };
}

interface BlackjackParsed {
  deckCount: number;
  dealerStandsOn: number;
  blackjackPayout: number;
}

interface PokerParsed {
  smallBlind: number;
  bigBlind: number;
  rakePercent: number;
  rakeCap: number;
}

// ---------------------------------------------------------------------------
// Helper to safely cast config
// ---------------------------------------------------------------------------

function asCoinflip(c: unknown): CoinflipParsed {
  const cfg = (c ?? {}) as Partial<CoinflipParsed>;
  return {
    houseEdge: cfg.houseEdge ?? 0.02,
    payoutMultiplier: cfg.payoutMultiplier ?? 1.96,
  };
}

function asDice(c: unknown): DiceParsed {
  const cfg = (c ?? {}) as Partial<DiceParsed>;
  return {
    diceCount: cfg.diceCount ?? 1,
    sides: cfg.sides ?? 6,
    houseEdge: cfg.houseEdge ?? 0.02,
  };
}

function asRoulette(c: unknown): RouletteParsed {
  const cfg = (c ?? {}) as Partial<RouletteParsed>;
  return {
    evenMoney: cfg.evenMoney ?? 2,
    dozen: cfg.dozen ?? 3,
    column: cfg.column ?? 3,
    single: cfg.single ?? 36,
  };
}

function asSlots(c: unknown): SlotsParsed {
  const cfg = (c ?? {}) as Partial<SlotsParsed>;
  return {
    paytable: cfg.paytable ?? {},
    symbols: cfg.symbols ?? [],
    jackpot: cfg.jackpot ?? { enabled: false, seed: 10000, contributionRate: 0.01 },
  };
}

function asBlackjack(c: unknown): BlackjackParsed {
  const cfg = (c ?? {}) as Partial<BlackjackParsed>;
  return {
    deckCount: cfg.deckCount ?? 6,
    dealerStandsOn: cfg.dealerStandsOn ?? 17,
    blackjackPayout: cfg.blackjackPayout ?? 1.5,
  };
}

function asPoker(c: unknown): PokerParsed {
  const cfg = (c ?? {}) as Partial<PokerParsed>;
  return {
    smallBlind: cfg.smallBlind ?? 5,
    bigBlind: cfg.bigBlind ?? 10,
    rakePercent: cfg.rakePercent ?? 0.05,
    rakeCap: cfg.rakeCap ?? 50,
  };
}

// ---------------------------------------------------------------------------
// Sub-tables per game
// ---------------------------------------------------------------------------

function CoinflipTable({ config }: { config: unknown }) {
  const { houseEdge, payoutMultiplier } = asCoinflip(config);
  const rows = [
    { label: 'Win probability', value: '50.00%' },
    { label: 'House edge', value: `${(houseEdge * 100).toFixed(2)}%` },
    { label: 'Payout multiplier', value: `${payoutMultiplier}×` },
    { label: 'Return per credit bet', value: `${payoutMultiplier} cr` },
  ];
  return <SimpleTable rows={rows} />;
}

/**
 * Enumerate all possible sums for `diceCount` dice each with `sides` faces.
 * Returns a map of { sum -> number of combinations }.
 */
function countDiceCombinations(diceCount: number, sides: number): Map<number, number> {
  // Build iteratively: start with 1 die, then convolve for each additional die.
  let counts = new Map<number, number>();
  for (let face = 1; face <= sides; face++) {
    counts.set(face, 1);
  }
  for (let d = 1; d < diceCount; d++) {
    const next = new Map<number, number>();
    for (const [prevSum, prevCount] of counts) {
      for (let face = 1; face <= sides; face++) {
        const newSum = prevSum + face;
        next.set(newSum, (next.get(newSum) ?? 0) + prevCount);
      }
    }
    counts = next;
  }
  return counts;
}

function DiceTable({ config, diceConfig }: { config: unknown; diceConfig?: { target?: number; direction?: string } }) {
  const { diceCount, sides, houseEdge } = asDice(config);
  const target = diceConfig?.target ?? 3;
  const direction = diceConfig?.direction ?? 'over';

  // Enumerate all sum combinations across all dice.
  const combos = countDiceCombinations(diceCount, sides);
  const totalOutcomes = Array.from(combos.values()).reduce((a, b) => a + b, 0);

  let winningOutcomes = 0;
  for (const [sum, count] of combos) {
    if (direction === 'over' ? sum > target : sum < target) {
      winningOutcomes += count;
    }
  }

  const winProbability = totalOutcomes > 0 ? winningOutcomes / totalOutcomes : 0;
  const multiplier =
    winProbability > 0
      ? parseFloat(((1 - houseEdge) / winProbability).toFixed(4))
      : 0;

  const diceLabel = `${diceCount}d${sides}`;
  const rows = [
    { label: 'Target', value: `${direction} ${target} on ${diceLabel}` },
    { label: 'Win probability', value: winProbability > 0 ? `${(winProbability * 100).toFixed(2)}%` : '—' },
    { label: 'Payout multiplier', value: multiplier > 0 ? `${multiplier}×` : '—' },
    { label: 'House edge', value: `${(houseEdge * 100).toFixed(2)}%` },
  ];
  return <SimpleTable rows={rows} />;
}

/**
 * Derive winning slot count from a payout multiplier on a European single-zero
 * wheel (37 total slots). Standard bet families map as follows:
 *   even-money (×2) → 18 slots, dozens/columns (×3) → 12 slots, single (×36) → 1 slot.
 * When an admin changes a multiplier, Math.round(WHEEL_SLOTS / multiplier) gives
 * the implied winning count so both columns stay consistent.
 */
const WHEEL_SLOTS = 37; // European single-zero roulette

function wheelProbability(multiplier: number): string {
  const winningSlots = Math.max(1, Math.floor(WHEEL_SLOTS / multiplier));
  return `${((winningSlots / WHEEL_SLOTS) * 100).toFixed(2)}%`;
}

function RouletteTable({ config }: { config: unknown }) {
  const { evenMoney, dozen, column, single } = asRoulette(config);

  const betTypes = [
    { label: 'Red / Black', probability: wheelProbability(evenMoney), multiplier: `${evenMoney}×` },
    { label: 'Odd / Even', probability: wheelProbability(evenMoney), multiplier: `${evenMoney}×` },
    { label: 'Low (1–18) / High (19–36)', probability: wheelProbability(evenMoney), multiplier: `${evenMoney}×` },
    { label: 'Dozen (1–12, 13–24, 25–36)', probability: wheelProbability(dozen), multiplier: `${dozen}×` },
    { label: 'Column', probability: wheelProbability(column), multiplier: `${column}×` },
    { label: 'Single number', probability: wheelProbability(single), multiplier: `${single}×` },
  ];

  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="border-b border-[color:var(--border)]">
          <th className="pb-2 text-left font-semibold text-[color:var(--text-muted)]">Bet Type</th>
          <th className="pb-2 text-right font-semibold text-[color:var(--text-muted)]">Probability</th>
          <th className="pb-2 text-right font-semibold text-[color:var(--text-muted)]">Payout</th>
        </tr>
      </thead>
      <tbody>
        {betTypes.map((row) => (
          <tr key={row.label} className="border-b border-[rgb(var(--border-rgb)/0.5)]">
            <td className="py-1.5 text-[color:var(--text)]">{row.label}</td>
            <td className="py-1.5 text-right text-[color:var(--text-muted)]">{row.probability}</td>
            <td className="py-1.5 text-right font-bold text-gold">{row.multiplier}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function SlotsTable({ config }: { config: unknown }) {
  const { paytable, symbols, jackpot } = asSlots(config);

  // Compute theoretical RTP
  const totalWeight = symbols.reduce((s, sym) => s + sym.weight, 0);
  const symbolProb: Record<string, number> = {};
  for (const sym of symbols) {
    symbolProb[sym.name] = sym.weight / totalWeight;
  }

  let rtp = 0;
  const rows: Array<{ combo: string; multiplier: number; prob: number }> = [];
  for (const [combo, multiplier] of Object.entries(paytable)) {
    const parts = combo.split('-');
    const prob = parts.reduce((acc, s) => acc * (symbolProb[s] ?? 0), 1);
    rows.push({ combo, multiplier, prob });
    rtp += prob * multiplier;
  }

  return (
    <div className="space-y-3">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-[color:var(--border)]">
            <th className="pb-2 text-left font-semibold text-[color:var(--text-muted)]">Symbol Combo</th>
            <th className="pb-2 text-right font-semibold text-[color:var(--text-muted)]">Multiplier</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.combo} className="border-b border-[rgb(var(--border-rgb)/0.5)]">
              <td className="py-1.5 text-[color:var(--text)]">{row.combo}</td>
              <td className="py-1.5 text-right font-bold text-gold">{row.multiplier}×</td>
            </tr>
          ))}
          {jackpot.enabled && (
            <tr className="border-b border-[rgb(var(--border-rgb)/0.5)]">
              <td className="py-1.5 text-gold/80">Jackpot (all 💎)</td>
              <td className="py-1.5 text-right font-bold text-gold">Progressive</td>
            </tr>
          )}
        </tbody>
      </table>
      <div className="flex items-center justify-between rounded-lg bg-[rgb(var(--surface-rgb)/0.5)] px-3 py-2 text-sm">
        <span className="text-[color:var(--text-muted)]">Theoretical RTP</span>
        <span className="font-bold text-gold">{(rtp * 100).toFixed(2)}%</span>
      </div>
    </div>
  );
}

function BlackjackTable({ config }: { config: unknown }) {
  const { deckCount, dealerStandsOn, blackjackPayout } = asBlackjack(config);

  const outcomes = [
    { label: 'Blackjack', result: `${blackjackPayout}:1` },
    { label: 'Win', result: '1:1' },
    { label: 'Push', result: '0 (stake returned)' },
    { label: 'Loss', result: '−1 (stake lost)' },
    { label: 'Bust', result: '−1 (stake lost)' },
  ];

  return (
    <div className="space-y-3">
      <table className="w-full text-sm">
        <thead>
          <tr className="border-b border-[color:var(--border)]">
            <th className="pb-2 text-left font-semibold text-[color:var(--text-muted)]">Outcome</th>
            <th className="pb-2 text-right font-semibold text-[color:var(--text-muted)]">Result</th>
          </tr>
        </thead>
        <tbody>
          {outcomes.map((row) => (
            <tr key={row.label} className="border-b border-[rgb(var(--border-rgb)/0.5)]">
              <td className="py-1.5 text-[color:var(--text)]">{row.label}</td>
              <td className="py-1.5 text-right font-bold text-gold">{row.result}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="rounded-lg bg-[rgb(var(--surface-rgb)/0.5)] px-3 py-2 text-sm text-[color:var(--text-muted)] space-y-1">
        <p>Dealer rules: stands on <span className="text-[color:var(--text)] font-semibold">{dealerStandsOn}</span></p>
        <p>Decks in shoe: <span className="text-[color:var(--text)] font-semibold">{deckCount}</span></p>
        <p>Hit, Stand, Double Down and Split supported.</p>
      </div>
    </div>
  );
}

function PokerTable({ config }: { config: unknown }) {
  const { smallBlind, bigBlind, rakePercent, rakeCap } = asPoker(config);
  const rows = [
    { label: 'Blinds', value: `${smallBlind} / ${bigBlind}` },
    { label: 'Table rake', value: `${(rakePercent * 100).toFixed(1)}% of each pot` },
    { label: 'Maximum rake per pot', value: `${rakeCap} cr` },
    { label: 'Card fairness', value: 'Fair shuffle — house earns rake only' },
  ];
  return <SimpleTable rows={rows} />;
}

// ---------------------------------------------------------------------------
// Shared simple 2-column table
// ---------------------------------------------------------------------------

function SimpleTable({ rows }: { rows: Array<{ label: string; value: string }> }) {
  return (
    <table className="w-full text-sm">
      <tbody>
        {rows.map((row) => (
          <tr key={row.label} className="border-b border-[rgb(var(--border-rgb)/0.5)]">
            <td className="py-1.5 text-[color:var(--text-muted)]">{row.label}</td>
            <td className="py-1.5 text-right font-bold text-gold">{row.value}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// ---------------------------------------------------------------------------
// Main PayoutTable component
// ---------------------------------------------------------------------------

export interface PayoutTableProps {
  gameSlug: string;
  config: unknown;
  /** If true, the config fetch failed and the table shows a warning instead of potentially stale defaults */
  configError?: boolean;
  /** Optional live context for dice: current target and direction from page state */
  diceContext?: { target?: number; direction?: string };
}

export function PayoutTable({ gameSlug, config, configError, diceContext }: PayoutTableProps) {
  const [open, setOpen] = useState(false);

  function renderContent() {
    if (configError) {
      return (
        <p className="text-sm text-warning">
          Could not load current configuration. Payout details are unavailable.
        </p>
      );
    }
    switch (gameSlug) {
      case 'coinflip':
        return <CoinflipTable config={config} />;
      case 'dice':
        return <DiceTable config={config} diceConfig={diceContext} />;
      case 'roulette':
        return <RouletteTable config={config} />;
      case 'slots':
        return <SlotsTable config={config} />;
      case 'blackjack':
        return <BlackjackTable config={config} />;
      case 'poker':
        return <PokerTable config={config} />;
      default:
        return <p className="text-sm text-[color:var(--text-muted)]">No payout table available for this game.</p>;
    }
  }

  return (
    <div className="rounded-xl border border-[color:var(--border)] bg-[rgb(var(--bg-rgb)/0.5)]">
      <button
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between px-4 py-3 text-sm font-medium text-[color:var(--text-muted)] transition-colors hover:text-[color:var(--text)]"
        aria-expanded={open}
      >
        <span className="flex items-center gap-2">
          <span className="text-base">ℹ</span>
          <span>Payout Table</span>
        </span>
        <motion.span
          animate={{ rotate: open ? 180 : 0 }}
          transition={{ duration: 0.2 }}
          className="text-[rgb(var(--text-muted-rgb)/0.8)]"
        >
          ▾
        </motion.span>
      </button>

      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            key="content"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.25, ease: 'easeInOut' }}
            className="overflow-hidden"
          >
            <div className="border-t border-[color:var(--border)] px-4 py-4">{renderContent()}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Hook to fetch game config from API
// ---------------------------------------------------------------------------

export function useGameConfig(gameSlug: string) {
  const [config, setConfig] = useState<unknown>(null);
  const [limits, setLimits] = useState<{ minBet: number; maxBet: number } | null>(null);
  const [error, setError] = useState<boolean>(false);

  useEffect(() => {
    let cancelled = false;
    setError(false);
    fetch(`/api/games/${gameSlug}/config`)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((data) => {
        if (!cancelled) {
          setConfig(data.parsedConfig ?? null);
          if (
            Number.isInteger(data.minBet) &&
            Number.isInteger(data.maxBet) &&
            data.minBet > 0 &&
            data.maxBet >= data.minBet
          ) {
            setLimits({ minBet: data.minBet, maxBet: data.maxBet });
          }
        }
      })
      .catch(() => {
        if (!cancelled) setError(true);
      });
    return () => { cancelled = true; };
  }, [gameSlug]);

  return { config, error, minBet: limits?.minBet, maxBet: limits?.maxBet };
}
