import { NextResponse } from 'next/server';

import { listPublicEvents } from '@/lib/games/prediction/store';
import { requirePlayer } from '@/lib/session-guards';

export const dynamic = 'force-dynamic';

export async function GET() {
  const guard = await requirePlayer();
  if (guard.response) return guard.response;
  try {
    return NextResponse.json(await listPublicEvents(), {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    console.error('[prediction] list failed:', error);
    return NextResponse.json(
      { error: 'events_unavailable', message: 'Prediction events are temporarily unavailable.' },
      { status: 503 },
    );
  }
}
