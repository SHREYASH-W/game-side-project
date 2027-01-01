import { randomUUID } from 'crypto';
import type { Prisma, PrismaClient } from '@prisma/client';

import { CreditService } from '@/lib/credits';
import { predictionConfigSchema } from '@/lib/games/config';
import { marketImpliedProbability, buyOrderReservation, ordersCross, restingPrice, tradeFee, tradeNotional, voidRefundPerContract, type PredictionOrderType, type PredictionSide } from '@/lib/games/prediction';
import { prisma } from '@/lib/prisma';

const COMPLETE_SET_COLLATERAL = 100;
type Db = PrismaClient | Prisma.TransactionClient;

export class PredictionError extends Error {
  constructor(message: string, public readonly status = 400) {
    super(message);
    this.name = 'PredictionError';
  }
}

async function lockMarket(tx: Prisma.TransactionClient, marketId: string) {
  await tx.$queryRaw`SELECT "id" FROM "PredictionMarket" WHERE "id" = ${marketId} FOR UPDATE`;
  const market = await tx.predictionMarket.findUnique({ where: { id: marketId } });
  if (!market) throw new PredictionError('Market not found.', 404);
  return market;
}

async function advanceMarket(tx: Prisma.TransactionClient, marketId: string) {
  const market = await lockMarket(tx, marketId);
  if (market.status === 'OPEN' && new Date() >= market.closesAt) {
    return tx.predictionMarket.update({ where: { id: marketId }, data: { status: 'CLOSED' } });
  }
  return market;
}

function feeBufferPerContract(price: number, rate: number) {
  return Math.ceil(price * rate);
}

async function assertCanTrade(tx: Prisma.TransactionClient, marketId: string, userId: string) {
  const market = await advanceMarket(tx, marketId);
  const gameConfig = await tx.gameConfig.findUnique({ where: { gameSlug: 'prediction' }, select: { isEnabled: true } });
  if (!gameConfig?.isEnabled) throw new PredictionError('Prediction Exchange is disabled.', 403);
  if (market.status !== 'OPEN' || new Date() >= market.closesAt) {
    throw new PredictionError('This market is not accepting trades.', 409);
  }
  if (market.creatorId === userId || market.resolverId === userId || market.approvedById === userId) {
    throw new PredictionError('Market creators and resolution participants cannot trade this market.', 403);
  }
  return market;
}

async function assertCanRedeem(tx: Prisma.TransactionClient, marketId: string, userId: string) {
  const market = await advanceMarket(tx, marketId);
  if (market.status !== 'OPEN' || new Date() >= market.closesAt) {
    throw new PredictionError('Complete sets can only be redeemed before the market closes.', 409);
  }
  if (market.creatorId === userId || market.resolverId === userId || market.approvedById === userId) {
    throw new PredictionError('Market creators and resolution participants cannot trade this market.', 403);
  }
  return market;
}

export async function createMarket(input: {
  creatorId: string;
  question: string;
  description: string;
  category: string;
  resolutionSource: string;
  resolutionCriteria: string;
  closesAt: Date;
  resolutionDeadline: Date;
  outcomes: string[];
}) {
  if (input.closesAt <= new Date()) throw new PredictionError('Market close time must be in the future.');
  if (input.resolutionDeadline <= input.closesAt) throw new PredictionError('Resolution deadline must be after market close.');
  const labels = input.outcomes.map((value) => value.trim());
  if (labels.length < 2 || labels.length > 10 || labels.some((label) => !label) || new Set(labels.map((label) => label.toLowerCase())).size !== labels.length) {
    throw new PredictionError('Provide 2–10 distinct, non-empty outcomes.');
  }

  const id = `pm_${randomUUID()}`;
  return prisma.predictionMarket.create({
    data: {
      id,
      question: input.question.trim(),
      description: input.description.trim(),
      category: input.category,
      status: 'DRAFT',
      resolutionSource: input.resolutionSource.trim(),
      resolutionCriteria: input.resolutionCriteria.trim(),
      closesAt: input.closesAt,
      resolutionDeadline: input.resolutionDeadline,
      creatorId: input.creatorId,
      outcomes: { create: labels.map((label, sortOrder) => ({ id: `out_${randomUUID()}`, label, sortOrder })) },
    },
    include: { outcomes: { orderBy: { sortOrder: 'asc' } } },
  });
}

