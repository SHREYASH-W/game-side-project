import { NextResponse } from 'next/server';

import { getPlayerBetHistory } from '@/lib/games/prediction/store';
import { requirePlayer } from '@/lib/session-guards';

export const dynamic = 'force-dynamic';

export async function GET() {
  const guard = await requirePlayer();
  if (guard.response) return guard.response;
  try {
    const history = await getPlayerBetHistory(guard.user.id);
    return NextResponse.json(history, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('[prediction] bet history failed:', error);
    return NextResponse.json(
      { error: 'history_unavailable', message: 'Bet history is temporarily unavailable.' },
      { status: 503 },
    );
  }
}
