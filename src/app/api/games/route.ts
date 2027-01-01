import { NextResponse } from 'next/server';

import { prisma } from '@/lib/prisma';
import { requirePlayer } from '@/lib/session-guards';

export async function GET() {
  const guard = await requirePlayer();
  if (guard.response) return guard.response;
  const { user } = guard;

  const [games, balance] = await Promise.all([
    prisma.gameConfig.findMany({
      where: { isEnabled: true, gameSlug: { not: 'horse-racing' } },
      orderBy: { gameSlug: 'asc' },
      select: {
        gameSlug: true,
        name: true,
        isEnabled: true,
        entryFee: true,
        minBet: true,
        maxBet: true,
        payoutMultiplier: true,
      },
    }),
    prisma.creditBalance.findUnique({ where: { userId: user.id } }),
  ]);

  return NextResponse.json({
    games,
    balance: balance?.balance ?? 0,
  });
}
