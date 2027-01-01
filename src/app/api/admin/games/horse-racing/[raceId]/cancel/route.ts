import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';

import { recordAdminAction } from '@/lib/admin-audit';
import { assertSameOrigin } from '@/lib/csrf';
import { cancelHorseRace, HorseRaceError } from '@/lib/games/horse-racing/store';
import { requireAdmin } from '@/lib/session-guards';

type Context = { params: Promise<{ raceId: string }> };
const bodySchema = z.object({ reason: z.string().trim().min(8).max(500) });

export async function POST(request: NextRequest, context: Context) {
  try { assertSameOrigin(request); } catch (response) { return response as Response; }
  const guard = await requireAdmin();
  if (guard.response) return guard.response;
  const { raceId } = await context.params;
  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: 'validation_failed', issues: parsed.error.flatten().fieldErrors }, { status: 400 });

  try {
    await cancelHorseRace({ raceId, adminId: guard.user.id, reason: parsed.data.reason });
    await recordAdminAction(guard.user.id, 'HORSE_RACE_CANCEL', { raceId, reason: parsed.data.reason });
    return NextResponse.json({ ok: true });
  } catch (error) {
    if (error instanceof HorseRaceError) return NextResponse.json({ error: 'cancel_rejected', message: error.message }, { status: error.status });
    console.error('[horse-racing] admin cancel failed:', error);
    return NextResponse.json({ error: 'cancel_failed' }, { status: 400 });
  }
}
