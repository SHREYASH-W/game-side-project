import { NextResponse } from 'next/server';

import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/session-guards';

export async function GET() {
  const guard = await requireAdmin();
  if (guard.response) return guard.response;

  const since24h = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const since30d = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

  const [
    totalUsers,
    approvedPlayers,
    pendingRegistrations,
    activeSessionUsers,
    creditsAllocatedAgg,
    creditsBonusAgg,
    creditsInCirculationAgg,
    creditsWageredAgg,
    creditsPaidOutAgg,
  ] = await Promise.all([
    prisma.user.count(),
    prisma.user.count({ where: { status: 'APPROVED' } }),
    prisma.user.count({ where: { status: 'PENDING' } }),
    prisma.gameSession.findMany({
      where: { startedAt: { gte: since24h } },
      select: { userId: true },
      distinct: ['userId'],
    }),
    prisma.creditTransaction.aggregate({
      _sum: { amount: true },
      where: { type: 'ALLOCATION' },
    }),
    prisma.creditTransaction.aggregate({
      _sum: { amount: true },
      where: { type: 'BONUS' },
    }),
    prisma.creditBalance.aggregate({ _sum: { balance: true } }),
    prisma.creditTransaction.aggregate({
      _sum: { amount: true },
      where: { type: 'BET' },
    }),
    prisma.creditTransaction.aggregate({
      _sum: { amount: true },
      where: { type: 'WIN' },
    }),
  ]);

  const creditsAllocated =
    Math.abs(creditsAllocatedAgg._sum.amount ?? 0) +
    Math.abs(creditsBonusAgg._sum.amount ?? 0);
  const creditsInCirculation = creditsInCirculationAgg._sum.balance ?? 0;
  const creditsWagered = Math.abs(creditsWageredAgg._sum.amount ?? 0);
  const creditsPaidOut = Math.abs(creditsPaidOutAgg._sum.amount ?? 0);
  const netMovement = creditsWagered - creditsPaidOut;

  // Per-game activity: bets per day grouped by gameSlug over last 30 days
  const recentBets = await prisma.bet.findMany({
    where: { createdAt: { gte: since30d } },
    select: {
      createdAt: true,
      session: { select: { gameSlug: true } },
    },
  });

  type DayGameKey = string;
  const activityMap: Record<DayGameKey, number> = {};
  for (const bet of recentBets) {
    const day = bet.createdAt.toISOString().slice(0, 10);
    const key = `${day}|${bet.session.gameSlug}`;
    activityMap[key] = (activityMap[key] ?? 0) + 1;
  }

  const perGameActivity = Object.entries(activityMap).map(([key, count]) => {
    const [day, gameSlug] = key.split('|');
    return { day, gameSlug, count };
  });

  return NextResponse.json({
    totalUsers,
    approvedPlayers,
    pendingRegistrations,
    activePlayers: activeSessionUsers.length,
    creditsAllocated,
    creditsInCirculation,
    creditsWagered,
    creditsPaidOut,
    netMovement,
    perGameActivity,
  });
}