export async function publishMarket(marketId: string) {
  return prisma.$transaction(async (tx) => {
    const market = await lockMarket(tx, marketId);
    if (market.status !== 'DRAFT') throw new PredictionError('Only a draft market can be published.', 409);
    if (market.closesAt <= new Date()) throw new PredictionError('Market close time must be in the future.');
    return tx.predictionMarket.update({ where: { id: marketId }, data: { status: 'OPEN', opensAt: new Date() } });
  });
}

export async function listMarkets() {
  await prisma.predictionMarket.updateMany({
    where: { status: 'OPEN', closesAt: { lte: new Date() } },
    data: { status: 'CLOSED' },
  });
  const rows = await prisma.predictionMarket.findMany({
    where: { status: { in: ['OPEN', 'CLOSED', 'RESOLVING', 'DISPUTED', 'SETTLED', 'VOID'] } },
    orderBy: [{ status: 'asc' }, { closesAt: 'asc' }],
    include: {
      outcomes: { orderBy: { sortOrder: 'asc' } },
      orders: { where: { status: 'OPEN' }, orderBy: { createdAt: 'asc' }, take: 300 },
      trades: { orderBy: { createdAt: 'desc' }, take: 100 },
    },
  });

  return rows.map((market) => ({
    id: market.id,
    question: market.question,
    description: market.description,
    category: market.category,
    status: market.status,
    closesAt: market.closesAt.toISOString(),
    collateral: market.collateral,
    outcomes: market.outcomes.map((outcome) => {
      const book = market.orders.filter((order) => order.outcomeId === outcome.id);
      const bid = book.filter((order) => order.side === 'BUY').sort((a, b) => b.limitPrice - a.limitPrice || a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id))[0]?.limitPrice ?? null;
      const ask = book.filter((order) => order.side === 'SELL').sort((a, b) => a.limitPrice - b.limitPrice || a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id))[0]?.limitPrice ?? null;
      const last = market.trades.find((trade) => trade.outcomeId === outcome.id)?.price ?? null;
      return { id: outcome.id, label: outcome.label, probability: marketImpliedProbability({ lastPrice: last, bestBid: bid, bestAsk: ask }) };
    }),
    volume: market.volume,
  }));
}

