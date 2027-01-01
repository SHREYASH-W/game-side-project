import { NextResponse, type NextRequest } from 'next/server';

import { PredictionError, getMarketState } from '@/lib/games/prediction/store';
import { requirePlayer } from '@/lib/session-guards';

type Context = { params: Promise<{ marketId: string }> };

export async function GET(_request: NextRequest, context: Context) {
  const guard = await requirePlayer();
  if (guard.response) return guard.response;
  const { marketId } = await context.params;
  try {
    return NextResponse.json(await getMarketState(marketId, guard.user.id), { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    if (error instanceof PredictionError) return NextResponse.json({ error: 'market_unavailable', message: error.message }, { status: error.status });
    console.error('[prediction] market state failed:', error);
    return NextResponse.json({ error: 'market_unavailable', message: 'Market is temporarily unavailable.' }, { status: 503 });
  }
}
