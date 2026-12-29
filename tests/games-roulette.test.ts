import { describe, it, expect } from 'vitest';
import { evaluate, validateBets, type BetInput } from '../src/lib/games/roulette';
import { rouletteConfigSchema } from '../src/lib/games/config';

const DEFAULT_CONFIG = rouletteConfigSchema.parse({});

describe('roulette evaluate', () => {
  describe('even-money bets', () => {
    it('red wins on red number', () => {
      const bets: BetInput[] = [{ type: 'red', amount: 100 }];
      const result = evaluate(bets, 1, DEFAULT_CONFIG); // 1 is red
      expect(result.betResults[0].won).toBe(true);
      expect(result.totalPayout).toBe(200); // 100 * 2
    });

    it('red loses on black number', () => {
      const bets: BetInput[] = [{ type: 'red', amount: 100 }];
      const result = evaluate(bets, 2, DEFAULT_CONFIG); // 2 is black
      expect(result.betResults[0].won).toBe(false);
      expect(result.totalPayout).toBe(0);
    });

    it('red loses on 0', () => {
      const bets: BetInput[] = [{ type: 'red', amount: 50 }];
      const result = evaluate(bets, 0, DEFAULT_CONFIG);
      expect(result.betResults[0].won).toBe(false);
    });

    it('black wins on black number', () => {
      const bets: BetInput[] = [{ type: 'black', amount: 50 }];
      const result = evaluate(bets, 2, DEFAULT_CONFIG); // 2 is black
      expect(result.betResults[0].won).toBe(true);
    });

    it('odd wins on odd number', () => {
      const bets: BetInput[] = [{ type: 'odd', amount: 10 }];
      expect(evaluate(bets, 7, DEFAULT_CONFIG).betResults[0].won).toBe(true);
      expect(evaluate(bets, 8, DEFAULT_CONFIG).betResults[0].won).toBe(false);
      expect(evaluate(bets, 0, DEFAULT_CONFIG).betResults[0].won).toBe(false);
    });

    it('even wins on even number', () => {
      const bets: BetInput[] = [{ type: 'even', amount: 10 }];
      expect(evaluate(bets, 8, DEFAULT_CONFIG).betResults[0].won).toBe(true);
      expect(evaluate(bets, 7, DEFAULT_CONFIG).betResults[0].won).toBe(false);
    });

    it('low wins on 1-18', () => {
      const bets: BetInput[] = [{ type: 'low', amount: 10 }];
      expect(evaluate(bets, 1, DEFAULT_CONFIG).betResults[0].won).toBe(true);
      expect(evaluate(bets, 18, DEFAULT_CONFIG).betResults[0].won).toBe(true);
      expect(evaluate(bets, 19, DEFAULT_CONFIG).betResults[0].won).toBe(false);
    });

    it('high wins on 19-36', () => {
      const bets: BetInput[] = [{ type: 'high', amount: 10 }];
      expect(evaluate(bets, 19, DEFAULT_CONFIG).betResults[0].won).toBe(true);
      expect(evaluate(bets, 36, DEFAULT_CONFIG).betResults[0].won).toBe(true);
      expect(evaluate(bets, 18, DEFAULT_CONFIG).betResults[0].won).toBe(false);
    });
  });

  describe('dozen bets', () => {
    it('dozen 1 wins on 1-12', () => {
      const bets: BetInput[] = [{ type: 'dozen', value: 1, amount: 10 }];
      expect(evaluate(bets, 1, DEFAULT_CONFIG).betResults[0].won).toBe(true);
      expect(evaluate(bets, 12, DEFAULT_CONFIG).betResults[0].won).toBe(true);
      expect(evaluate(bets, 13, DEFAULT_CONFIG).betResults[0].won).toBe(false);
    });

    it('dozen 1 pays 3x', () => {
      const bets: BetInput[] = [{ type: 'dozen', value: 1, amount: 50 }];
      const result = evaluate(bets, 5, DEFAULT_CONFIG);
      expect(result.totalPayout).toBe(150); // 50 * 3
    });

    it('dozen 2 wins on 13-24', () => {
      const bets: BetInput[] = [{ type: 'dozen', value: 2, amount: 10 }];
      expect(evaluate(bets, 13, DEFAULT_CONFIG).betResults[0].won).toBe(true);
      expect(evaluate(bets, 24, DEFAULT_CONFIG).betResults[0].won).toBe(true);
    });

    it('dozen 3 wins on 25-36', () => {
      const bets: BetInput[] = [{ type: 'dozen', value: 3, amount: 10 }];
      expect(evaluate(bets, 25, DEFAULT_CONFIG).betResults[0].won).toBe(true);
      expect(evaluate(bets, 36, DEFAULT_CONFIG).betResults[0].won).toBe(true);
    });
  });

  describe('single number bets', () => {
    it('single wins when result matches', () => {
      const bets: BetInput[] = [{ type: 'single', value: 7, amount: 10 }];
      expect(evaluate(bets, 7, DEFAULT_CONFIG).betResults[0].won).toBe(true);
      expect(evaluate(bets, 8, DEFAULT_CONFIG).betResults[0].won).toBe(false);
    });

    it('single pays 36x by default', () => {
      const bets: BetInput[] = [{ type: 'single', value: 17, amount: 10 }];
      const result = evaluate(bets, 17, DEFAULT_CONFIG);
      expect(result.totalPayout).toBe(360); // 10 * 36
    });

    it('single on 0 wins when result is 0', () => {
      const bets: BetInput[] = [{ type: 'single', value: 0, amount: 10 }];
      expect(evaluate(bets, 0, DEFAULT_CONFIG).betResults[0].won).toBe(true);
    });
  });

  describe('multiple bets', () => {
    it('totalStake sums all bet amounts', () => {
      const bets: BetInput[] = [
        { type: 'red', amount: 20 },
        { type: 'odd', amount: 30 },
      ];
      const result = evaluate(bets, 7, DEFAULT_CONFIG); // 7 is red and odd
      expect(result.totalStake).toBe(50);
      expect(result.totalPayout).toBe(100); // both win
    });

    it('losing bets contribute 0 payout', () => {
      const bets: BetInput[] = [
        { type: 'red', amount: 100 },
        { type: 'black', amount: 100 },
      ];
      // red wins, black loses
      const result = evaluate(bets, 1, DEFAULT_CONFIG); // 1 is red
      const redResult = result.betResults.find((b) => b.type === 'red');
      const blackResult = result.betResults.find((b) => b.type === 'black');
      expect(redResult?.won).toBe(true);
      expect(blackResult?.won).toBe(false);
      expect(blackResult?.payout).toBe(0);
    });
  });
});

describe('roulette validateBets', () => {
  it('throws for empty bets', () => {
    expect(() => validateBets([], DEFAULT_CONFIG, 1, 1000)).toThrow();
  });

  it('throws for total below minBet', () => {
    expect(() => validateBets([{ type: 'red', amount: 1 }], DEFAULT_CONFIG, 10, 1000)).toThrow();
  });

  it('throws for total above maxBet', () => {
    expect(() => validateBets([{ type: 'red', amount: 1001 }], DEFAULT_CONFIG, 1, 1000)).toThrow();
  });

  it('throws for invalid dozen value', () => {
    expect(() =>
      validateBets([{ type: 'dozen', value: 4, amount: 10 }], DEFAULT_CONFIG, 1, 1000),
    ).toThrow();
  });
});