export async function getMarketState(marketId: string, userId: string) {
  const market = await prisma.$transaction((tx) => advanceMarket(tx, marketId));
  if (market.status === 'DRAFT') throw new PredictionError('Market not found.', 404);

  const [fullMarket, orders, trades, positions, balance] = await Promise.all([
    prisma.predictionMarket.findUnique({ where: { id: marketId }, include: { outcomes: { orderBy: { sortOrder: 'asc' } } } }),
    prisma.predictionOrder.findMany({ where: { marketId, status: 'OPEN' }, orderBy: { createdAt: 'asc' }, take: 1000 }),
    prisma.predictionTrade.findMany({ where: { marketId }, orderBy: { createdAt: 'desc' }, take: 40, include: { outcome: { select: { label: true } }, buyer: { select: { username: true } }, seller: { select: { username: true } } } }),
    prisma.predictionPosition.findMany({ where: { marketId, userId }, include: { outcome: { select: { label: true } } } }),
    prisma.creditBalance.findUnique({ where: { userId }, select: { balance: true } }),
  ]);
  if (!fullMarket) throw new PredictionError('Market not found.', 404);

  const configRow = await prisma.gameConfig.findUnique({ where: { gameSlug: 'prediction' }, select: { customConfig: true, isEnabled: true } });
  const config = predictionConfigSchema.parse(configRow?.customConfig ?? {});
  const books = fullMarket.outcomes.map((outcome) => {
    const rows = orders.filter((order) => order.outcomeId === outcome.id);
    const bids = rows.filter((order) => order.side === 'BUY').sort((a, b) => b.limitPrice - a.limitPrice || a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id));
    const asks = rows.filter((order) => order.side === 'SELL').sort((a, b) => a.limitPrice - b.limitPrice || a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id));
    const lastPrice = trades.find((trade) => trade.outcomeId === outcome.id)?.price ?? null;
    return {
      id: outcome.id,
      label: outcome.label,
      probability: marketImpliedProbability({ lastPrice, bestBid: bids[0]?.limitPrice ?? null, bestAsk: asks[0]?.limitPrice ?? null }),
      bids: bids.slice(0, 8).map((order) => ({ price: order.limitPrice, quantity: order.remaining })),
      asks: asks.slice(0, 8).map((order) => ({ price: order.limitPrice, quantity: order.remaining })),
    };
  });

  return {
    balance: balance?.balance ?? 0,
    market: {
      id: fullMarket.id,
      question: fullMarket.question,
      description: fullMarket.description,
      category: fullMarket.category,
      status: fullMarket.status,
      isEnabled: Boolean(configRow?.isEnabled),
      resolutionSource: fullMarket.resolutionSource,
      resolutionCriteria: fullMarket.resolutionCriteria,
      resolutionEvidence: fullMarket.resolutionEvidence,
      opensAt: fullMarket.opensAt?.toISOString() ?? null,
      closesAt: fullMarket.closesAt.toISOString(),
      resolutionDeadline: fullMarket.resolutionDeadline.toISOString(),
      disputeEndsAt: fullMarket.disputeEndsAt?.toISOString() ?? null,
      collateral: fullMarket.collateral,
      tradingFeeRate: config.tradingFeeRate,
      minPrice: config.minPrice,
      maxPrice: config.maxPrice,
      outcomes: books,
    },
    positions: positions.map((position) => ({
      outcomeId: position.outcomeId,
      outcome: position.outcome.label,
      quantity: position.quantity,
      reservedQuantity: position.reservedQuantity,
      availableQuantity: position.quantity - position.reservedQuantity,
      potentialValue: position.quantity * 100,
    })),
    orders: orders.filter((order) => order.userId === userId).map((order) => ({
      id: order.id,
      outcomeId: order.outcomeId,
      side: order.side,
      orderType: order.orderType,
      limitPrice: order.limitPrice,
      quantity: order.quantity,
      remaining: order.remaining,
      reservedGold: order.reservedGold,
      createdAt: order.createdAt.toISOString(),
    })),
    recentTrades: trades.map((trade) => ({
      id: trade.id,
      outcome: trade.outcome.label,
      price: trade.price,
      quantity: trade.quantity,
      fee: trade.fee,
      buyer: trade.buyer.username,
      seller: trade.seller.username,
      createdAt: trade.createdAt.toISOString(),
    })),
    volume: fullMarket.volume,
  };
}

