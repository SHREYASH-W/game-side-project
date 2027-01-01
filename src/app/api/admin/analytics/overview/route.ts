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

  const [wageredAgg, paidOutAgg, compsAgg, sessions, pokerSessions, horseBets, crashBets, predictionMetrics, predictionTradeCount, outstandingEscrow, availableBankroll] = await Promise.all([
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
    prisma.horseRaceBet.findMany({ select: { amount: true, payout: true } }),
    prisma.crashBet.findMany({ select: { amount: true, payout: true } }),
    prisma.predictionMarket.aggregate({
      _sum: { volume: true, feeCollected: true, collateral: true },
    }),
    prisma.predictionTrade.count(),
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

  if (horseBets.length > 0) {
    const horseStats = perGameMap['horse-racing'] ?? { wagered: 0, paidOut: 0, rounds: 0 };
    for (const bet of horseBets) {
      horseStats.wagered += bet.amount;
      horseStats.paidOut += bet.payout;
      horseStats.rounds += 1;
    }
    perGameMap['horse-racing'] = horseStats;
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
  const predictionVolume = predictionMetrics._sum.volume ?? 0;
  const predictionFees = predictionMetrics._sum.feeCollected ?? 0;
  if (predictionVolume > 0) {
    perGameMap.prediction = { wagered: predictionVolume, paidOut: predictionVolume - predictionFees, rounds: predictionTradeCount };
  }

  const perGame = Object.entries(perGameMap)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([gameSlug, data]) => ({
      gameSlug,
      wagered: data.wagered,
      paidOut: data.paidOut,
      revenue: data.wagered - data.paidOut - (gameSlug === 'prediction' ? 0 : (outstandingEscrow.unsettledWagers[gameSlug as keyof typeof outstandingEscrow.unsettledWagers] ?? 0)),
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
    predictionCollateralLocked: predictionMetrics._sum.collateral ?? 0,
    unsettledWagers,
    outstandingEscrow,
    availableBankroll,
    perGame,
  });
}
