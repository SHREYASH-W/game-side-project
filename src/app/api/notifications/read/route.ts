import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';

import { prisma } from '@/lib/prisma';
import { requirePlayer } from '@/lib/session-guards';

const readSchema = z.object({
  ids: z.array(z.string().min(1)).min(1).max(200).optional(),
});

export async function POST(request: NextRequest) {
  const guard = await requirePlayer();
  if (guard.response) return guard.response;
  const user = guard.user;

  const body = await request.json().catch(() => ({}));
  const parsed = readSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'validation_failed', issues: parsed.error.issues }, { status: 400 });
  }

  const { ids } = parsed.data;

  // If ids provided, mark only those; otherwise mark all unread for this user.
  const where = ids
    ? { userId: user.id, id: { in: ids } }
    : { userId: user.id, read: false };

  const result = await prisma.notification.updateMany({
    where,
    data: { read: true },
  });

  return NextResponse.json({ updated: result.count });
}
