import { redirect } from 'next/navigation';

import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { OverviewClient } from './OverviewClient';

export default async function AdminOverviewPage() {
  const session = await auth();
  if (!session?.user?.id) redirect('/login');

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
    recentBets,
    pendingUsers,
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
    prisma.bet.findMany({
      where: { createdAt: { gte: since30d } },
      select: {
        createdAt: true,
        session: { select: { gameSlug: true } },
      },
    }),
    prisma.user.findMany({
      where: { status: 'PENDING' },
      orderBy: { createdAt: 'desc' },
      take: 10,
      select: { id: true, username: true, email: true, createdAt: true },
    }),
  ]);

  const creditsAllocated =
    Math.abs(creditsAllocatedAgg._sum.amount ?? 0) +
    Math.abs(creditsBonusAgg._sum.amount ?? 0);
  const creditsInCirculation = creditsInCirculationAgg._sum.balance ?? 0;
  const creditsWagered = Math.abs(creditsWageredAgg._sum.amount ?? 0);
  const creditsPaidOut = Math.abs(creditsPaidOutAgg._sum.amount ?? 0);
  const netMovement = creditsWagered - creditsPaidOut;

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

  // Aggregate to bets per day for chart
  const betsPerDay: Record<string, number> = {};
  for (const item of perGameActivity) {
    betsPerDay[item.day] = (betsPerDay[item.day] ?? 0) + item.count;
  }

  const chartData = Object.entries(betsPerDay)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([day, bets]) => ({ day, bets }));

  const stats = {
    totalUsers,
    approvedPlayers,
    pendingRegistrations,
    activePlayers: activeSessionUsers.length,
    creditsAllocated,
    creditsInCirculation,
    creditsWagered,
    creditsPaidOut,
    netMovement,
  };

  return (
    <OverviewClient
      stats={stats}
      chartData={chartData}
      pendingUsers={pendingUsers.map((u) => ({
        id: u.id,
        username: u.username,
        email: u.email,
        createdAt: u.createdAt.toISOString(),
      }))}
    />
  );
}
