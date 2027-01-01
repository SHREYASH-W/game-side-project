import { describe, expect, it } from 'vitest';

import {
  RACE_HORSES,
  calculateHorseProbabilities,
  deriveRaceFinishOrder,
  raceSeedCommitment,
  settleHorseWagers,
  weightedFinishOrder,
  type HorseWager,
} from '../src/lib/games/horse-racing';

describe('horse racing engine', () => {
  it('samples a complete Plackett–Luce order without replacement', () => {
    const samples = [0.99, 0.5, 0.2, 0.8, 0.1, 0];
    const order = weightedFinishOrder(RACE_HORSES, (draw) => samples[draw % samples.length]);
    expect(order).toHaveLength(RACE_HORSES.length);
    expect(new Set(order).size).toBe(RACE_HORSES.length);
    expect(order.every((id) => RACE_HORSES.some((horse) => horse.id === id))).toBe(true);
  });

  it('matches first-place probabilities to published weights', () => {
    const probabilities = calculateHorseProbabilities(RACE_HORSES);
    const sum = RACE_HORSES.reduce((total, horse) => total + horse.weight, 0);
    for (const horse of RACE_HORSES) {
      expect(probabilities.win.get(horse.id)).toBeCloseTo(horse.weight / sum, 10);
    }
    expect([...probabilities.place.values()].reduce((a, b) => a + b, 0)).toBeCloseTo(2, 10);
    expect([...probabilities.show.values()].reduce((a, b) => a + b, 0)).toBeCloseTo(3, 10);
  });

  it('derives a stable, verifiable order from the committed seed', () => {
    const seed = '8f'.repeat(32);
    const first = deriveRaceFinishOrder(seed, 'race-a', RACE_HORSES);
    expect(deriveRaceFinishOrder(seed, 'race-a', RACE_HORSES)).toEqual(first);
    expect(deriveRaceFinishOrder(seed, 'race-b', RACE_HORSES)).not.toEqual(first);
    expect(raceSeedCommitment(seed)).toMatch(/^[a-f0-9]{64}$/);
  });

  it('pays each pari-mutuel pool proportionally after a 4% takeout', () => {
    const order = ['silver-comet', 'golden-standard', 'velvet-thunder', 'desert-crown'];
    const wagers: HorseWager[] = [
      { id: 'w1', betType: 'WIN', selection: 'silver-comet', amount: 30 },
      { id: 'w2', betType: 'WIN', selection: 'silver-comet', amount: 10 },
      { id: 'w3', betType: 'WIN', selection: 'golden-standard', amount: 60 },
      { id: 'p1', betType: 'PLACE', selection: 'golden-standard', amount: 50 },
    ];
    const result = settleHorseWagers(wagers, order, {}, 0.04);
    expect(result.poolTotals.WIN).toBe(100);
    expect(result.houseCommission.WIN).toBe(4);
    expect(result.payouts.w1).toBe(72);
    expect(result.payouts.w2).toBe(24);
    expect(result.payouts.w3).toBeUndefined();
    expect(result.poolTotals.PLACE).toBe(50);
    expect(result.houseCommission.PLACE).toBe(2);
    expect(result.payouts.p1).toBe(48);
  });

  it('carries an unhit pool forward without taking commission', () => {
    const wagers: HorseWager[] = [
      { id: 'w1', betType: 'WIN', selection: 'golden-standard', amount: 125 },
    ];
    const result = settleHorseWagers(wagers, ['silver-comet', 'velvet-thunder'], { WIN: 80 }, 0.04);
    expect(result.poolTotals.WIN).toBe(205);
    expect(result.rolloverPools.WIN).toBe(205);
    expect(result.houseCommission.WIN).toBe(0);
  });

  it('settles exacta only when first and second are predicted in order', () => {
    const wagers: HorseWager[] = [
      { id: 'e1', betType: 'EXACTA', selection: ['silver-comet', 'golden-standard'], amount: 10 },
      { id: 'e2', betType: 'EXACTA', selection: ['golden-standard', 'silver-comet'], amount: 10 },
    ];
    const result = settleHorseWagers(wagers, ['silver-comet', 'golden-standard'], {}, 0.04);
    expect(result.payouts.e1).toBe(20);
    expect(result.payouts.e2).toBeUndefined();
  });

  it('rejects an invalid takeout rate and invalid random source', () => {
    expect(() => settleHorseWagers([], ['a', 'b'], {}, 0.1)).toThrow(/2% and 6%/);
    expect(() => weightedFinishOrder(RACE_HORSES, () => 1)).toThrow(/\[0, 1\)/);
  });
});
