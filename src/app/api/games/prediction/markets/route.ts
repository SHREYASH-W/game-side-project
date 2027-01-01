import { NextResponse } from 'next/server';

import { listMarkets } from '@/lib/games/prediction/store';
import { requirePlayer } from '@/lib/session-guards';

export const dynamic = 'force-dynamic';

export async function GET() {
  const guard = await requirePlayer();
  if (guard.response) return guard.response;
  try {
    return NextResponse.json({ markets: await listMarkets() }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('[prediction] list failed:', error);
    return NextResponse.json({ error: 'markets_unavailable', message: 'Markets are temporarily unavailable.' }, { status: 503 });
  }
}
