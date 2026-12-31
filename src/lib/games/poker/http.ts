import { NextResponse } from 'next/server';

import { mapGameError } from '@/lib/games/response';
import { PokerError } from '@/lib/games/poker/engine';

export function mapPokerRouteError(error: unknown): NextResponse {
  if (error instanceof PokerError) {
    return NextResponse.json({ error: 'poker_action_rejected', message: error.message }, { status: 409 });
  }
  return mapGameError(error);
}
