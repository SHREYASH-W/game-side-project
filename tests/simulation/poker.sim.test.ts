import { describe, it, expect, beforeAll } from 'vitest';

import { HouseEdgeEngine, calculateTheoreticalRTP } from '@/lib/games/engine';
import { pokerConfigSchema } from '@/lib/games/config';
import { secureIntInclusive } from '@/lib/rng';

const POTS = 1_000_000;
const CONFIG = pokerConfigSchema.parse({});
const UNCAPPED_CONFIG = pokerConfigSchema.parse({ rakePercent: 0.05, rakeCap: 1_000_000 });

describe('Poker rake simulation (1,000,000 pots)', () => {
  // Pots between the 5/10 blinds and a 1,000-credit pot stay under the cap
  // with the seeded 50-credit maximum rake; an unbounded cap isolates the
  // pure percentage behaviour of the rake formula.
  let totalPot = 0;
  let totalRake = 0;

  beforeAll(() => {
    for (let i = 0; i < POTS; i++) {
      const pot = secureIntInclusive(20, 1000);
      const rake = HouseEdgeEngine.poker.rakeAmount(pot, UNCAPPED_CONFIG.rakePercent, UNCAPPED_CONFIG.rakeCap);
      totalPot += pot;
      totalRake += rake;
    }
  }, 300_000);

  it('players receive every pot credit except the rake (outcome RTP = 1 − rake rate)', () => {
    const paidToPlayers = totalPot - totalRake;
    const outcomeRTP = paidToPlayers / totalPot;
    // Flooring the rake to whole credits leaves the rate a hair under 5%,
    // so the player-side RTP sits a hair above 0.95.
    expect(outcomeRTP).toBeGreaterThan(0.9485);
    expect(outcomeRTP).toBeLessThan(0.9515);
  });

  it('effective rake rate realizes the configured 5% within flooring slack', () => {
    const rakeRate = totalRake / totalPot;
    expect(rakeRate).toBeGreaterThan(0.049);
    expect(rakeRate).toBeLessThanOrEqual(0.05);
  });
});

describe('Poker rake model — pure math', () => {
  it('rakes whole credits: floor(pot × rakePercent), capped per pot', () => {
    expect(HouseEdgeEngine.poker.rakeAmount(200, 0.05, 50)).toBe(10);
    expect(HouseEdgeEngine.poker.rakeAmount(199, 0.05, 50)).toBe(9);
    expect(HouseEdgeEngine.poker.rakeAmount(5000, 0.05, 50)).toBe(50);
    expect(HouseEdgeEngine.poker.rakeAmount(20, 0.05, 50)).toBe(1);
    expect(HouseEdgeEngine.poker.rakeAmount(15, 0.05, 50)).toBe(0);
    expect(HouseEdgeEngine.poker.rakeAmount(0, 0.05, 50)).toBe(0);
    expect(HouseEdgeEngine.poker.rakeAmount(1000, 0, 50)).toBe(0);
  });

  it('theoretical poker RTP is 1 − rakePercent, so the rake is the house edge', () => {
    expect(HouseEdgeEngine.poker.theoreticalRTP(0.05)).toBeCloseTo(0.95, 10);
    expect(calculateTheoreticalRTP('poker', CONFIG)).toBeCloseTo(0.95, 10);
  });

  it('a disabled rake keeps poker a pure player-vs-player game (RTP 1.0)', () => {
    expect(HouseEdgeEngine.poker.theoreticalRTP(0)).toBe(1);
  });
});
