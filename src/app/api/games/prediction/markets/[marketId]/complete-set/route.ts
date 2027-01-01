import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';

import { checkCsrf } from '@/lib/csrf';
import { mintCompleteSets, PredictionError, redeemCompleteSets } from '@/lib/games/prediction/store';
import { requirePlayer } from '@/lib/session-guards';

type Context = { params: Promise<{ marketId: string }> };
const bodySchema = z.object({ action: z.enum(['MINT', 'REDEEM']), quantity: z.number().int().positive().max(10000), idempotencyKey: z.string().min(12).max(128) });

export async function POST(request: NextRequest, context: Context) {
  const csrfError = checkCsrf(request);
  if (csrfError) return csrfError;
  const guard = await requirePlayer();
  if (guard.response) return guard.response;
  const { marketId } = await context.params;
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'validation_failed' }, { status: 400 });
  try {
    const input = { marketId, userId: guard.user.id, quantity: parsed.data.quantity, idempotencyKey: parsed.data.idempotencyKey };
    const result = parsed.data.action === 'MINT' ? await mintCompleteSets(input) : await redeemCompleteSets(input);
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    if (error instanceof PredictionError) return NextResponse.json({ error: 'complete_set_rejected', message: error.message }, { status: error.status });
    console.error('[prediction] complete set failed:', error);
    return NextResponse.json({ error: 'complete_set_failed', message: 'Unable to process complete sets.' }, { status: 400 });
  }
}