export async function mintCompleteSets(input: { marketId: string; userId: string; quantity: number; idempotencyKey: string }) {
  return prisma.$transaction(async (tx) => {
    const market = await assertCanTrade(tx, input.marketId, input.userId);
    if (!Number.isSafeInteger(input.quantity) || input.quantity < 1 || input.quantity > 10000) throw new PredictionError('Choose 1–10,000 complete sets.');
    const actionKey = `prediction:mint:${input.idempotencyKey}`;
    if (await tx.predictionAction.findUnique({ where: { idempotencyKey: actionKey } })) throw new PredictionError('This mint request was already processed.', 409);
    const outcomes = await tx.predictionOutcome.findMany({ where: { marketId: market.id } });
    const debit = await CreditService.adjustInTransaction(tx, {
      userId: input.userId,
      amount: -(input.quantity * COMPLETE_SET_COLLATERAL),
      type: 'BET',
      reason: `prediction:${market.id}:complete-set-mint`,
      idempotencyKey: actionKey,
    });
    if (debit.duplicate) throw new PredictionError('This mint request was already processed.', 409);
    for (const outcome of outcomes) {
      await tx.predictionPosition.upsert({
        where: { outcomeId_userId: { outcomeId: outcome.id, userId: input.userId } },
        create: { marketId: market.id, outcomeId: outcome.id, userId: input.userId, quantity: input.quantity },
        update: { quantity: { increment: input.quantity } },
      });
    }
    await tx.predictionMarket.update({ where: { id: market.id }, data: { collateral: { increment: input.quantity * COMPLETE_SET_COLLATERAL } } });
    await tx.predictionAction.create({ data: { marketId: market.id, userId: input.userId, action: 'MINT', quantity: input.quantity, idempotencyKey: actionKey } });
    return { balance: debit.newBalance, quantity: input.quantity, collateralLocked: input.quantity * COMPLETE_SET_COLLATERAL };
  });
}

export async function redeemCompleteSets(input: { marketId: string; userId: string; quantity: number; idempotencyKey: string }) {
  return prisma.$transaction(async (tx) => {
    const market = await assertCanRedeem(tx, input.marketId, input.userId);
    if (!Number.isSafeInteger(input.quantity) || input.quantity < 1 || input.quantity > 10000) throw new PredictionError('Choose 1–10,000 complete sets.');
    const actionKey = `prediction:redeem:${input.idempotencyKey}`;
    if (await tx.predictionAction.findUnique({ where: { idempotencyKey: actionKey } })) throw new PredictionError('This redeem request was already processed.', 409);
    const outcomes = await tx.predictionOutcome.findMany({ where: { marketId: market.id } });
    const positions = await tx.predictionPosition.findMany({ where: { marketId: market.id, userId: input.userId, outcomeId: { in: outcomes.map((outcome) => outcome.id) } } });
    if (positions.length !== outcomes.length || positions.some((position) => position.quantity - position.reservedQuantity < input.quantity)) {
      throw new PredictionError('A complete set requires one available contract for every outcome.');
    }
    for (const position of positions) {
      await tx.predictionPosition.update({ where: { id: position.id }, data: { quantity: { decrement: input.quantity } } });
    }
    const refund = input.quantity * COMPLETE_SET_COLLATERAL;
    const credit = await CreditService.adjustInTransaction(tx, {
      userId: input.userId,
      amount: refund,
      type: 'WIN',
      bypassMaximum: true,
      reason: `prediction:${market.id}:complete-set-redeem`,
      idempotencyKey: actionKey,
    });
    await tx.predictionMarket.update({ where: { id: market.id }, data: { collateral: { decrement: refund } } });
    await tx.predictionAction.create({ data: { marketId: market.id, userId: input.userId, action: 'REDEEM', quantity: input.quantity, idempotencyKey: actionKey } });
    return { balance: credit.newBalance, quantity: input.quantity, collateralReleased: refund };
  });
}

