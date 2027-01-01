export type PredictionSide = 'BUY' | 'SELL';
export type PredictionOrderType = 'LIMIT' | 'MARKET';

export function tradeNotional(price: number, quantity: number): number {
  if (!Number.isInteger(price) || price < 1 || price > 99) throw new Error('Price must be 1–99.');
  if (!Number.isSafeInteger(quantity) || quantity <= 0) throw new Error('Quantity must be a positive integer.');
  return price * quantity;
}

export function tradeFee(notional: number, rate: number): number {
  if (!Number.isSafeInteger(notional) || notional < 0) throw new Error('Notional must be a non-negative integer.');
  if (!Number.isFinite(rate) || rate < 0.0025 || rate > 0.02) throw new Error('Trading fee must be 0.25%–2%.');
  return Math.floor(notional * rate);
}

/** Reserve enough for the limit price plus a per-contract fee ceiling. */
export function buyOrderReservation(price: number, quantity: number, rate: number): number {
  tradeNotional(price, quantity);
  tradeFee(0, rate);
  const feePerContract = Math.ceil(price * rate);
  return quantity * (price + feePerContract);
}

export function ordersCross(buyPrice: number, sellPrice: number): boolean {
  return buyPrice >= sellPrice;
}

export function restingPrice(buyPrice: number, sellPrice: number, restingSide: PredictionSide): number {
  if (!ordersCross(buyPrice, sellPrice)) throw new Error('Orders do not cross.');
  return restingSide === 'BUY' ? buyPrice : sellPrice;
}

export function marketImpliedProbability(input: {
  lastPrice: number | null;
  bestBid: number | null;
  bestAsk: number | null;
}): number | null {
  if (input.lastPrice !== null) return input.lastPrice / 100;
  if (input.bestBid !== null && input.bestAsk !== null) return (input.bestBid + input.bestAsk) / 200;
  return null;
}

export function voidRefundPerContract(outcomeCount: number): number {
  if (!Number.isInteger(outcomeCount) || outcomeCount < 2 || outcomeCount > 10) {
    throw new Error('A market requires 2–10 outcomes.');
  }
  return Math.floor(100 / outcomeCount);
}
