import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';

import { mapGameError } from '@/lib/games/response';
import { placeBet, PredictionError } from '@/lib/games/prediction/store';
import { requirePlayer } from '@/lib/session-guards';

type Context = { params: Promise<{ eventId: string }> };

const bodySchema = z.object({
  side: z.enum(['YES', 'NO']),
  amount: z.number().int().positive().max(100_000_000),
  idempotencyKey: z.string().trim().min(1).max(100),
});

export async function POST(request: NextRequest, context: Context) {
  const guard = await requirePlayer();
  if (guard.response) return guard.response;
  const { eventId } = await context.params;

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'validation_failed', issues: parsed.error.flatten().fieldErrors },
      { status: 400 },
    );
  }

  try {
    const result = await placeBet({
      eventId,
      userId: guard.user.id,
      side: parsed.data.side,
      amount: parsed.data.amount,
      idempotencyKey: parsed.data.idempotencyKey,
    });
    return NextResponse.json(
      {
        duplicate: result.duplicate,
        bet: {
          id: result.bet.id,
          eventId: result.bet.eventId,
          side: result.bet.side,
          amount: result.bet.amount,
          status: result.bet.status,
          payout: result.bet.payout,
          createdAt: result.bet.createdAt.toISOString(),
        },
        balance: result.balance,
        pools: result.pools,
        estimate: result.estimate,
      },
      { status: result.duplicate ? 200 : 201 },
    );
  } catch (error) {
    if (error instanceof PredictionError) {
      return NextResponse.json(
        { error: error.code, message: error.message },
        { status: error.status },
      );
    }
    return mapGameError(error);
  }
}
