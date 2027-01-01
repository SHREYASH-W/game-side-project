import { NextResponse } from 'next/server';

import { getCrashState } from '@/lib/games/crash/store';
import { requirePlayer } from '@/lib/session-guards';

export const dynamic = 'force-dynamic';

export async function GET() {
  const guard = await requirePlayer();
  if (guard.response) return guard.response;

  try {
    const state = await getCrashState(guard.user.id);
    return NextResponse.json(state, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    console.error('[crash] state failed:', error);
    return NextResponse.json({ error: 'round_unavailable', message: 'Flightline state is temporarily unavailable.' }, { status: 503 });
  }
}
