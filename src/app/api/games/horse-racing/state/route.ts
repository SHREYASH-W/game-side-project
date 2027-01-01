import { NextResponse } from 'next/server';

import { requirePlayer } from '@/lib/session-guards';
import { getHorseRaceState } from '@/lib/games/horse-racing/store';

export const dynamic = 'force-dynamic';

export async function GET() {
  const guard = await requirePlayer();
  if (guard.response) return guard.response;

  try {
    const state = await getHorseRaceState(guard.user.id);
    return NextResponse.json(state, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('[horse-racing] state failed:', error);
    return NextResponse.json({ error: 'race_unavailable', message: 'Race state is temporarily unavailable.' }, { status: 503 });
  }
}
