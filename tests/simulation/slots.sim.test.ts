import { describe, it, expect, beforeAll } from 'vitest';
import { HouseEdgeEngine } from '@/lib/games/engine';
import { slotsConfigSchema } from '@/lib/games/config';
import { spin } from '@/lib/games/slots';

const ROUNDS = 100_000;
const STAKE = 100;

describe('Slots simulation (100,000 spins, default config)', () => {
  const config = slotsConfigSchema.parse({});
  const theoreticalRTP = HouseEdgeEngine.slots.theoreticalRTP(config);

  let actualRTP = 0;

  beforeAll(() => {
    let totalStaked = 0;
    let totalPayout = 0;

    for (let i = 0; i < ROUNDS; i++) {
      const result = spin(config);
      totalStaked += STAKE;
      // Mirrors the production route: payout > 0 means a winning combination
      totalPayout += result.payout > 0 ? Math.floor(STAKE * result.payout) : 0;
    }

    actualRTP = totalPayout / totalStaked;
  });

  it('theoretical RTP is approximately 95.95%', () => {
    expect(theoreticalRTP).toBeGreaterThan(0.955);
    expect(theoreticalRTP).toBeLessThan(0.965);
  });

  it('actual RTP is within 2% of theoretical RTP', () => {
    expect(actualRTP).toBeGreaterThan(theoreticalRTP - 0.02);
    expect(actualRTP).toBeLessThan(theoreticalRTP + 0.02);
  });
});