export async function placePredictionOrder(input: {
  marketId: string;
  outcomeId: string;
  userId: string;
  side: PredictionSide;
  orderType: PredictionOrderType;
  price: number;
  quantity: number;
  idempotencyKey: string;
}) {
  return prisma.$transaction(async (tx) => {
    const market = await assertCanTrade(tx, input.marketId, input.userId);
    const outcome = await tx.predictionOutcome.findFirst({ where: { id: input.outcomeId, marketId: market.id } });
    if (!outcome) throw new PredictionError('Outcome not found.', 404);
    const configRow = await tx.gameConfig.findUnique({ where: { gameSlug: 'prediction' } });
    const config = predictionConfigSchema.parse(configRow?.customConfig ?? {});
    if (!Number.isSafeInteger(input.quantity) || input.quantity < 1 || input.quantity > config.maxOrderSize) throw new PredictionError(`Quantity must be 1–${config.maxOrderSize}.`);
    const price = input.orderType === 'MARKET'
      ? (input.side === 'BUY' ? Math.floor(config.maxPrice * 100) : Math.ceil(config.minPrice * 100))
      : input.price;
    if (input.orderType === 'LIMIT' && (!Number.isSafeInteger(price) || price < config.minPrice * 100 || price > config.maxPrice * 100)) throw new PredictionError(`Price must be between ${config.minPrice * 100} and ${config.maxPrice * 100}.`);
    const key = `prediction:order:${input.idempotencyKey}`;
    if (await tx.predictionOrder.findUnique({ where: { idempotencyKey: key } })) throw new PredictionError('This order request was already processed.', 409);

    const ownCross = await tx.predictionOrder.findFirst({
      where: {
        marketId: market.id,
        outcomeId: outcome.id,
        userId: input.userId,
        side: input.side === 'BUY' ? 'SELL' : 'BUY',
        status: 'OPEN',
        ...(input.side === 'BUY' ? { limitPrice: { lte: price } } : { limitPrice: { gte: price } }),
      },
    });
    if (ownCross) throw new PredictionError('Your order would trade against your own resting order. Cancel or reprice it first.');

    const reservation = input.side === 'BUY' ? buyOrderReservation(price, input.quantity, config.tradingFeeRate) : 0;
    if (input.side === 'BUY') {
      const debit = await CreditService.adjustInTransaction(tx, {
        userId: input.userId,
        amount: -reservation,
        type: 'BET',
        reason: `prediction:${market.id}:order-reserve`,
        idempotencyKey: key,
      });
      if (debit.duplicate) throw new PredictionError('This order request was already processed.', 409);
    } else {
      const position = await tx.predictionPosition.findUnique({ where: { outcomeId_userId: { outcomeId: outcome.id, userId: input.userId } } });
      if (!position || position.quantity - position.reservedQuantity < input.quantity) throw new PredictionError('You must own and reserve the shares before selling them.');
      await tx.predictionPosition.update({ where: { id: position.id }, data: { reservedQuantity: { increment: input.quantity } } });
    }

    const order = await tx.predictionOrder.create({
      data: {
        id: `po_${randomUUID()}`,
        marketId: market.id,
        outcomeId: outcome.id,
        userId: input.userId,
        side: input.side,
        orderType: input.orderType,
        limitPrice: price,
        feeRate: config.tradingFeeRate,
        quantity: input.quantity,
        remaining: input.quantity,
        reservedGold: reservation,
        idempotencyKey: key,
      },
    });

    const oppositeSide = input.side === 'BUY' ? 'SELL' : 'BUY';
    const candidates = await tx.predictionOrder.findMany({
      where: {
        marketId: market.id,
        outcomeId: outcome.id,
        side: oppositeSide,
        status: 'OPEN',
        id: { not: order.id },
        userId: { not: input.userId },
        ...(input.side === 'BUY' ? { limitPrice: { lte: price } } : { limitPrice: { gte: price } }),
      },
      orderBy: input.side === 'BUY'
        ? [{ limitPrice: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }]
        : [{ limitPrice: 'desc' }, { createdAt: 'asc' }, { id: 'asc' }],
    });

    let current = order;
    let matchedQuantity = 0;
    for (const candidate of candidates) {
      if (current.remaining <= 0) break;
      const resting = await tx.predictionOrder.findUnique({ where: { id: candidate.id } });
      current = (await tx.predictionOrder.findUnique({ where: { id: order.id } }))!;
      if (!resting || resting.status !== 'OPEN' || current.remaining <= 0) continue;
      const buyOrder = current.side === 'BUY' ? current : resting;
      const sellOrder = current.side === 'SELL' ? current : resting;
      if (!ordersCross(buyOrder.limitPrice, sellOrder.limitPrice)) continue;
      const quantity = Math.min(current.remaining, resting.remaining);
      const priceAtFill = restingPrice(buyOrder.limitPrice, sellOrder.limitPrice, resting.side as PredictionSide);
      const notional = tradeNotional(priceAtFill, quantity);
      const fee = tradeFee(notional, buyOrder.feeRate);
      const buyerRemaining = buyOrder.remaining - quantity;
      const buyReserveAfter = buyerRemaining * (buyOrder.limitPrice + feeBufferPerContract(buyOrder.limitPrice, buyOrder.feeRate));
      const reserveRelease = buyOrder.reservedGold - notional - fee - buyReserveAfter;
      if (reserveRelease < 0) throw new PredictionError('Order reserve reconciliation failed.', 500);

      const tradeId = `pt_${randomUUID()}`;
      await CreditService.adjustInTransaction(tx, {
        userId: sellOrder.userId,
        amount: notional,
        type: 'WIN',
        bypassMaximum: true,
        reason: `prediction:${market.id}:trade-sale`,
        idempotencyKey: `prediction:trade-sale:${tradeId}`,
      });
      if (reserveRelease > 0) {
        await CreditService.adjustInTransaction(tx, {
          userId: buyOrder.userId,
          amount: reserveRelease,
          type: 'WIN',
          bypassMaximum: true,
          reason: `prediction:${market.id}:price-improvement`,
          idempotencyKey: `prediction:price-improvement:${tradeId}`,
        });
      }

      const sellerPosition = await tx.predictionPosition.findUnique({ where: { outcomeId_userId: { outcomeId: outcome.id, userId: sellOrder.userId } } });
      if (!sellerPosition || sellerPosition.quantity < quantity || sellerPosition.reservedQuantity < quantity) throw new PredictionError('Reserved sell shares are unavailable.', 500);
      await tx.predictionPosition.update({ where: { id: sellerPosition.id }, data: { quantity: { decrement: quantity }, reservedQuantity: { decrement: quantity } } });
      await tx.predictionPosition.upsert({
        where: { outcomeId_userId: { outcomeId: outcome.id, userId: buyOrder.userId } },
        create: { marketId: market.id, outcomeId: outcome.id, userId: buyOrder.userId, quantity },
        update: { quantity: { increment: quantity } },
      });

      const sellRemaining = sellOrder.remaining - quantity;
      await tx.predictionOrder.update({ where: { id: sellOrder.id }, data: { remaining: sellRemaining, status: sellRemaining === 0 ? 'FILLED' : 'OPEN' } });
      await tx.predictionOrder.update({ where: { id: buyOrder.id }, data: { remaining: buyerRemaining, reservedGold: buyReserveAfter, status: buyerRemaining === 0 ? 'FILLED' : 'OPEN' } });
      await tx.predictionTrade.create({
        data: {
          id: tradeId,
          marketId: market.id,
          outcomeId: outcome.id,
          buyOrderId: buyOrder.id,
          sellOrderId: sellOrder.id,
          buyerId: buyOrder.userId,
          sellerId: sellOrder.userId,
          price: priceAtFill,
          quantity,
          fee,
        },
      });
      await tx.predictionMarket.update({
        where: { id: market.id },
        data: { volume: { increment: notional }, feeCollected: { increment: fee } },
      });
      matchedQuantity += quantity;
    }

    current = (await tx.predictionOrder.findUnique({ where: { id: order.id } }))!;
    if (current.orderType === 'MARKET' && current.remaining > 0) {
      if (current.side === 'BUY' && current.reservedGold > 0) {
        await CreditService.adjustInTransaction(tx, {
          userId: current.userId,
          amount: current.reservedGold,
          type: 'WIN',
          bypassMaximum: true,
          reason: `prediction:${market.id}:unfilled-market-order`,
          idempotencyKey: `prediction:market-refund:${current.id}`,
        });
      }
      if (current.side === 'SELL') {
        await tx.predictionPosition.update({
          where: { outcomeId_userId: { outcomeId: current.outcomeId, userId: current.userId } },
          data: { reservedQuantity: { decrement: current.remaining } },
        });
      }
      current = await tx.predictionOrder.update({ where: { id: current.id }, data: { remaining: 0, reservedGold: 0, status: current.remaining === 0 ? 'FILLED' : 'CANCELLED' } });
    }

    const balance = await tx.creditBalance.findUnique({ where: { userId: input.userId }, select: { balance: true } });
    return { orderId: order.id, matchedQuantity, remaining: current.remaining, status: current.status, balance: balance?.balance ?? 0 };
  });
}

