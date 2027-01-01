import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';

import { checkCsrf } from '@/lib/csrf';
import { joinPersistentPokerTable } from '@/lib/games/poker/durable-store';
import { mapPokerRouteError } from '@/lib/games/poker/http';
import { isAdminRole, requirePlayer } from '@/lib/session-guards';

const bodySchema = z.object({
  buyIn: z.number().int().positive(),
  joinCode: z.string().max(32).optional(),
});

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ tableId: string }> },
) {
  const csrfError = checkCsrf(request);
  if (csrfError) return csrfError;

  try {
    const guard = await requirePlayer();
    if (guard.response) return guard.response;
    const body = await request.json().catch(() => null);
    const parsed = bodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'validation_failed', issues: parsed.error.flatten().fieldErrors },
        { status: 400 },
      );
    }

    const { tableId } = await context.params;
    const snapshot = await joinPersistentPokerTable({
      tableId,
      userId: guard.user.id,
      username: guard.user.username,
      buyIn: parsed.data.buyIn,
      joinCode: parsed.data.joinCode,
      isAdmin: isAdminRole(guard.user.role),
    });
    return NextResponse.json(snapshot);
  } catch (error) {
    return mapPokerRouteError(error);
  }
}
