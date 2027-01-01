import { NextResponse } from 'next/server';

import { getHorseRaceState } from '@/lib/games/horse-racing/store';
import { requireAdmin } from '@/lib/session-guards';

export const dynamic = 'force-dynamic';

export async function GET() {
  const guard = await requireAdmin();
  if (guard.response) return guard.response;
  try {
    const state = await getHorseRaceState(guard.user.id);
    return NextResponse.json(state, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('[horse-racing] admin state failed:', error);
    return NextResponse.json({ error: 'race_unavailable' }, { status: 503 });
  }
}
