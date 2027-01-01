import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';

import { checkCsrf } from '@/lib/csrf';
import { cashoutCrashBet, CrashGameError } from '@/lib/games/crash/store';
import { requirePlayer } from '@/lib/session-guards';

const bodySchema = z.object({ roundId: z.string().min(1).max(80) });

export async function POST(request: NextRequest) {
  const csrfError = checkCsrf(request);
  if (csrfError) return csrfError;
  const guard = await requirePlayer();
  if (guard.response) return guard.response;

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'validation_failed' }, { status: 400 });
  try {
    const result = await cashoutCrashBet({ ...parsed.data, userId: guard.user.id });
    return NextResponse.json(result, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    if (error instanceof CrashGameError) {
      return NextResponse.json({ error: 'cashout_rejected', message: error.message }, { status: error.status });
    }
    console.error('[crash] cashout failed:', error);
    return NextResponse.json({ error: 'cashout_failed', message: 'Cashout could not be confirmed.' }, { status: 400 });
  }
}
