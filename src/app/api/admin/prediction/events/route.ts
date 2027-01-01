import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';

import { checkCsrf } from '@/lib/csrf';
import { createEvent, getAdminEvent, getEffectivePredictionConfig, listAdminEvents, PredictionError } from '@/lib/games/prediction/store';
import { requireAdmin } from '@/lib/session-guards';

export const dynamic = 'force-dynamic';

const dateInput = z
  .string()
  .min(1)
  .refine((value) => !Number.isNaN(new Date(value).getTime()), 'Invalid date/time.');

const nullablePositiveInt = z.number().int().positive().max(1_000_000_000).nullable().optional();

const createSchema = z.object({
  title: z.string().trim().min(4).max(160),
  description: z.string().trim().min(8).max(2000),
  category: z.string().trim().min(2).max(40),
  yesCriteria: z.string().trim().min(4).max(1500),
  noCriteria: z.string().trim().min(4).max(1500),
  resolutionSource: z.string().trim().min(4).max(500),
  opensAt: dateInput,
  closesAt: dateInput,
  resolutionDeadline: dateInput,
  commissionRate: z.number().min(0.02).max(0.08).optional(),
  minBet: nullablePositiveInt,
  maxBet: nullablePositiveInt,
  maxTotalStakePerUser: nullablePositiveInt,
  maxTotalPool: nullablePositiveInt,
});

export async function GET() {
  const guard = await requireAdmin();
  if (guard.response) return guard.response;
  try {
    const [events, config] = await Promise.all([listAdminEvents(), getEffectivePredictionConfig()]);
    return NextResponse.json({ events, config }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('[prediction-admin] list failed:', error);
    return NextResponse.json({ error: 'events_unavailable' }, { status: 503 });
  }
}

export async function POST(request: NextRequest) {
  const csrfError = checkCsrf(request);
  if (csrfError) return csrfError;

  const guard = await requireAdmin();
  if (guard.response) return guard.response;

  const parsed = createSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'validation_failed', issues: parsed.error.flatten().fieldErrors },
      { status: 400 },
    );
  }

  try {
    const created = await createEvent({
      adminId: guard.user.id,
      title: parsed.data.title,
      description: parsed.data.description,
      category: parsed.data.category,
      yesCriteria: parsed.data.yesCriteria,
      noCriteria: parsed.data.noCriteria,
      resolutionSource: parsed.data.resolutionSource,
      opensAt: new Date(parsed.data.opensAt),
      closesAt: new Date(parsed.data.closesAt),
      resolutionDeadline: new Date(parsed.data.resolutionDeadline),
      commissionRate: parsed.data.commissionRate,
      minBet: parsed.data.minBet ?? null,
      maxBet: parsed.data.maxBet ?? null,
      maxTotalStakePerUser: parsed.data.maxTotalStakePerUser ?? null,
      maxTotalPool: parsed.data.maxTotalPool ?? null,
    });
    const event = await getAdminEvent(created.id);
    return NextResponse.json({ event }, { status: 201 });
  } catch (error) {
    if (error instanceof PredictionError) {
      return NextResponse.json({ error: error.code, message: error.message }, { status: error.status });
    }
    console.error('[prediction-admin] create failed:', error);
    return NextResponse.json({ error: 'create_failed' }, { status: 500 });
  }
}
