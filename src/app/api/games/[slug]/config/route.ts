import { NextRequest, NextResponse } from 'next/server';

import { getGameConfig, GameDisabledError } from '@/lib/games/config';
import { requirePlayer } from '@/lib/session-guards';

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ slug: string }> },
) {
  const guard = await requirePlayer();
  if (guard.response) return guard.response;

  const { slug } = await params;

  try {
    const config = await getGameConfig(slug);
    return NextResponse.json({
      gameSlug: config.gameSlug,
      name: config.name,
      minBet: config.minBet,
      maxBet: config.maxBet,
      payoutMultiplier: config.payoutMultiplier,
      parsedConfig: config.parsedConfig,
    });
  } catch (err) {
    if (err instanceof GameDisabledError) {
      return NextResponse.json({ error: err.message }, { status: 404 });
    }
    return NextResponse.json({ error: 'Failed to load config' }, { status: 500 });
  }
}
