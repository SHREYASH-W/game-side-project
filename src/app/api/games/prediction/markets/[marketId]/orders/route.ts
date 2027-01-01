import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';

import { checkCsrf } from '@/lib/csrf';
import { PredictionError, placePredictionOrder } from '@/lib/games/prediction/store';
import { requirePlayer } from '@/lib/session-guards';

type Context = { params: Promise<{ marketId: string }> };
const bodySchema = z.object({
  outcomeId: z.string().min(1).max(80),
  side: z.enum(['BUY', 'SELL']),
  orderType: z.enum(['LIMIT', 'MARKET']).default('LIMIT'),
  price: z.number().int().min(1).max(99).default(50),
  quantity: z.number().int().positive().max(10000),
  idempotencyKey: z.string().min(12).max(128),
});

export async function POST(request: NextRequest, context: Context) {
  const csrfError = checkCsrf(request);
  if (csrfError) return csrfError;
  const guard = await requirePlayer();
  if (guard.response) return guard.response;
  const { marketId } = await context.params;
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'validation_failed', issues: parsed.error.flatten().fieldErrors }, { status: 400 });
  try {
    const result = await placePredictionOrder({ ...parsed.data, marketId, userId: guard.user.id });
    return NextResponse.json(result, { status: 201, headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    if (error instanceof PredictionError) return NextResponse.json({ error: 'order_rejected', message: error.message }, { status: error.status });
    console.error('[prediction] order failed:', error);
    return NextResponse.json({ error: 'order_failed', message: 'Unable to place this order right now.' }, { status: 400 });
  }
}
