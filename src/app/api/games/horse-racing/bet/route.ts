import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';

import { checkCsrf } from '@/lib/csrf';
import { HorseRaceError, placeHorseWager } from '@/lib/games/horse-racing/store';
import { requirePlayer } from '@/lib/session-guards';

const bodySchema = z.object({
  raceId: z.string().min(1).max(80),
  betType: z.enum(['WIN', 'PLACE', 'SHOW', 'EXACTA']),
  selection: z.union([z.string().min(1).max(80), z.tuple([z.string().min(1).max(80), z.string().min(1).max(80)])]),
  amount: z.number().int().positive().max(100000),
  idempotencyKey: z.string().min(12).max(128),
});

export async function POST(request: NextRequest) {
  const csrfError = checkCsrf(request);
  if (csrfError) return csrfError;

  const guard = await requirePlayer();
  if (guard.response) return guard.response;

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({
      error: 'validation_failed',
      issues: parsed.error.flatten().fieldErrors,
    }, { status: 400 });
  }

  try {
    const result = await placeHorseWager({ ...parsed.data, userId: guard.user.id });
    return NextResponse.json(result, { status: 201, headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    if (error instanceof HorseRaceError) {
      return NextResponse.json({ error: 'wager_rejected', message: error.message }, { status: error.status });
    }
    console.error('[horse-racing] wager failed:', error);
    return NextResponse.json({ error: 'wager_failed', message: 'Unable to place this wager right now.' }, { status: 400 });
  }
}
