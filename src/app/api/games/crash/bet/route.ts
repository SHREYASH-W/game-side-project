import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';

import { checkCsrf } from '@/lib/csrf';
import { CrashGameError, placeCrashBet } from '@/lib/games/crash/store';
import { requirePlayer } from '@/lib/session-guards';

const bodySchema = z.object({
  roundId: z.string().min(1).max(80),
  amount: z.number().int().positive().max(100000),
  autoCashout: z.number().finite().min(1.01).max(10000).nullable().default(null),
  idempotencyKey: z.string().min(12).max(128),
});

export async function POST(request: NextRequest) {
  const csrfError = checkCsrf(request);
  if (csrfError) return csrfError;
  const guard = await requirePlayer();
  if (guard.response) return guard.response;

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'validation_failed', issues: parsed.error.flatten().fieldErrors }, { status: 400 });
  }
  try {
    const result = await placeCrashBet({ ...parsed.data, userId: guard.user.id });
    return NextResponse.json(result, { status: 201, headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    if (error instanceof CrashGameError) {
      return NextResponse.json({ error: 'bet_rejected', message: error.message }, { status: error.status });
    }
    console.error('[crash] bet failed:', error);
    return NextResponse.json({ error: 'bet_failed', message: 'Unable to place this bet right now.' }, { status: 400 });
  }
}
