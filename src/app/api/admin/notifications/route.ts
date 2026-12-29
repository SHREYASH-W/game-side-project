import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';

import { recordAdminAction } from '@/lib/admin-audit';
import { assertSameOrigin } from '@/lib/csrf';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/session-guards';

const broadcastSchema = z.object({
  title: z.string().min(1).max(200),
  message: z.string().min(1).max(2000),
  type: z.string().optional(),
});

export async function GET() {
  const guard = await requireAdmin();
  if (guard.response) return guard.response;

  const items = await prisma.notification.findMany({
    orderBy: { createdAt: 'desc' },
    take: 100,
    select: {
      id: true,
      userId: true,
      message: true,
      read: true,
      createdAt: true,
      user: { select: { username: true } },
    },
  });

  return NextResponse.json({ items });
}

export async function POST(request: NextRequest) {
  try {
    assertSameOrigin(request);
  } catch (resp) {
    return resp as Response;
  }

  const guard = await requireAdmin();
  if (guard.response) return guard.response;
  const admin = guard.user;

  const body = await request.json().catch(() => null);
  const parsed = broadcastSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'validation_failed', issues: parsed.error.issues },
      { status: 400 },
    );
  }

  const { title, message } = parsed.data;
  const fullMessage = title ? `${title}: ${message}` : message;

  const approvedPlayers = await prisma.user.findMany({
    where: { status: 'APPROVED', role: 'PLAYER' },
    select: { id: true },
  });

  if (approvedPlayers.length > 0) {
    await prisma.notification.createMany({
      data: approvedPlayers.map((p) => ({
        userId: p.id,
        message: fullMessage,
      })),
    });
  }

  await recordAdminAction(admin.id, 'NOTIFICATION_BROADCAST', {
    title,
    message,
    recipientCount: approvedPlayers.length,
  });

  return NextResponse.json({ sent: approvedPlayers.length });
}
