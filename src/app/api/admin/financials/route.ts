import { NextResponse } from 'next/server';

import { prisma } from '@/lib/prisma';
import { RiskEngine } from '@/lib/risk';
import { requireAdmin } from '@/lib/session-guards';

export async function GET() {
  const guard = await requireAdmin();
  if (guard.response) return guard.response;

  const [
    distributedAgg,
    wageredAgg,
    wonAgg,
    lostAgg,
    topBalances,
    perTypeTotals,
    perGameWager,
  ] = await Promise.all([
    // distributed = ALLOCATION + BONUS
    prisma.creditTransaction.aggregate({
      _sum: { amount: true },
      where: { type: { in: ['ALLOCATION', 'BONUS'] } },
    }),
    prisma.creditTransaction.aggregate({
      _sum: { amount: true },
      where: { type: 'BET' },
    }),
    prisma.creditTransaction.aggregate({
      _sum: { amount: true },
      where: { type: 'WIN' },
    }),
    prisma.creditTransaction.aggregate({
      _sum: { amount: true },
      where: { type: 'LOSS' },
    }),
    // top 10 player balances
    prisma.creditBalance.findMany({
      orderBy: { balance: 'desc' },
      take: 10,
      select: {
        balance: true,
        user: { select: { id: true, username: true } },
      },
    }),
    // per-type totals
    prisma.creditTransaction.groupBy({
      by: ['type'],
      _sum: { amount: true },
      _count: { id: true },
    }),
    // per-game wager (BET)
    prisma.gameSession.findMany({
      select: {
        gameSlug: true,
        bets: { select: { amount: true, payout: true } },
      },
    }),
  ]);

  const distributed = Math.abs(distributedAgg._sum.amount ?? 0);
  const wagered = Math.abs(wageredAgg._sum.amount ?? 0);
  const won = Math.abs(wonAgg._sum.amount ?? 0);
  const lost = Math.abs(lostAgg._sum.amount ?? 0);
  const netMovement = wagered - won;

  const perGameMap: Record<string, { wager: number; payout: number }> = {};
  for (const session of perGameWager) {
    if (!perGameMap[session.gameSlug]) {
      perGameMap[session.gameSlug] = { wager: 0, payout: 0 };
    }
    for (const bet of session.bets) {
      perGameMap[session.gameSlug].wager += Math.abs(bet.amount);
      perGameMap[session.gameSlug].payout += bet.payout;
    }
  }

  const perGameSplit = Object.entries(perGameMap).map(([gameSlug, data]) => ({
    gameSlug,
    ...data,
  }));

  // Single source of truth for bankroll and the reserve warning, plus the
  // outstanding payout exposure for every enabled game.
  const [reserveCheck, enabledGames] = await Promise.all([
    RiskEngine.checkReserveThreshold(),
    prisma.gameConfig.findMany({
      where: { isEnabled: true },
      select: { gameSlug: true },
      orderBy: { gameSlug: 'asc' },
    }),
  ]);

  const exposureByGame: Record<string, number> = {};
  for (const game of enabledGames) {
    exposureByGame[game.gameSlug] = await RiskEngine.getExposure(game.gameSlug);
  }
  const outstandingExposure = Object.values(exposureByGame).reduce((sum, v) => sum + v, 0);

  return NextResponse.json({
    distributed,
    wagered,
    won,
    lost,
    netMovement,
    bankroll: reserveCheck.bankroll,
    reserveThreshold: reserveCheck.threshold,
    reserveWarning: reserveCheck.warning,
    outstandingExposure,
    exposureByGame,
    topPlayerBalances: topBalances.map((b) => ({
      userId: b.user.id,
      username: b.user.username,
      balance: b.balance,
    })),
    perTypeTotals: perTypeTotals.map((t) => ({
      type: t.type,
      total: Math.abs(t._sum.amount ?? 0),
      count: t._count.id,
    })),
    perGameSplit,
  });
}
