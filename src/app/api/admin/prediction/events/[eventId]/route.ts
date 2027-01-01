import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';

import { checkCsrf } from '@/lib/csrf';
import { editEvent, getAdminEvent, PredictionError } from '@/lib/games/prediction/store';
import { requireAdmin } from '@/lib/session-guards';

type Context = { params: Promise<{ eventId: string }> };

const dateInput = z
  .string()
  .min(1)
  .refine((value) => !Number.isNaN(new Date(value).getTime()), 'Invalid date/time.');

const nullablePositiveInt = z.number().int().positive().max(1_000_000_000).nullable().optional();

const patchSchema = z.object({
  title: z.string().trim().min(4).max(160).optional(),
  description: z.string().trim().min(8).max(2000).optional(),
  category: z.string().trim().min(2).max(40).optional(),
  yesCriteria: z.string().trim().min(4).max(1500).optional(),
  noCriteria: z.string().trim().min(4).max(1500).optional(),
  resolutionSource: z.string().trim().min(4).max(500).optional(),
  opensAt: dateInput.optional(),
  closesAt: dateInput.optional(),
  resolutionDeadline: dateInput.optional(),
  commissionRate: z.number().min(0.02).max(0.08).optional(),
  minBet: nullablePositiveInt,
  maxBet: nullablePositiveInt,
  maxTotalStakePerUser: nullablePositiveInt,
  maxTotalPool: nullablePositiveInt,
});

export const dynamic = 'force-dynamic';

export async function GET(_request: NextRequest, context: Context) {
  const guard = await requireAdmin();
  if (guard.response) return guard.response;
  const { eventId } = await context.params;
  try {
    return NextResponse.json(
      { event: await getAdminEvent(eventId) },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    if (error instanceof PredictionError) {
      return NextResponse.json({ error: error.code, message: error.message }, { status: error.status });
    }
    console.error('[prediction-admin] detail failed:', error);
    return NextResponse.json({ error: 'event_unavailable' }, { status: 503 });
  }
}

export async function PATCH(request: NextRequest, context: Context) {
  const csrfError = checkCsrf(request);
  if (csrfError) return csrfError;

  const guard = await requireAdmin();
  if (guard.response) return guard.response;
  const { eventId } = await context.params;

  const parsed = patchSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'validation_failed', issues: parsed.error.flatten().fieldErrors },
      { status: 400 },
    );
  }

  try {
    await editEvent({
      eventId,
      adminId: guard.user.id,
      ...parsed.data,
      opensAt: parsed.data.opensAt ? new Date(parsed.data.opensAt) : undefined,
      closesAt: parsed.data.closesAt ? new Date(parsed.data.closesAt) : undefined,
      resolutionDeadline: parsed.data.resolutionDeadline ? new Date(parsed.data.resolutionDeadline) : undefined,
    });
    return NextResponse.json({ event: await getAdminEvent(eventId) });
  } catch (error) {
    if (error instanceof PredictionError) {
      return NextResponse.json({ error: error.code, message: error.message }, { status: error.status });
    }
    console.error('[prediction-admin] edit failed:', error);
    return NextResponse.json({ error: 'edit_failed' }, { status: 500 });
  }
}
