import { NextResponse, type NextRequest } from 'next/server';

import { checkCsrf } from '@/lib/csrf';
import { mapPokerRouteError } from '@/lib/games/poker/http';
import { startNextPersistentPokerHand } from '@/lib/games/poker/durable-store';
import { isAdminRole, requirePlayer } from '@/lib/session-guards';

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ tableId: string }> },
) {
  const csrfError = checkCsrf(request);
  if (csrfError) return csrfError;

  try {
    const guard = await requirePlayer();
    if (guard.response) return guard.response;
    const { tableId } = await context.params;
    const snapshot = await startNextPersistentPokerHand(tableId, guard.user.id, isAdminRole(guard.user.role));
    return NextResponse.json(snapshot);
  } catch (error) {
    return mapPokerRouteError(error);
  }
}
