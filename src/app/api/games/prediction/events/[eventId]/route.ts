import { NextResponse, type NextRequest } from 'next/server';

import { getPublicEvent, PredictionError } from '@/lib/games/prediction/store';
import { requirePlayer } from '@/lib/session-guards';

type Context = { params: Promise<{ eventId: string }> };

export const dynamic = 'force-dynamic';

export async function GET(_request: NextRequest, context: Context) {
  const guard = await requirePlayer();
  if (guard.response) return guard.response;
  const { eventId } = await context.params;
  try {
    return NextResponse.json(await getPublicEvent(eventId, guard.user.id), {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    if (error instanceof PredictionError) {
      return NextResponse.json(
        { error: error.code, message: error.message },
        { status: error.status },
      );
    }
    console.error('[prediction] event state failed:', error);
    return NextResponse.json(
      { error: 'event_unavailable', message: 'Event is temporarily unavailable.' },
      { status: 503 },
    );
  }
}
