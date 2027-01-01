import { describe, it, expect, beforeAll } from 'vitest';
import { HouseEdgeEngine } from '@/lib/games/engine';
import { slotsConfigSchema } from '@/lib/games/config';
import { spin } from '@/lib/games/slots';

const ROUNDS = 1_000_000;
const STAKE = 100;

describe('Slots simulation (1,000,000 spins, default config)', () => {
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
  }, 600_000);

  it('theoretical RTP is approximately 95.95%', () => {
    expect(theoreticalRTP).toBeGreaterThan(0.955);
    expect(theoreticalRTP).toBeLessThan(0.965);
  });

  // Payouts are heavy-tailed (250x jackpot), giving a per-spin SD of ~8.5
  // and an RTP standard error of ~0.85% over 1,000,000 spins. A ±3.5%
  // window (~4 sigma) avoids stochastic false failures while still detecting
  // any meaningful RTP regression.
  it('actual RTP is within 3.5% of theoretical RTP', () => {
    expect(actualRTP).toBeGreaterThan(theoreticalRTP - 0.035);
    expect(actualRTP).toBeLessThan(theoreticalRTP + 0.035);
  });

  it('realized house edge stays within 3.5% of the theoretical house edge', () => {
    const houseEdge = 1 - actualRTP;
    const theoreticalHouseEdge = 1 - theoreticalRTP;
    expect(houseEdge).toBeGreaterThan(theoreticalHouseEdge - 0.035);
    expect(houseEdge).toBeLessThan(theoreticalHouseEdge + 0.035);
  });
});
