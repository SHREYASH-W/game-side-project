import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';

import { recordAdminAction } from '@/lib/admin-audit';
import { assertSameOrigin } from '@/lib/csrf';
import { createMarket, PredictionError } from '@/lib/games/prediction/store';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/session-guards';

const createSchema = z.object({
  question: z.string().trim().min(12).max(240),
  description: z.string().trim().min(12).max(2000),
  category: z.enum(['POLITICS', 'MILITARY', 'ECONOMY', 'WORLD_EVENTS', 'COMMUNITY']),
  resolutionSource: z.string().trim().min(8).max(500),
  resolutionCriteria: z.string().trim().min(12).max(1500),
  closesAt: z.string().datetime(),
  resolutionDeadline: z.string().datetime(),
  outcomes: z.array(z.string().trim().min(1).max(80)).min(2).max(10),
});

export async function GET() {
  const guard = await requireAdmin();
  if (guard.response) return guard.response;
  const markets = await prisma.predictionMarket.findMany({
    orderBy: { createdAt: 'desc' },
    include: { outcomes: { orderBy: { sortOrder: 'asc' } } },
  });
  return NextResponse.json({ markets });
}

export async function POST(request: NextRequest) {
  try { assertSameOrigin(request); } catch (response) { return response as Response; }
  const guard = await requireAdmin();
  if (guard.response) return guard.response;
  const parsed = createSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'validation_failed', issues: parsed.error.flatten().fieldErrors }, { status: 400 });
  try {
    const market = await createMarket({
      ...parsed.data,
      creatorId: guard.user.id,
      closesAt: new Date(parsed.data.closesAt),
      resolutionDeadline: new Date(parsed.data.resolutionDeadline),
    });
    await recordAdminAction(guard.user.id, 'PREDICTION_MARKET_CREATE', { marketId: market.id, question: market.question });
    return NextResponse.json({ market }, { status: 201 });
  } catch (error) {
    if (error instanceof PredictionError) return NextResponse.json({ error: 'market_invalid', message: error.message }, { status: error.status });
    console.error('[prediction] market create failed:', error);
    return NextResponse.json({ error: 'market_create_failed' }, { status: 400 });
  }
}
