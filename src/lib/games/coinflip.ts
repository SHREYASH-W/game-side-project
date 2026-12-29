import { secureInt } from '@/lib/rng';

import { type CoinflipConfig } from './config';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type CoinSide = 'heads' | 'tails';

export interface CoinflipResult {
  outcome: CoinSide;
  won: boolean;
  payout: number; // credits returned to player (0 if lost)
}

// ---------------------------------------------------------------------------
// Flip
// ---------------------------------------------------------------------------

export function flip(): CoinSide {
  return secureInt(2) === 0 ? 'heads' : 'tails';
}

export function evaluateCoinflip(
  choice: CoinSide,
  stake: number,
  config: CoinflipConfig,
): CoinflipResult {
  const outcome = flip();
  const won = outcome === choice;
  const payout = won ? Math.max(1, Math.floor(stake * config.payoutMultiplier)) : 0;

  return { outcome, won, payout };
}
