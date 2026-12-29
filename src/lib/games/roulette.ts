import { secureIntInclusive } from '@/lib/rng';

import { type RouletteConfig } from './config';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type BetType =
  | 'red'
  | 'black'
  | 'odd'
  | 'even'
  | 'low'
  | 'high'
  | 'dozen'
  | 'column'
  | 'single';

export interface BetInput {
  type: BetType;
  /** For 'dozen'/'column': 1|2|3; for 'single': 0-36 */
  value?: number;
  amount: number;
}

export interface BetResult {
  type: BetType;
  value?: number;
  amount: number;
  won: boolean;
  payout: number; // amount returned to player (0 if lost)
}

export interface RouletteEvaluation {
  result: number;
  color: string;
  totalStake: number;
  totalPayout: number;
  betResults: BetResult[];
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const RED_NUMBERS = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);

export function getColor(n: number): string {
  if (n === 0) return 'green';
  return RED_NUMBERS.has(n) ? 'red' : 'black';
}

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

export function validateBets(bets: BetInput[], config: RouletteConfig, minBet: number, maxBet: number): void {
  if (!bets || bets.length === 0) {
    throw new Error('At least one bet is required.');
  }

  const total = bets.reduce((sum, b) => sum + b.amount, 0);
  if (total < minBet) {
    throw new Error(`Total bet ${total} is below minimum ${minBet}.`);
  }
  if (total > maxBet) {
    throw new Error(`Total bet ${total} exceeds maximum ${maxBet}.`);
  }

  for (const bet of bets) {
    if (!Number.isInteger(bet.amount) || bet.amount <= 0) {
      throw new Error(`Bet amount must be a positive integer, got ${bet.amount}.`);
    }

    if (bet.type === 'dozen' || bet.type === 'column') {
      if (bet.value !== 1 && bet.value !== 2 && bet.value !== 3) {
        throw new Error(`${bet.type} requires value 1, 2, or 3.`);
      }
    }

    if (bet.type === 'single') {
      if (!Number.isInteger(bet.value) || (bet.value as number) < 0 || (bet.value as number) > 36) {
        throw new Error(`single bet requires value 0-36, got ${bet.value}.`);
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Spin
// ---------------------------------------------------------------------------

export function spin(): number {
  return secureIntInclusive(0, 36);
}

// ---------------------------------------------------------------------------
// Evaluate
// ---------------------------------------------------------------------------

function isWin(bet: BetInput, result: number): boolean {
  switch (bet.type) {
    case 'red':
      return result !== 0 && RED_NUMBERS.has(result);
    case 'black':
      return result !== 0 && !RED_NUMBERS.has(result);
    case 'odd':
      return result !== 0 && result % 2 === 1;
    case 'even':
      return result !== 0 && result % 2 === 0;
    case 'low':
      return result >= 1 && result <= 18;
    case 'high':
      return result >= 19 && result <= 36;
    case 'dozen': {
      const v = bet.value as 1 | 2 | 3;
      if (v === 1) return result >= 1 && result <= 12;
      if (v === 2) return result >= 13 && result <= 24;
      return result >= 25 && result <= 36;
    }
    case 'column': {
      const v = bet.value as 1 | 2 | 3;
      if (result === 0) return false;
      return result % 3 === (v === 3 ? 0 : v);
    }
    case 'single':
      return result === bet.value;
    default:
      return false;
  }
}

function getMultiplier(bet: BetInput, config: RouletteConfig): number {
  switch (bet.type) {
    case 'red':
    case 'black':
    case 'odd':
    case 'even':
    case 'low':
    case 'high':
      return config.evenMoney;
    case 'dozen':
    case 'column':
      return config.dozen; // both use the same 3x-style multiplier
    case 'single':
      return config.single;
    default:
      return 1;
  }
}

export function evaluate(bets: BetInput[], result: number, config: RouletteConfig): RouletteEvaluation {
  let totalStake = 0;
  let totalPayout = 0;
  const betResults: BetResult[] = [];

  for (const bet of bets) {
    totalStake += bet.amount;
    const won = isWin(bet, result);
    const payout = won ? Math.floor(bet.amount * getMultiplier(bet, config)) : 0;
    totalPayout += payout;

    betResults.push({ type: bet.type, value: bet.value, amount: bet.amount, won, payout });
  }

  return { result, color: getColor(result), totalStake, totalPayout, betResults };
}
