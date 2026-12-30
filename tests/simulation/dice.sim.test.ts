import { describe, it, expect, beforeAll } from 'vitest';
import { HouseEdgeEngine } from '@/lib/games/engine';
import { secureIntInclusive } from '@/lib/rng';
import { computeMultiplier } from '@/lib/games/dice';

const ROUNDS = 1_000_000;
const HOUSE_EDGE = 0.02;
const STAKE = 100;
const SIDES = 6;
const DICE_COUNT = 1;

function runDiceSim(direction: 'over' | 'under', target: number) {
  const multiplier = computeMultiplier(DICE_COUNT, SIDES, direction, target, HOUSE_EDGE);
  // Production pays floor(stake × multiplier) on a win — mirror that exactly.
  const payoutOnWin = Math.floor(STAKE * multiplier);
  let totalStaked = 0;
  let totalPayout = 0;

  for (let i = 0; i < ROUNDS; i++) {
    const roll = secureIntInclusive(1, SIDES);
    const won = direction === 'over' ? roll > target : roll < target;
    totalStaked += STAKE;
    if (won) totalPayout += payoutOnWin;
  }

  return { multiplier, payoutOnWin, actualRTP: totalPayout / totalStaked };
}

describe('Dice simulation — over-3 on 1d6 (1,000,000 rolls)', () => {
  // over-3: winning faces are 4, 5, 6 → p = 3/6 = 0.5
  const theoreticalRTP = HouseEdgeEngine.dice.theoreticalRTP(HOUSE_EDGE);
  let actualRTP = 0;

  beforeAll(() => {
    actualRTP = runDiceSim('over', 3).actualRTP;
  }, 300_000);

  it('actual RTP is within 1% of theoretical (0.98)', () => {
    expect(theoreticalRTP).toBeCloseTo(0.98, 5);
    expect(actualRTP).toBeGreaterThan(theoreticalRTP - 0.01);
    expect(actualRTP).toBeLessThan(theoreticalRTP + 0.01);
  });
});

describe('Dice simulation — under-4 on 1d6 (1,000,000 rolls)', () => {
  // under-4: winning faces are 1, 2, 3 → p = 3/6 = 0.5
  const theoreticalRTP = HouseEdgeEngine.dice.theoreticalRTP(HOUSE_EDGE);
  let actualRTP = 0;

  beforeAll(() => {
    actualRTP = runDiceSim('under', 4).actualRTP;
  }, 300_000);

  it('actual RTP is within 1% of theoretical (0.98)', () => {
    expect(theoreticalRTP).toBeCloseTo(0.98, 5);
    expect(actualRTP).toBeGreaterThan(theoreticalRTP - 0.01);
    expect(actualRTP).toBeLessThan(theoreticalRTP + 0.01);
  });
});

describe('Dice simulation — over-1 on 1d6 asymmetric case (1,000,000 rolls)', () => {
  // over-1: winning faces are 2, 3, 4, 5, 6 → p = 5/6 ≈ 0.8333
  // Multiplier precision is 3 dp: fair 1.2 × 0.98 = 1.176 exactly, so the
  // multiplier itself no longer skews RTP. The residual artifact is the
  // integer-credit payout floor: floor(100 × 1.176) = 117 instead of 117.6,
  // a ≤1-credit truncation per winning roll. At the seeded 100-credit
  // minimum stake that bounds the RTP gap by p / stake ≈ 0.83%.
  const sim = { multiplier: 0, payoutOnWin: 0, actualRTP: 0 };
  const winProbability = 5 / 6;
  const flooredTheoreticalRTP = Math.floor(STAKE * 1.176) / STAKE * winProbability;

  beforeAll(() => {
    const result = runDiceSim('over', 1);
    sim.multiplier = result.multiplier;
    sim.payoutOnWin = result.payoutOnWin;
    sim.actualRTP = result.actualRTP;
  }, 300_000);

  it('multiplier carries 3-decimal precision (1.176, no 2-dp floor loss)', () => {
    expect(sim.multiplier).toBe(1.176);
    expect(sim.payoutOnWin).toBe(117);
  });

  it('actual RTP is within 1% of the floored theoretical (~0.975)', () => {
    expect(sim.actualRTP).toBeGreaterThan(flooredTheoreticalRTP - 0.01);
    expect(sim.actualRTP).toBeLessThan(flooredTheoreticalRTP + 0.01);
  });
});
