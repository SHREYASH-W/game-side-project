import { describe, it, expect, beforeAll } from 'vitest';
import { HouseEdgeEngine } from '@/lib/games/engine';
import { secureInt } from '@/lib/rng';

const ROUNDS = 100_000;
const HOUSE_EDGE = 0.02;
const STAKE = 100;

describe('Coin Flip simulation (100,000 flips)', () => {
  const payoutMultiplier = HouseEdgeEngine.coinflip.payoutMultiplier(HOUSE_EDGE);
  const theoreticalRTP = HouseEdgeEngine.coinflip.theoreticalRTP(HOUSE_EDGE);

  let headsCount = 0;
  let tailsCount = 0;
  let actualRTP = 0;

  beforeAll(() => {
    let totalStaked = 0;
    let totalPayout = 0;

    for (let i = 0; i < ROUNDS; i++) {
      const outcome = secureInt(2) === 0 ? 'heads' : 'tails';
      if (outcome === 'heads') headsCount++;
      else tailsCount++;

      totalStaked += STAKE;
      // Player always bets heads; wins when heads
      if (outcome === 'heads') {
        totalPayout += Math.floor(STAKE * payoutMultiplier);
      }
    }

    actualRTP = totalPayout / totalStaked;
  });

  it('actual RTP is within 1% of theoretical RTP (0.98)', () => {
    expect(theoreticalRTP).toBeCloseTo(0.98, 5);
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