export async function cancelPredictionOrder(input: { marketId: string; userId: string; orderId: string }) {
  return prisma.$transaction(async (tx) => {
    const market = await lockMarket(tx, input.marketId);
    const order = await tx.predictionOrder.findUnique({ where: { id: input.orderId } });
    if (!order || order.marketId !== market.id || order.userId !== input.userId) throw new PredictionError('Order not found.', 404);
    if (order.status !== 'OPEN') throw new PredictionError('Order is no longer open.', 409);
    if (order.side === 'BUY' && order.reservedGold > 0) {
      await CreditService.adjustInTransaction(tx, {
        userId: order.userId,
        amount: order.reservedGold,
        type: 'WIN',
        bypassMaximum: true,
        reason: `prediction:${market.id}:order-cancel-refund`,
        idempotencyKey: `prediction:cancel-refund:${order.id}`,
      });
    } else if (order.side === 'SELL' && order.remaining > 0) {
      await tx.predictionPosition.update({
        where: { outcomeId_userId: { outcomeId: order.outcomeId, userId: order.userId } },
        data: { reservedQuantity: { decrement: order.remaining } },
      });
    }
    const cancelled = await tx.predictionOrder.update({ where: { id: order.id }, data: { status: 'CANCELLED', remaining: 0, reservedGold: 0 } });
    const balance = await tx.creditBalance.findUnique({ where: { userId: input.userId }, select: { balance: true } });
    return { order: cancelled, balance: balance?.balance ?? 0 };
  });
}

