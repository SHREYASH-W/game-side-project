import { NextResponse } from 'next/server';

import { netProfitFrom } from '@/lib/analytics';
import { readSessionRake } from '@/lib/risk';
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

  const [wageredAgg, paidOutAgg, compsAgg, sessions, pokerSessions] = await Promise.all([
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
  ]);

  const totalWagered = Math.abs(wageredAgg._sum.amount ?? 0);
  const totalPaidOut = Math.abs(paidOutAgg._sum.amount ?? 0);
  const pokerRake = pokerSessions.reduce((sum, s) => sum + readSessionRake(s.outcome), 0);
  const houseRevenue = totalWagered - totalPaidOut + pokerRake;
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

  const perGame = Object.entries(perGameMap)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([gameSlug, data]) => ({
      gameSlug,
      wagered: data.wagered,
      paidOut: data.paidOut,
      revenue: data.wagered - data.paidOut,
      rounds: data.rounds,
    }));

  return NextResponse.json({
    totalWagered,
    totalPaidOut,
    houseRevenue,
    netProfit,
    comps,
    pokerRake,
    perGame,
  });
}
