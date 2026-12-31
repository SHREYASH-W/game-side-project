import { NextResponse, type NextRequest } from 'next/server';

import { requirePlayer } from '@/lib/session-guards';
import { getPersistentPokerSnapshot } from '@/lib/games/poker/durable-store';
import { mapPokerRouteError } from '@/lib/games/poker/http';

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ tableId: string }> },
) {
  try {
    const guard = await requirePlayer();
    if (guard.response) return guard.response;
    const { tableId } = await context.params;
    const snapshot = await getPersistentPokerSnapshot(tableId, guard.user.id);
    return NextResponse.json(snapshot);
  } catch (error) {
    return mapPokerRouteError(error);
  }
}
