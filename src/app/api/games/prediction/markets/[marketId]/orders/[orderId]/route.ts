import { NextResponse, type NextRequest } from 'next/server';

import { checkCsrf } from '@/lib/csrf';
import { cancelPredictionOrder, PredictionError } from '@/lib/games/prediction/store';
import { requirePlayer } from '@/lib/session-guards';

type Context = { params: Promise<{ marketId: string; orderId: string }> };

export async function DELETE(request: NextRequest, context: Context) {
  const csrfError = checkCsrf(request);
  if (csrfError) return csrfError;
  const guard = await requirePlayer();
  if (guard.response) return guard.response;
  const { marketId, orderId } = await context.params;
  try {
    await cancelPredictionOrder({ marketId, orderId, userId: guard.user.id });
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof PredictionError) return NextResponse.json({ error: 'cancel_rejected', message: error.message }, { status: error.status });
    console.error('[prediction] cancel failed:', error);
    return NextResponse.json({ error: 'cancel_failed' }, { status: 400 });
  }
}
