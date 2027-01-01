import { NextResponse } from 'next/server';

import { listAdministrators } from '@/lib/administrators';
import { requireOwner } from '@/lib/session-guards';

export const dynamic = 'force-dynamic';

export async function GET() {
  const guard = await requireOwner();
  if (guard.response) return guard.response;

  const administrators = await listAdministrators();
  return NextResponse.json(
    { administrators, ownerId: guard.user.id },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
