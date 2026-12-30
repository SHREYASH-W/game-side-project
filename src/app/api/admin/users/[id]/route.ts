import { NextResponse, type NextRequest } from 'next/server';

import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/session-guards';

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const guard = await requireAdmin();
  if (guard.response) return guard.response;

  const { id } = await context.params;
  const user = await prisma.user.findUnique({
    where: { id },
    select: {
      id: true,
      username: true,
      email: true,
      role: true,
      status: true,
      createdAt: true,
      updatedAt: true,
      profile: {
        select: {
          displayName: true,
          avatar: true,
          totalWagered: true,
          totalWon: true,
          gamesPlayed: true,
        },
      },
      balance: { select: { balance: true, lastUpdated: true } },
    },
  });

  if (!user) {
    return NextResponse.json({ error: 'user_not_found' }, { status: 404 });
  }

  const [transactions, sessions] = await Promise.all([
    prisma.creditTransaction.findMany({
      where: { userId: id },
      orderBy: { createdAt: 'desc' },
      take: 10,
      select: {
        id: true,
        amount: true,
        type: true,
        previousBalance: true,
        newBalance: true,
        reason: true,
        createdAt: true,
      },
    }),
    prisma.gameSession.findMany({
      where: { userId: id },
      orderBy: { startedAt: 'desc' },
      take: 10,
      select: {
        id: true,
        gameSlug: true,
        startedAt: true,
        endedAt: true,
        initialBalance: true,
        finalBalance: true,
        outcome: true,
      },
    }),
  ]);

  return NextResponse.json({ user, transactions, sessions });
}
