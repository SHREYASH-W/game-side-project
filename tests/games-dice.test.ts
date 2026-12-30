import { describe, it, expect } from 'vitest';
import { computeMultiplier, countWinningOutcomes, totalOutcomes, getValidTargetRange } from '../src/lib/games/dice';
import { diceConfigSchema } from '../src/lib/games/config';

const DEFAULT_CONFIG = diceConfigSchema.parse({});

describe('countWinningOutcomes', () => {
  it('counts correctly for 1d6 over 3 (4,5,6 = 3 outcomes)', () => {
    expect(countWinningOutcomes(1, 6, 'over', 3)).toBe(3);
  });

  it('counts correctly for 1d6 under 4 (1,2,3 = 3 outcomes)', () => {
    expect(countWinningOutcomes(1, 6, 'under', 4)).toBe(3);
  });

  it('counts 0 for impossible bets', () => {
    expect(countWinningOutcomes(1, 6, 'over', 6)).toBe(0);
    expect(countWinningOutcomes(1, 6, 'under', 1)).toBe(0);
  });

  it('symmetric: over N and under (max+1-N) have same count for 1d6', () => {
    for (let t = 2; t <= 5; t++) {
      const over = countWinningOutcomes(1, 6, 'over', t);
      const under = countWinningOutcomes(1, 6, 'under', 7 - t);
      expect(over).toBe(under);
    }
  });
});

describe('computeMultiplier', () => {
  it('returns at least 1.01', () => {
    // Even the most likely bet should still return >= 1.01
    for (let target = 2; target <= 5; target++) {
      const mult = computeMultiplier(1, 6, 'over', target, 0.1);
      expect(mult).toBeGreaterThanOrEqual(1.01);
    }
  });

  it('floors the multiplier to 3 decimal places, house-safe', () => {
    // over-1 on 1d6: fair 1.2 × 0.98 = 1.176 exactly — no flooring loss.
    expect(computeMultiplier(1, 6, 'over', 1, 0.02)).toBe(1.176);
    // over-3 on 1d6: fair 2 × 0.98 = 1.96 exactly.
    expect(computeMultiplier(1, 6, 'over', 3, 0.02)).toBe(1.96);
    // over-5 on 1d6: fair 6 × 0.98 = 5.88 exactly.
    expect(computeMultiplier(1, 6, 'over', 5, 0.02)).toBe(5.88);
    // under-6 on 1d6 (p = 5/6) mirrors the over-1 multiplier.
    expect(computeMultiplier(1, 6, 'under', 6, 0.02)).toBe(1.176);
  });

  it('higher probability bet has lower multiplier', () => {
    // over 1 (5/6 chance) should have lower multiplier than over 5 (1/6 chance)
    const easyMult = computeMultiplier(1, 6, 'over', 1, 0.02);
    const hardMult = computeMultiplier(1, 6, 'over', 5, 0.02);
    expect(easyMult).toBeLessThan(hardMult);
  });

  it('house edge reduces multiplier', () => {
    const noEdge = computeMultiplier(1, 6, 'over', 3, 0);
    const withEdge = computeMultiplier(1, 6, 'over', 3, 0.05);
    expect(withEdge).toBeLessThanOrEqual(noEdge);
  });

  it('multiplier is bounded by sides^diceCount', () => {
    const maxMultiplier = Math.pow(6, 1); // 1d6 = max 6 outcomes
    for (let target = 2; target <= 5; target++) {
      const mult = computeMultiplier(1, 6, 'over', target, 0);
      expect(mult).toBeLessThanOrEqual(maxMultiplier + 0.01);
    }
  });
});

describe('getValidTargetRange', () => {
  it('over range: target must be in [diceCount, diceCount*sides-1]', () => {
    const range = getValidTargetRange(1, 6, 'over');
    expect(range.min).toBe(1);
    expect(range.max).toBe(5); // max is sides-1 so at least face 6 can win
  });

  it('under range: target must be in [diceCount+1, diceCount*sides]', () => {
    const range = getValidTargetRange(1, 6, 'under');
    expect(range.min).toBe(2); // need at least face 1 to win
    expect(range.max).toBe(6);
  });

  it('2d6 over range', () => {
    const range = getValidTargetRange(2, 6, 'over');
    expect(range.min).toBe(2); // min sum = 2
    expect(range.max).toBe(11); // need at least sum 12 to win
  });
});

describe('over/under evaluation', () => {
  it('over wins when sum exceeds target', () => {
    // We test the win condition logic by analyzing outcomes
    // over 3 on 1d6: faces 4,5,6 win
    expect(countWinningOutcomes(1, 6, 'over', 3)).toBe(3);
  });

  it('under wins when sum is below target', () => {
    // under 4 on 1d6: faces 1,2,3 win
    expect(countWinningOutcomes(1, 6, 'under', 4)).toBe(3);
  });

  it('equal to target is not a win for either direction', () => {
    // over 3 does not include 3 itself; under 4 does not include 4
    const overCount = countWinningOutcomes(1, 6, 'over', 3);
    expect(overCount).toBe(3); // 4,5,6
    const underCount = countWinningOutcomes(1, 6, 'under', 4);
    expect(underCount).toBe(3); // 1,2,3
  });
});
