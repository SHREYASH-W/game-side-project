import { NextResponse, type NextRequest } from 'next/server';

import { checkCsrf } from '@/lib/csrf';
import { isAdminRole, requirePlayer } from '@/lib/session-guards';
import { deletePersistentPokerTable, getPersistentPokerSnapshot } from '@/lib/games/poker/durable-store';
import { mapPokerRouteError } from '@/lib/games/poker/http';

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ tableId: string }> },
) {
  try {
    const guard = await requirePlayer();
    if (guard.response) return guard.response;
    const { tableId } = await context.params;
    const snapshot = await getPersistentPokerSnapshot(tableId, guard.user.id, isAdminRole(guard.user.role));
    return NextResponse.json(snapshot);
  } catch (error) {
    return mapPokerRouteError(error);
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ tableId: string }> },
) {
  const csrfError = checkCsrf(request);
  if (csrfError) return csrfError;

  try {
    const guard = await requirePlayer();
    if (guard.response) return guard.response;
    const { tableId } = await context.params;
    await deletePersistentPokerTable(tableId, guard.user.id, isAdminRole(guard.user.role));
    return NextResponse.json({ ok: true, deleted: true });
  } catch (error) {
    return mapPokerRouteError(error);
  }
}
