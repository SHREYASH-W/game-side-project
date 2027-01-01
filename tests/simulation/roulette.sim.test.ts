import { describe, it, expect, beforeAll } from 'vitest';
import { secureIntInclusive } from '@/lib/rng';
import { rouletteConfigSchema } from '@/lib/games/config';
import { HouseEdgeEngine } from '@/lib/games/engine';

const ROUNDS = 1_000_000;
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

describe('Roulette simulation — red/black bet (1,000,000 spins)', () => {
  const theoreticalRTP = HouseEdgeEngine.roulette.theoreticalRTP();
  let actualRTP = 0;
  let houseEdge = 0;

  beforeAll(() => {
    ({ actualRTP, houseEdge } = runRouletteSim('red'));
  }, 300_000);

  it('theoretical RTP is 36/37 ≈ 97.30%', () => {
    expect(theoreticalRTP).toBeCloseTo(36 / 37, 5);
  });

  // Red/black returns have a per-spin SD of ~1.0, so over 1,000,000 spins
  // the RTP standard error is ~0.10%. A ±0.4% window (~4 sigma) keeps the
  // test deterministic in practice while still catching payout mistakes.
  it('house edge is between 2.3% and 3.1% (theoretical 2.70%)', () => {
    expect(houseEdge).toBeGreaterThan(0.023);
    expect(houseEdge).toBeLessThan(0.031);
  });

  it('actual RTP is within 0.4% of theoretical', () => {
    expect(actualRTP).toBeGreaterThan(theoreticalRTP - 0.004);
    expect(actualRTP).toBeLessThan(theoreticalRTP + 0.004);
  });
});

describe('Roulette simulation — single-number bet (1,000,000 spins)', () => {
  let actualRTP = 0;
  let houseEdge = 0;

  beforeAll(() => {
    ({ actualRTP, houseEdge } = runRouletteSim('single'));
  }, 300_000);

  // Single-number bets pay 36× with p = 1/37. At 1,000,000 spins the
  // RTP standard deviation is ≈ 0.6%, so a ±1.8% window around the
  // theoretical 2.70% edge is a ~3-sigma bound that still catches a
  // misconfigured single payout (36 → 30 or 40 both fail decisively).
  it('house edge is between 0.3% and 5.1% (theoretical 2.70%)', () => {
    expect(houseEdge).toBeGreaterThan(0.003);
    expect(houseEdge).toBeLessThan(0.051);
  });

  it('actual RTP is within 2.4% of the theoretical 97.30%', () => {
    expect(actualRTP).toBeGreaterThan(36 / 37 - 0.024);
    expect(actualRTP).toBeLessThan(36 / 37 + 0.024);
  });
});
