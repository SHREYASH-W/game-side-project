import { describe, expect, it } from 'vitest';

import {
  crashCashoutPayout,
  crashSeedCommitment,
  deriveCrashPoint,
  multiplierAt,
  probabilityToReach,
  secondsUntilCrash,
} from '../src/lib/games/crash';
import { crashConfigSchema } from '../src/lib/games/config';

describe('Flightline crash engine', () => {
  it('creates a stable commitment and crash point for a round', () => {
    const seed = 'a4'.repeat(32);
    expect(crashSeedCommitment(seed)).toMatch(/^[a-f0-9]{64}$/);
    expect(deriveCrashPoint(seed, 'round-1')).toBe(deriveCrashPoint(seed, 'round-1'));
    expect(deriveCrashPoint(seed, 'round-1')).not.toBe(deriveCrashPoint(seed, 'round-2'));
  });

  it('caps the outcome at the configured maximum without rounding up', () => {
    const seed = 'ff'.repeat(32);
    const point = deriveCrashPoint(seed, 'high-roll', 0.02, 2.5);
    expect(point).toBeLessThanOrEqual(2.5);
    expect(point).toBeGreaterThan(0);
  });

  it('matches the disclosed reach probability and exponential flight curve', () => {
    expect(probabilityToReach(2, 0.02)).toBeCloseTo(0.49, 12);
    const start = new Date('2027-01-01T00:00:00.000Z');
    const afterOneSecond = new Date(start.getTime() + 1000);
    expect(multiplierAt(start, afterOneSecond, Math.log(2))).toBe(2);
    expect(secondsUntilCrash(2, Math.log(2))).toBeCloseTo(1, 12);
  });

  it('returns whole-credit cashouts by flooring the payout', () => {
    expect(crashCashoutPayout(100, 1.99)).toBe(199);
    expect(crashCashoutPayout(11, 1.5)).toBe(16);
  });

  it('caps payout exposure high enough for a maximum bet at max multiplier', () => {
    // Exposure check is stake x maxMultiplier; the cap must cover a full
    // maxBet (1000) at the default 1000x max multiplier, plus headroom.
    const config = crashConfigSchema.parse({});
    expect(config.maxPayoutExposure).toBeGreaterThanOrEqual(1000 * config.maxMultiplier);
  });

  it('rejects an invalid cashout target or edge', () => {
    expect(() => probabilityToReach(0.99)).toThrow(/at least 1.00x/);
    expect(() => deriveCrashPoint('aa', 'round', 1)).toThrow(/house edge/);
    expect(() => crashCashoutPayout(1, 0.9)).toThrow(/at least 1.00x/);
  });
});
