import { NextResponse } from 'next/server';

import { netProfitFrom } from '@/lib/analytics';
import { readSessionRake, RiskEngine } from '@/lib/risk';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/session-guards';

/**
 * House-economy overview: totals come from the immutable ledger (BET/WIN
 * rows, with poker stack-refund flows excluded exactly like the bankroll
 * computation), poker rake retained from settled hands is added back as
 * house revenue, and per-game splits come from the realized stake and payout
 * recorded on Bet rows — the only source that also covers poker, whose pots
 * settle on player stacks instead of the ledger.
 */
export async function GET() {
  const guard = await requireAdmin();
  if (guard.response) return guard.response;

  const houseLedgerWhere = {
    type: { in: ['BET', 'WIN', 'BONUS'] as const },
    reason: { not: { startsWith: 'poker' } },
  };

  const [wageredAgg, paidOutAgg, compsAgg, sessions, pokerSessions, crashBets, predictionBetsAgg, predictionSettlementsAgg, predictionPoolsAgg, outstandingEscrow, availableBankroll] = await Promise.all([
    prisma.creditTransaction.aggregate({
      _sum: { amount: true },
      where: { ...houseLedgerWhere, type: 'BET' },
    }),
    prisma.creditTransaction.aggregate({
      _sum: { amount: true },
      where: { ...houseLedgerWhere, type: 'WIN' },
    }),
    prisma.creditTransaction.aggregate({
      _sum: { amount: true },
      where: { ...houseLedgerWhere, type: 'BONUS' },
    }),
    prisma.gameSession.findMany({
      select: {
        gameSlug: true,
        bets: { select: { amount: true, payout: true } },
      },
    }),
    prisma.gameSession.findMany({
      where: { gameSlug: 'poker' },
      select: { outcome: true },
    }),
    prisma.crashBet.findMany({ select: { amount: true, payout: true } }),
    prisma.predictionBet.aggregate({
      _sum: { amount: true, payout: true },
      _count: { _all: true },
    }),
    prisma.predictionSettlement.aggregate({
      _sum: { houseFee: true, paidOutTotal: true, refundedTotal: true },
    }),
    prisma.predictionPool.aggregate({
      where: { event: { status: { in: ['OPEN', 'PAUSED', 'CLOSED', 'RESOLVING'] } } },
      _sum: { totalStaked: true },
    }),
    RiskEngine.getOutstandingEscrow(),
    RiskEngine.getCasinoBankroll(),
  ]);

  const totalWagered = Math.abs(wageredAgg._sum.amount ?? 0);
  const totalPaidOut = Math.abs(paidOutAgg._sum.amount ?? 0);
  const pokerRake = pokerSessions.reduce((sum, s) => sum + readSessionRake(s.outcome), 0);
  const unsettledWagers = Object.values(outstandingEscrow.unsettledWagers).reduce((sum, amount) => sum + amount, 0);
  const houseRevenue = totalWagered - totalPaidOut + pokerRake - unsettledWagers;
  const comps = Math.abs(compsAgg._sum.amount ?? 0);
  const netProfit = netProfitFrom(houseRevenue, comps);

  const perGameMap: Record<string, { wagered: number; paidOut: number; rounds: number }> = {};
  for (const session of sessions) {
    if (!perGameMap[session.gameSlug]) {
      perGameMap[session.gameSlug] = { wagered: 0, paidOut: 0, rounds: 0 };
    }
    for (const bet of session.bets) {
      perGameMap[session.gameSlug].wagered += Math.abs(bet.amount);
      perGameMap[session.gameSlug].paidOut += bet.payout;
      perGameMap[session.gameSlug].rounds += 1;
    }
  }

  if (crashBets.length > 0) {
    const crashStats = perGameMap.crash ?? { wagered: 0, paidOut: 0, rounds: 0 };
    for (const bet of crashBets) {
      crashStats.wagered += bet.amount;
      crashStats.paidOut += bet.payout;
      crashStats.rounds += 1;
    }
    perGameMap.crash = crashStats;
  }
  const predictionVolume = predictionBetsAgg._sum.amount ?? 0;
  const predictionPaidOut = predictionBetsAgg._sum.payout ?? 0;
  const predictionFees = predictionSettlementsAgg._sum.houseFee ?? 0;
  const predictionRounds = predictionBetsAgg._count._all;
  const predictionCollateralLocked = predictionPoolsAgg._sum.totalStaked ?? 0;
  if (predictionVolume > 0 || predictionRounds > 0) {
    perGameMap.prediction = {
      wagered: predictionVolume,
      paidOut: predictionPaidOut,
      rounds: predictionRounds,
    };
  }

  const perGame = Object.entries(perGameMap)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([gameSlug, data]) => ({
      gameSlug,
      wagered: data.wagered,
      paidOut: data.paidOut,
      revenue: data.wagered - data.paidOut - (outstandingEscrow.unsettledWagers[gameSlug as keyof typeof outstandingEscrow.unsettledWagers] ?? 0),
      rounds: data.rounds,
    }));

  return NextResponse.json({
    totalWagered,
    totalPaidOut,
    houseRevenue,
    netProfit,
    comps,
    pokerRake,
    predictionTradeVolume: predictionVolume,
    predictionTradingFees: predictionFees,
    predictionCollateralLocked,
    unsettledWagers,
    outstandingEscrow,
    availableBankroll,
    perGame,
  });
}
