import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';

import { recordAdminAction } from '@/lib/admin-audit';
import { assertSameOrigin } from '@/lib/csrf';
import { approveMarketResolution, disputeMarketResolution, PredictionError, proposeMarketResolution, publishMarket } from '@/lib/games/prediction/store';
import { requireAdmin } from '@/lib/session-guards';

type Context = { params: Promise<{ marketId: string }> };
const bodySchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('PUBLISH') }),
  z.object({ action: z.literal('PROPOSE'), outcomeId: z.string().min(1).optional(), isVoid: z.boolean().default(false), evidence: z.string().trim().min(8).max(2000) }),
  z.object({ action: z.literal('DISPUTE'), reason: z.string().trim().min(10).max(1000) }),
  z.object({ action: z.literal('APPROVE') }),
]);

export async function PUT(request: NextRequest, context: Context) {
  try { assertSameOrigin(request); } catch (response) { return response as Response; }
  const guard = await requireAdmin();
  if (guard.response) return guard.response;
  const { marketId } = await context.params;
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'validation_failed', issues: parsed.error.flatten().fieldErrors }, { status: 400 });
  try {
    let market;
    switch (parsed.data.action) {
      case 'PUBLISH':
        market = await publishMarket(marketId);
        await recordAdminAction(guard.user.id, 'PREDICTION_MARKET_PUBLISH', { marketId });
        break;
      case 'PROPOSE':
        if (!parsed.data.isVoid && !parsed.data.outcomeId) return NextResponse.json({ error: 'outcome_required' }, { status: 400 });
        market = await proposeMarketResolution({ marketId, adminId: guard.user.id, outcomeId: parsed.data.isVoid ? null : parsed.data.outcomeId!, isVoid: parsed.data.isVoid, evidence: parsed.data.evidence });
        await recordAdminAction(guard.user.id, 'PREDICTION_MARKET_RESOLUTION_PROPOSE', { marketId, outcomeId: market.winningOutcomeId, isVoid: parsed.data.isVoid });
        break;
      case 'DISPUTE':
        market = await disputeMarketResolution({ marketId, adminId: guard.user.id, reason: parsed.data.reason });
        await recordAdminAction(guard.user.id, 'PREDICTION_MARKET_DISPUTE', { marketId, reason: parsed.data.reason });
        break;
      case 'APPROVE':
        market = await approveMarketResolution({ marketId, adminId: guard.user.id });
        await recordAdminAction(guard.user.id, 'PREDICTION_MARKET_RESOLUTION_APPROVE', { marketId, status: market.status });
        break;
    }
    return NextResponse.json({ market });
  } catch (error) {
    if (error instanceof PredictionError) return NextResponse.json({ error: 'resolution_rejected', message: error.message }, { status: error.status });
    console.error('[prediction] admin action failed:', error);
    return NextResponse.json({ error: 'resolution_failed', message: 'Unable to process this market action.' }, { status: 400 });
  }
}
