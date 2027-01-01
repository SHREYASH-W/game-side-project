import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';

import { checkCsrf } from '@/lib/csrf';
import { actPersistentPokerTable } from '@/lib/games/poker/durable-store';
import { mapPokerRouteError } from '@/lib/games/poker/http';
import { isAdminRole, requirePlayer } from '@/lib/session-guards';

const bodySchema = z.object({
  action: z.enum(['fold', 'check', 'call', 'bet', 'raise']),
  amount: z.number().int().nonnegative().optional().default(0),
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
    const snapshot = await actPersistentPokerTable({
      tableId,
      userId: guard.user.id,
      action: parsed.data.action,
      amount: parsed.data.amount,
      isAdmin: isAdminRole(guard.user.role),
    });
    return NextResponse.json(snapshot);
  } catch (error) {
    return mapPokerRouteError(error);
  }
}
