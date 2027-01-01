import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';

import { checkCsrf } from '@/lib/csrf';
import { mapPokerRouteError } from '@/lib/games/poker/http';
import { sendPersistentPokerChat } from '@/lib/games/poker/durable-store';
import { isAdminRole, requirePlayer } from '@/lib/session-guards';

const bodySchema = z.object({ message: z.string().trim().min(1).max(200) });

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
    const snapshot = await sendPersistentPokerChat({
      tableId,
      userId: guard.user.id,
      username: guard.user.username,
      message: parsed.data.message,
      isAdmin: isAdminRole(guard.user.role),
    });
    return NextResponse.json(snapshot);
  } catch (error) {
    return mapPokerRouteError(error);
  }
}
