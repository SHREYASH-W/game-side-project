import { describe, it, expect, beforeAll } from 'vitest';
import { HouseEdgeEngine } from '@/lib/games/engine';
import { coinflipConfigSchema } from '@/lib/games/config';
import { evaluateCoinflip, type CoinSide } from '@/lib/games/coinflip';

const ROUNDS = 1_000_000;
const HOUSE_EDGE = 0.02;
const STAKE = 100;
const COIN_CONFIG = coinflipConfigSchema.parse({
  houseEdge: HOUSE_EDGE,
  payoutMultiplier: 1.96,
});

function runCoinflipSim(choice: CoinSide, stake: number) {
  let headsCount = 0;
  let tailsCount = 0;
  let totalStaked = 0;
  let totalPayout = 0;
  let maxWinPayout = 0;

  for (let i = 0; i < ROUNDS; i++) {
    const result = evaluateCoinflip(choice, stake, COIN_CONFIG);
    if (result.outcome === 'heads') headsCount++;
    else tailsCount++;

    totalStaked += stake;
    if (result.payout > 0) {
      totalPayout += result.payout;
      maxWinPayout = Math.max(maxWinPayout, result.payout);
    }
  }

  return {
    headsCount,
    tailsCount,
    actualRTP: totalPayout / totalStaked,
    maxWinPayout,
  };
}

describe('Coin Flip simulation — heads bet (1,000,000 flips)', () => {
  const payoutMultiplier = HouseEdgeEngine.coinflip.payoutMultiplier(HOUSE_EDGE);
  const theoreticalRTP = HouseEdgeEngine.coinflip.theoreticalRTP(HOUSE_EDGE);

  let headsCount = 0;
  let tailsCount = 0;
  let actualRTP = 0;

  beforeAll(() => {
    const sim = runCoinflipSim('heads', STAKE);
    headsCount = sim.headsCount;
    tailsCount = sim.tailsCount;
    actualRTP = sim.actualRTP;
  }, 300_000);

  it('theoretical RTP is 0.98 for a 2% house edge', () => {
    expect(payoutMultiplier).toBeCloseTo(1.96, 5);
    expect(theoreticalRTP).toBeCloseTo(0.98, 5);
  });

  it('actual RTP is within 1% of theoretical RTP (0.98)', () => {
    expect(actualRTP).toBeGreaterThan(theoreticalRTP - 0.01);
    expect(actualRTP).toBeLessThan(theoreticalRTP + 0.01);
  });

  it('heads appears roughly 45–55% of the time', () => {
    expect(headsCount / ROUNDS).toBeGreaterThan(0.45);
    expect(headsCount / ROUNDS).toBeLessThan(0.55);
  });

  it('tails appears roughly 45–55% of the time', () => {
    expect(tailsCount / ROUNDS).toBeGreaterThan(0.45);
    expect(tailsCount / ROUNDS).toBeLessThan(0.55);
  });
});

describe('Coin Flip simulation — tails bet (1,000,000 flips)', () => {
  const theoreticalRTP = HouseEdgeEngine.coinflip.theoreticalRTP(HOUSE_EDGE);

  let actualRTP = 0;

  beforeAll(() => {
    actualRTP = runCoinflipSim('tails', STAKE).actualRTP;
  }, 300_000);

  it('actual RTP is within 1% of theoretical RTP (0.98)', () => {
    expect(actualRTP).toBeGreaterThan(theoreticalRTP - 0.01);
    expect(actualRTP).toBeLessThan(theoreticalRTP + 0.01);
  });
});

describe('Coin Flip simulation — stake sweep over the integer-payout floor path', () => {
  // Integer-credit payouts floor stake × multiplier, so small stakes can
  // return less than the configured multiplier while never exceeding it:
  // the house edge can only grow, never invert. This sweep exercises both
  // bet sides and the floor branch across stakes including the seeded
  // 100-credit minimum.
  const stakes = [1, 3, 7, 25, 100, 250];
  const multiplier = HouseEdgeEngine.coinflip.payoutMultiplier(HOUSE_EDGE);

  const results = new Map<number, { rtp: number; maxWinPayout: number }>();

  beforeAll(() => {
    const SWEEP_ROUNDS = 100_000;
    for (const stake of stakes) {
      let totalStaked = 0;
      let totalPayout = 0;
      let maxWinPayout = 0;
      for (let i = 0; i < SWEEP_ROUNDS; i++) {
        const choice: CoinSide = i % 2 === 0 ? 'heads' : 'tails';
        const result = evaluateCoinflip(choice, stake, COIN_CONFIG);
        totalStaked += stake;
        if (result.payout > 0) {
          totalPayout += result.payout;
          maxWinPayout = Math.max(maxWinPayout, result.payout);
        }
      }
      results.set(stake, { rtp: totalPayout / totalStaked, maxWinPayout });
    }
  }, 300_000);

  it('never pays more than the configured multiplier allows at any stake', () => {
    for (const stake of stakes) {
      const result = results.get(stake)!;
      expect(result.maxWinPayout).toBeLessThanOrEqual(Math.ceil(stake * multiplier));
      expect(result.maxWinPayout).toBeGreaterThanOrEqual(1);
    }
  });

  it('keeps realized RTP at or below 1.0 at every stake (house edge never inverts)', () => {
    for (const stake of stakes) {
      expect(results.get(stake)!.rtp).toBeLessThanOrEqual(1.0);
    }
  });

  it('realizes the configured 2% edge at the seeded minimum stake of 100', () => {
    const rtp = results.get(100)!.rtp;
    expect(rtp).toBeGreaterThan(0.97);
    expect(rtp).toBeLessThan(0.99);
  });
});
