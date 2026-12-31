import { NextResponse, type NextRequest } from 'next/server';

import { checkCsrf } from '@/lib/csrf';
import { leavePersistentPokerTable } from '@/lib/games/poker/durable-store';
import { mapPokerRouteError } from '@/lib/games/poker/http';
import { requirePlayer } from '@/lib/session-guards';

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
    await leavePersistentPokerTable(tableId, guard.user.id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return mapPokerRouteError(error);
  }
}
