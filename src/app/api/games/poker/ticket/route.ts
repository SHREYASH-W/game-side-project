import { NextResponse } from 'next/server';

import { requirePlayer } from '@/lib/session-guards';
import { sign } from '@/lib/ticket';
import { consume, clientIpFromRequest } from '@/lib/rate-limit';
import { mapGameError } from '@/lib/games/response';
import type { NextRequest } from 'next/server';

export async function POST(request: NextRequest) {
  try {
    const guard = await requirePlayer();
    if (guard.response) return guard.response;
    const { user } = guard;

    // Rate limit: 10 tickets per minute per user
    const rl = consume(`ticket:${user.id}`, 10, 60_000);
    if (!rl.ok) {
      return NextResponse.json({ error: 'rate_limited' }, { status: 429 });
    }

    // Also rate limit by IP
    const ip = clientIpFromRequest(request);
    const rlIp = consume(`ticket:ip:${ip}`, 20, 60_000);
    if (!rlIp.ok) {
      return NextResponse.json({ error: 'rate_limited' }, { status: 429 });
    }

    const ticket = sign({ userId: user.id, username: user.username });

    return NextResponse.json({ ticket });
  } catch (err) {
    return mapGameError(err);
  }
}
