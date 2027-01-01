import { NextResponse, type NextRequest } from 'next/server';

import { searchPromotablePlayers } from '@/lib/administrators';
import { requireOwner } from '@/lib/session-guards';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const guard = await requireOwner();
  if (guard.response) return guard.response;

  const search = request.nextUrl.searchParams.get('search')?.trim() ?? '';
  const players = await searchPromotablePlayers(search);
  return NextResponse.json({ players }, { headers: { 'Cache-Control': 'no-store' } });
}