async function cancelAllMarketOrders(tx: Prisma.TransactionClient, marketId: string) {
  const orders = await tx.predictionOrder.findMany({ where: { marketId, status: 'OPEN' }, orderBy: { userId: 'asc' } });
  for (const order of orders) {
    if (order.side === 'BUY' && order.reservedGold > 0) {
      await CreditService.adjustInTransaction(tx, {
        userId: order.userId,
        amount: order.reservedGold,
        type: 'WIN',
        bypassMaximum: true,
        reason: `prediction:${marketId}:resolution-order-refund`,
        idempotencyKey: `prediction:resolution-refund:${order.id}`,
      });
    } else if (order.side === 'SELL' && order.remaining > 0) {
      await tx.predictionPosition.update({
        where: { outcomeId_userId: { outcomeId: order.outcomeId, userId: order.userId } },
        data: { reservedQuantity: { decrement: order.remaining } },
      });
    }
    await tx.predictionOrder.update({ where: { id: order.id }, data: { status: 'CANCELLED', remaining: 0, reservedGold: 0 } });
  }
}

export async function proposeMarketResolution(input: { marketId: string; adminId: string; outcomeId: string | null; isVoid: boolean; evidence: string }) {
  return prisma.$transaction(async (tx) => {
    const market = await lockMarket(tx, input.marketId);
    if (market.creatorId === input.adminId) throw new PredictionError('The market creator cannot resolve their own market.', 403);
    if (market.status !== 'CLOSED' && market.status !== 'DISPUTED') throw new PredictionError('Only a closed or disputed market can be resolved.', 409);
    if (new Date() > market.resolutionDeadline && !input.isVoid) throw new PredictionError('The resolution deadline passed; the market must be voided.', 409);
    if (input.evidence.trim().length < 8 || input.evidence.trim().length > 2000) throw new PredictionError('Provide verifiable resolution evidence.');
    if (!input.isVoid) {
      const outcome = await tx.predictionOutcome.findFirst({ where: { id: input.outcomeId ?? '', marketId: market.id } });
      if (!outcome) throw new PredictionError('Select a valid outcome.');
    } else if (input.outcomeId !== null) {
      throw new PredictionError('Void resolution must not specify a winning outcome.');
    }
    await cancelAllMarketOrders(tx, market.id);
    return tx.predictionMarket.update({
      where: { id: market.id },
      data: {
        status: 'RESOLVING',
        resolverId: input.adminId,
        approvedById: null,
        winningOutcomeId: input.outcomeId,
        resolutionEvidence: input.evidence.trim(),
        disputeEndsAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        disputeReason: null,
      },
    });
  });
}

