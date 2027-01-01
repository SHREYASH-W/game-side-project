import { describe, expect, it } from 'vitest';

import {
  buyOrderReservation,
  marketImpliedProbability,
  ordersCross,
  restingPrice,
  tradeFee,
  tradeNotional,
  voidRefundPerContract,
} from '../src/lib/games/prediction';

describe('prediction exchange helpers', () => {
  it('uses price-time-safe limit pricing and crossing rules', () => {
    expect(ordersCross(58, 55)).toBe(true);
    expect(ordersCross(54, 55)).toBe(false);
    expect(restingPrice(58, 55, 'SELL')).toBe(55);
    expect(restingPrice(58, 55, 'BUY')).toBe(58);
  });

  it('reserves whole-credit buy notional and a conservative fee buffer', () => {
    expect(tradeNotional(55, 2)).toBe(110);
    expect(tradeFee(110, 0.01)).toBe(1);
    expect(buyOrderReservation(55, 2, 0.01)).toBe(112);
  });

  it('derives only market-implied prices from actual book data', () => {
    expect(marketImpliedProbability({ lastPrice: 61, bestBid: 50, bestAsk: 70 })).toBe(0.61);
    expect(marketImpliedProbability({ lastPrice: null, bestBid: 50, bestAsk: 70 })).toBe(0.6);
    expect(marketImpliedProbability({ lastPrice: null, bestBid: null, bestAsk: 70 })).toBeNull();
  });

  it('void settlement returns the integer share of complete-set collateral', () => {
    expect(voidRefundPerContract(2)).toBe(50);
    expect(voidRefundPerContract(4)).toBe(25);
    expect(() => voidRefundPerContract(1)).toThrow(/2–10 outcomes/);
  });
});
