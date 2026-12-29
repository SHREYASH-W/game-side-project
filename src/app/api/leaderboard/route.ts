import { NextResponse } from 'next/server';

import { prisma } from '@/lib/prisma';
import { requirePlayer } from '@/lib/session-guards';

export async function GET() {
  const guard = await requirePlayer();
  if (guard.response) return guard.response;

  const players = await prisma.playerProfile.findMany({
    orderBy: { totalWon: 'desc' },
    take: 50,
    select: {
      userId: true,
      displayName: true,
      avatar: true,
      totalWon: true,
      totalWagered: true,
      gamesPlayed: true,
      user: {
        select: {
          username: true,
        },
      },
    },
  });

  return NextResponse.json({
    leaderboard: players.map((p, i) => ({
      rank: i + 1,
      userId: p.userId,
      username: p.user.username,
      displayName: p.displayName,
      avatar: p.avatar,
      totalWon: p.totalWon,
      totalWagered: p.totalWagered,
      gamesPlayed: p.gamesPlayed,
    })),
  });
}
