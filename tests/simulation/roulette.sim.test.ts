import { describe, it, expect, beforeAll } from 'vitest';
import { secureIntInclusive } from '@/lib/rng';
import { rouletteConfigSchema } from '@/lib/games/config';

const ROUNDS = 100_000;
const STAKE = 100;

const RED_NUMBERS = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);

function runRouletteSim(betType: 'red' | 'single') {
  const config = rouletteConfigSchema.parse({});
  let totalStaked = 0;
  let totalPayout = 0;

  for (let i = 0; i < ROUNDS; i++) {
    const result = secureIntInclusive(0, 36);
    totalStaked += STAKE;

    if (betType === 'red') {
      const won = result !== 0 && RED_NUMBERS.has(result);
      if (won) totalPayout += STAKE * config.evenMoney;
    } else {
      // bet on single number 7
      const won = result === 7;
      if (won) totalPayout += STAKE * config.single;
    }
  }

  const actualRTP = totalPayout / totalStaked;
  const houseEdge = 1 - actualRTP;
  return { actualRTP, houseEdge };
}

describe('Roulette simulation — red/black bet (100,000 spins)', () => {
  let houseEdge = 0;

  beforeAll(() => {
    ({ houseEdge } = runRouletteSim('red'));
  });

  it('house edge is between 2.0% and 3.5%', () => {
    expect(houseEdge).toBeGreaterThan(0.02);
    expect(houseEdge).toBeLessThan(0.035);
  });
});

describe('Roulette simulation — single-number bet (100,000 spins)', () => {
  let houseEdge = 0;

  beforeAll(() => {
    ({ houseEdge } = runRouletteSim('single'));
  });

  // Single-number bets have high variance (p=1/37 ≈ 2.70%) at 100k spins
  // (std dev of RTP ≈ 1.85%). Theoretical HE = 2.70%.
  // 4-sigma below the mean: 2.70% - 4×1.85% ≈ -4.7%, so lower bound is -0.04.
  // 4-sigma above the mean: 2.70% + 4×1.85% ≈ 10.1%, kept at 7% (conservative).
  it('house edge is between -4% and 7%', () => {
    expect(houseEdge).toBeGreaterThan(-0.04);
    expect(houseEdge).toBeLessThan(0.07);
  });
});
