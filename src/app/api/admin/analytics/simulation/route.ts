import { NextResponse } from 'next/server';

import { parseGameCustomConfig } from '@/lib/games/config';
import { calculateTheoreticalRTP } from '@/lib/games/engine';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/session-guards';

/**
 * Pure-math simulation report: the theoretical RTP the engine derives from
 * each game's current parsed configuration, with no database writes. The
 * derived house edge is 1 − RTP for every game except poker, whose rake
 * model keeps outcome RTP at 1.0.
 */
export async function GET() {
  const guard = await requireAdmin();
  if (guard.response) return guard.response;

  const configs = await prisma.gameConfig.findMany({
    orderBy: { gameSlug: 'asc' },
    select: { gameSlug: true, customConfig: true },
  });

  const games = configs.map((config) => {
    const theoreticalRTP = calculateTheoreticalRTP(
      config.gameSlug,
      parseGameCustomConfig(config.gameSlug, config.customConfig),
    );
    return {
      gameSlug: config.gameSlug,
      theoreticalRTP,
      theoreticalHouseEdge: 1 - theoreticalRTP,
    };
  });

  return NextResponse.json({ games });
}
