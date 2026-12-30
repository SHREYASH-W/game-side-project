import { NextResponse } from 'next/server';

import { prisma } from '@/lib/prisma';
import { RiskEngine } from '@/lib/risk';
import { requireAdmin } from '@/lib/session-guards';

/**
 * Outstanding payout exposure per game plus the single-source-of-truth
 * bankroll and reserve warning from RiskEngine.
 */
export async function GET() {
  const guard = await requireAdmin();
  if (guard.response) return guard.response;

  const [reserveCheck, configs] = await Promise.all([
    RiskEngine.checkReserveThreshold(),
    prisma.gameConfig.findMany({
      where: { isEnabled: true },
      select: { gameSlug: true },
      orderBy: { gameSlug: 'asc' },
    }),
  ]);

  const perGame: Array<{ gameSlug: string; openExposure: number }> = [];
  for (const config of configs) {
    perGame.push({
      gameSlug: config.gameSlug,
      openExposure: await RiskEngine.getExposure(config.gameSlug),
    });
  }

  return NextResponse.json({
    perGame,
    totalBankroll: reserveCheck.bankroll,
    reserveWarning: reserveCheck.warning,
    reserveThreshold: reserveCheck.threshold,
  });
}
