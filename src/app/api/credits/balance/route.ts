import { NextResponse } from 'next/server';

import { prisma } from '@/lib/prisma';
import { requirePlayer } from '@/lib/session-guards';

export async function GET() {
  const guard = await requirePlayer();
  if (guard.response) return guard.response;
  const user = guard.user;

  const [balance, profile] = await Promise.all([
    prisma.creditBalance.findUnique({ where: { userId: user.id } }),
    prisma.playerProfile.findUnique({ where: { userId: user.id } }),
  ]);

  return NextResponse.json({
    balance: balance?.balance ?? 0,
    totalWagered: profile?.totalWagered ?? 0,
    totalWon: profile?.totalWon ?? 0,
    gamesPlayed: profile?.gamesPlayed ?? 0,
    lastWithdrawalAt: balance?.lastWithdrawalAt ?? null,
  });
}
