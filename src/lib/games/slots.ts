import { secureInt } from '@/lib/rng';

import { type SlotsConfig } from './config';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface SpinResult {
  reels: [string, string, string];
  payout: number; // multiplied payout (multiply by stake to get credits)
  jackpotHit: boolean;
}

// ---------------------------------------------------------------------------
// Weighted symbol draw
// ---------------------------------------------------------------------------

export function drawSymbol(symbols: SlotsConfig['symbols']): string {
  const totalWeight = symbols.reduce((sum, s) => sum + s.weight, 0);
  const roll = secureInt(totalWeight);

  let cumulative = 0;
  for (const symbol of symbols) {
    cumulative += symbol.weight;
    if (roll < cumulative) {
      return symbol.name;
    }
  }

  // Fallback (shouldn't happen)
  return symbols[symbols.length - 1].name;
}

// ---------------------------------------------------------------------------
// Spin
// ---------------------------------------------------------------------------

export function spinReels(config: SlotsConfig): [string, string, string] {
  return [
    drawSymbol(config.symbols),
    drawSymbol(config.symbols),
    drawSymbol(config.symbols),
  ];
}

// ---------------------------------------------------------------------------
// Payout evaluation
// ---------------------------------------------------------------------------

export function evaluatePayout(reels: [string, string, string], config: SlotsConfig): number {
  const key = reels.join('-');

  if (config.paytable[key] !== undefined) {
    return config.paytable[key];
  }

  return 0;
}

// ---------------------------------------------------------------------------
// Jackpot
// ---------------------------------------------------------------------------

export function isJackpot(reels: [string, string, string], config: SlotsConfig): boolean {
  if (!config.jackpot.enabled) return false;

  // Jackpot triggers on the highest-weight symbol triple
  const sortedByWeight = [...config.symbols].sort((a, b) => b.weight - a.weight);
  // Actually jackpot is on LOWEST weight (rarest) symbol
  const rarestSymbol = [...config.symbols].sort((a, b) => a.weight - b.weight)[0];

  const jackpotKey = `${rarestSymbol.name}-${rarestSymbol.name}-${rarestSymbol.name}`;
  return reels.join('-') === jackpotKey;
}

// ---------------------------------------------------------------------------
// Full spin with payout calculation
// ---------------------------------------------------------------------------

export function spin(config: SlotsConfig): SpinResult {
  const reels = spinReels(config);
  const payoutMultiplier = evaluatePayout(reels, config);
  const jackpotHit = isJackpot(reels, config);

  return {
    reels,
    payout: payoutMultiplier,
    jackpotHit,
  };
}

// ---------------------------------------------------------------------------
// Jackpot contribution calculation
// ---------------------------------------------------------------------------

export function computeJackpotContribution(stake: number, contributionRate: number): number {
  return Math.floor(stake * contributionRate);
}