export async function disputeMarketResolution(input: { marketId: string; adminId: string; reason: string }) {
  return prisma.$transaction(async (tx) => {
    const market = await lockMarket(tx, input.marketId);
    if (market.status !== 'RESOLVING' || !market.disputeEndsAt || new Date() >= market.disputeEndsAt) {
      throw new PredictionError('The dispute window is closed.', 409);
    }
    if (market.resolverId === input.adminId) throw new PredictionError('A resolver cannot dispute their own decision.', 403);
    return tx.predictionMarket.update({ where: { id: market.id }, data: { status: 'DISPUTED', disputeReason: input.reason.trim() } });
  });
}

export async function approveMarketResolution(input: { marketId: string; adminId: string }) {
  return prisma.$transaction(async (tx) => {
    const market = await lockMarket(tx, input.marketId);
    if (market.status !== 'RESOLVING' || !market.disputeEndsAt || new Date() < market.disputeEndsAt) {
      throw new PredictionError('Final approval is available after the 24-hour dispute window.', 409);
    }
    if (market.resolverId === input.adminId || market.creatorId === input.adminId) {
      throw new PredictionError('Final approval must come from a separate administrator.', 403);
    }
    const outcomes = await tx.predictionOutcome.findMany({ where: { marketId: market.id } });
    if (market.collateral % COMPLETE_SET_COLLATERAL !== 0) throw new PredictionError('Market collateral does not reconcile to complete sets.', 500);
    const outcomeTotals = await tx.predictionPosition.groupBy({
      by: ['outcomeId'],
      where: { marketId: market.id },
      _sum: { quantity: true },
    });
    const expectedContracts = market.collateral / COMPLETE_SET_COLLATERAL;
    for (const outcome of outcomes) {
      const actualContracts = outcomeTotals.find((total) => total.outcomeId === outcome.id)?._sum.quantity ?? 0;
      if (actualContracts !== expectedContracts) throw new PredictionError('Market share supply does not reconcile to its collateral.', 500);
    }
    let payoutPerContract = 0;
    if (market.winningOutcomeId) {
      payoutPerContract = COMPLETE_SET_COLLATERAL;
    } else {
      payoutPerContract = voidRefundPerContract(outcomes.length);
    }

    const positions = await tx.predictionPosition.findMany({ where: { marketId: market.id }, orderBy: { userId: 'asc' } });
    const payByUser = new Map<string, number>();
    for (const position of positions) {
      const winning = market.winningOutcomeId ? position.outcomeId === market.winningOutcomeId : true;
      const payout = winning ? position.quantity * payoutPerContract : 0;
      if (payout > 0) payByUser.set(position.userId, (payByUser.get(position.userId) ?? 0) + payout);
    }
    for (const [userId, payout] of payByUser) {
      await CreditService.adjustInTransaction(tx, {
        userId,
        amount: payout,
        type: 'WIN',
        bypassMaximum: true,
        reason: `prediction:${market.id}:settlement`,
        idempotencyKey: `prediction:settlement:${market.id}:${userId}`,
      });
    }

    return tx.predictionMarket.update({
      where: { id: market.id },
      data: {
        status: market.winningOutcomeId ? 'SETTLED' : 'VOID',
        approvedById: input.adminId,
        settledAt: new Date(),
        collateral: 0,
      },
    });
  });
}
