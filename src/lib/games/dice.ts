import { secureIntInclusive } from '@/lib/rng';

import { type DiceConfig } from './config';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface DiceRollResult {
  dice: number[];
  sum: number;
  won: boolean;
  payout: number; // in credits (stake already multiplied)
  multiplier: number;
}

// ---------------------------------------------------------------------------
// Probability calculation
// ---------------------------------------------------------------------------

/**
 * Counts winning combinations for over/under a target when rolling
 * diceCount dice with the given number of sides.
 */
export function countWinningOutcomes(
  diceCount: number,
  sides: number,
  direction: 'over' | 'under',
  target: number,
): number {
  // Use recursive enumeration for small counts (max 6 dice * 20 sides = feasible)
  let count = 0;

  function enumerate(dieIndex: number, currentSum: number): void {
    if (dieIndex === diceCount) {
      if (direction === 'over' && currentSum > target) count++;
      if (direction === 'under' && currentSum < target) count++;
      return;
    }
    for (let face = 1; face <= sides; face++) {
      enumerate(dieIndex + 1, currentSum + face);
    }
  }

  enumerate(0, 0);
  return count;
}

export function totalOutcomes(diceCount: number, sides: number): number {
  return Math.pow(sides, diceCount);
}

/**
 * Computes the multiplier based on true probability reduced by houseEdge.
 * Returns at least 1.01.
 */
export function computeMultiplier(
  diceCount: number,
  sides: number,
  direction: 'over' | 'under',
  target: number,
  houseEdge: number,
): number {
  const winners = countWinningOutcomes(diceCount, sides, direction, target);
  const total = totalOutcomes(diceCount, sides);

  if (winners === 0) return 0; // impossible bet

  const probability = winners / total;
  const fairMultiplier = 1 / probability;
  const houseMultiplier = fairMultiplier * (1 - houseEdge);

  // Floor to 3 decimal places (house-safe: never rounds the multiplier up),
  // minimum 1.01. Three decimals keep the displayed multiplier within 0.001
  // of the exact house-adjusted payout for every probability.
  return Math.max(1.01, Math.floor(houseMultiplier * 1000) / 1000);
}

// ---------------------------------------------------------------------------
// Valid target range
// ---------------------------------------------------------------------------

export function getValidTargetRange(
  diceCount: number,
  sides: number,
  direction: 'over' | 'under',
): { min: number; max: number } {
  const minSum = diceCount; // all 1s
  const maxSum = diceCount * sides; // all max

  if (direction === 'over') {
    // Target must be at least minSum (so there's something to go over)
    // and at most maxSum - 1 (so it's possible to win)
    return { min: minSum, max: maxSum - 1 };
  } else {
    // Target must be at least minSum + 1 (so it's possible to win)
    // and at most maxSum (so there's something to go under)
    return { min: minSum + 1, max: maxSum };
  }
}

// ---------------------------------------------------------------------------
// Roll
// ---------------------------------------------------------------------------

export function rollDice(diceCount: number, sides: number): number[] {
  const results: number[] = [];
  for (let i = 0; i < diceCount; i++) {
    results.push(secureIntInclusive(1, sides));
  }
  return results;
}

// ---------------------------------------------------------------------------
// Full evaluation
// ---------------------------------------------------------------------------

export function evaluateDice(
  config: DiceConfig,
  direction: 'over' | 'under',
  target: number,
  stake: number,
): DiceRollResult {
  const range = getValidTargetRange(config.diceCount, config.sides, direction);

  if (target < range.min || target > range.max) {
    throw new Error(
      `Target ${target} is outside valid range [${range.min}, ${range.max}] for ${direction} with ${config.diceCount}d${config.sides}.`,
    );
  }

  const multiplier = computeMultiplier(config.diceCount, config.sides, direction, target, config.houseEdge);

  if (multiplier === 0) {
    throw new Error('This bet is impossible (zero probability of winning).');
  }

  const dice = rollDice(config.diceCount, config.sides);
  const sum = dice.reduce((s, d) => s + d, 0);

  const won =
    direction === 'over' ? sum > target : sum < target;

  const payout = won ? Math.max(1, Math.floor(stake * multiplier)) : 0;

  return { dice, sum, won, payout, multiplier };
}
