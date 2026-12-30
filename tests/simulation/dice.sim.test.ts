import { describe, it, expect, beforeAll } from 'vitest';
import { HouseEdgeEngine } from '@/lib/games/engine';
import { secureIntInclusive } from '@/lib/rng';
import { computeMultiplier } from '@/lib/games/dice';

const ROUNDS = 100_000;
const HOUSE_EDGE = 0.02;
const STAKE = 100;
const SIDES = 6;
const DICE_COUNT = 1;

function runDiceSim(direction: 'over' | 'under', target: number) {
  const multiplier = computeMultiplier(DICE_COUNT, SIDES, direction, target, HOUSE_EDGE);
  let totalStaked = 0;
  let totalPayout = 0;

  for (let i = 0; i < ROUNDS; i++) {
    const roll = secureIntInclusive(1, SIDES);
    const won = direction === 'over' ? roll > target : roll < target;
    totalStaked += STAKE;
    if (won) totalPayout += Math.floor(STAKE * multiplier);
  }

  return totalPayout / totalStaked;
}

describe('Dice simulation — over-3 on 1d6 (100,000 rolls)', () => {
  // over-3: winning faces are 4, 5, 6 → p = 3/6 = 0.5
  const theoreticalRTP = HouseEdgeEngine.dice.theoreticalRTP(HOUSE_EDGE);
  let actualRTP = 0;

  beforeAll(() => {
    actualRTP = runDiceSim('over', 3);
  });

  it('actual RTP is within 1% of theoretical (0.98)', () => {
    expect(theoreticalRTP).toBeCloseTo(0.98, 5);
    expect(actualRTP).toBeGreaterThan(theoreticalRTP - 0.01);
    expect(actualRTP).toBeLessThan(theoreticalRTP + 0.01);
  });
});

describe('Dice simulation — under-4 on 1d6 (100,000 rolls)', () => {
  // under-4: winning faces are 1, 2, 3 → p = 3/6 = 0.5
  const theoreticalRTP = HouseEdgeEngine.dice.theoreticalRTP(HOUSE_EDGE);
  let actualRTP = 0;

  beforeAll(() => {
    actualRTP = runDiceSim('under', 4);
  });

  it('actual RTP is within 1% of theoretical (0.98)', () => {
    expect(theoreticalRTP).toBeCloseTo(0.98, 5);
    expect(actualRTP).toBeGreaterThan(theoreticalRTP - 0.01);
    expect(actualRTP).toBeLessThan(theoreticalRTP + 0.01);
  });
});

describe('Dice simulation — over-1 on 1d6 asymmetric case (100,000 rolls)', () => {
  // over-1: winning faces are 2, 3, 4, 5, 6 → p = 5/6 ≈ 0.8333
  // Fair multiplier = 1.2; house-adjusted = 1.176; floored to 2 dp = 1.17.
  // This flooring artifact reduces actual RTP to 1.17 × (5/6) ≈ 0.975,
  // about 0.5% below the nominal 2% house-edge target.
  // The floor deviation is an accepted trade-off of integer-cent multipliers.
  const flooredMultiplier = computeMultiplier(DICE_COUNT, SIDES, 'over', 1, HOUSE_EDGE);
  const winProbability = 5 / 6;
  // Floored theoretical RTP for this specific bet
  const flooredTheoreticalRTP = flooredMultiplier * winProbability;
  let actualRTP = 0;

  beforeAll(() => {
    actualRTP = runDiceSim('over', 1);
  });

  it('multiplier is floored to 1.17 (known artifact)', () => {
    expect(flooredMultiplier).toBe(1.17);
  });

  it('actual RTP is within 1% of floored theoretical (~0.975)', () => {
    expect(actualRTP).toBeGreaterThan(flooredTheoreticalRTP - 0.01);
    expect(actualRTP).toBeLessThan(flooredTheoreticalRTP + 0.01);
  });
});
