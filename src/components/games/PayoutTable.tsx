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

function DiceTable({ config, diceConfig }: { config: unknown; diceConfig?: { target?: number; direction?: string } }) {
  const { sides, houseEdge } = asDice(config);
  const target = diceConfig?.target ?? 3;
  const direction = diceConfig?.direction ?? 'over';

  // Winning outcomes on 1dN
  const totalOutcomes = sides;
  const winningOutcomes =
    direction === 'over'
      ? Math.max(0, totalOutcomes - target)
      : Math.max(0, target - 1);
  const winProbability = winningOutcomes / totalOutcomes;
  const multiplier =
    winProbability > 0
      ? parseFloat(((1 - houseEdge) / winProbability).toFixed(4))
      : 0;

  const rows = [
    { label: 'Target', value: `${direction} ${target} on 1d${sides}` },
    { label: 'Win probability', value: winProbability > 0 ? `${(winProbability * 100).toFixed(2)}%` : '—' },
    { label: 'Payout multiplier', value: multiplier > 0 ? `${multiplier}×` : '—' },
    { label: 'House edge', value: `${(houseEdge * 100).toFixed(2)}%` },
  ];
  return <SimpleTable rows={rows} />;
}

function RouletteTable({ config }: { config: unknown }) {
  const { evenMoney, dozen, column, single } = asRoulette(config);

  const betTypes = [
    { label: 'Red / Black', probability: '48.65%', multiplier: `${evenMoney}×` },
    { label: 'Odd / Even', probability: '48.65%', multiplier: `${evenMoney}×` },
    { label: 'Low (1–18) / High (19–36)', probability: '48.65%', multiplier: `${evenMoney}×` },
    { label: 'Dozen (1–12, 13–24, 25–36)', probability: '32.43%', multiplier: `${dozen}×` },
    { label: 'Column', probability: '32.43%', multiplier: `${column}×` },
    { label: 'Single number', probability: '2.70%', multiplier: `${single}×` },
  ];

  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="border-b border-white/10">
          <th className="pb-2 text-left font-semibold text-white/50">Bet Type</th>
          <th className="pb-2 text-right font-semibold text-white/50">Probability</th>
          <th className="pb-2 text-right font-semibold text-white/50">Payout</th>
        </tr>
      </thead>
      <tbody>
        {betTypes.map((row) => (
          <tr key={row.label} className="border-b border-white/5">
            <td className="py-1.5 text-white/80">{row.label}</td>
            <td className="py-1.5 text-right text-white/60">{row.probability}</td>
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
          <tr className="border-b border-white/10">
            <th className="pb-2 text-left font-semibold text-white/50">Symbol Combo</th>
            <th className="pb-2 text-right font-semibold text-white/50">Multiplier</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.combo} className="border-b border-white/5">
              <td className="py-1.5 text-white/80">{row.combo}</td>
              <td className="py-1.5 text-right font-bold text-gold">{row.multiplier}×</td>
            </tr>
          ))}
          {jackpot.enabled && (
            <tr className="border-b border-white/5">
              <td className="py-1.5 text-gold/80">Jackpot (all 💎)</td>
              <td className="py-1.5 text-right font-bold text-gold">Progressive</td>
            </tr>
          )}
        </tbody>
      </table>
      <div className="flex items-center justify-between rounded-lg bg-white/5 px-3 py-2 text-sm">
        <span className="text-white/60">Theoretical RTP</span>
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
          <tr className="border-b border-white/10">
            <th className="pb-2 text-left font-semibold text-white/50">Outcome</th>
            <th className="pb-2 text-right font-semibold text-white/50">Result</th>
          </tr>
        </thead>
        <tbody>
          {outcomes.map((row) => (
            <tr key={row.label} className="border-b border-white/5">
              <td className="py-1.5 text-white/80">{row.label}</td>
              <td className="py-1.5 text-right font-bold text-gold">{row.result}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="rounded-lg bg-white/5 px-3 py-2 text-sm text-white/60 space-y-1">
        <p>Dealer rules: stands on <span className="text-white/80 font-semibold">{dealerStandsOn}</span></p>
        <p>Decks in shoe: <span className="text-white/80 font-semibold">{deckCount}</span></p>
        <p>Hit, Stand, Double Down and Split supported.</p>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Shared simple 2-column table
// ---------------------------------------------------------------------------

function SimpleTable({ rows }: { rows: Array<{ label: string; value: string }> }) {
  return (
    <table className="w-full text-sm">
      <tbody>
        {rows.map((row) => (
          <tr key={row.label} className="border-b border-white/5">
            <td className="py-1.5 text-white/60">{row.label}</td>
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
  /** Optional live context for dice: current target and direction from page state */
  diceContext?: { target?: number; direction?: string };
}

export function PayoutTable({ gameSlug, config, diceContext }: PayoutTableProps) {
  const [open, setOpen] = useState(false);

  function renderContent() {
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
      default:
        return <p className="text-sm text-white/50">No payout table available for this game.</p>;
    }
  }

  return (
    <div className="rounded-xl border border-white/10 bg-black/30">
      <button
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center justify-between px-4 py-3 text-sm font-medium text-white/60 transition-colors hover:text-white/80"
        aria-expanded={open}
      >
        <span className="flex items-center gap-2">
          <span className="text-base">ℹ</span>
          <span>Payout Table</span>
        </span>
        <motion.span
          animate={{ rotate: open ? 180 : 0 }}
          transition={{ duration: 0.2 }}
          className="text-white/40"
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
            <div className="border-t border-white/10 px-4 py-4">{renderContent()}</div>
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

  useEffect(() => {
    let cancelled = false;
    fetch(`/api/games/${gameSlug}/config`)
      .then((r) => r.json())
      .then((data) => {
        if (!cancelled) setConfig(data.parsedConfig ?? null);
      })
      .catch(() => {/* silently fall back to null; PayoutTable uses defaults */});
    return () => { cancelled = true; };
  }, [gameSlug]);

  return config;
}
