import { NextResponse, type NextRequest } from 'next/server';

import { prisma } from '@/lib/prisma';
import { requirePlayer } from '@/lib/session-guards';
import { profileUpdateSchema } from '@/lib/validation/auth';

export async function GET() {
  const guard = await requirePlayer();
  if (guard.response) return guard.response;
  const { user } = guard;

  const [profile, balance, unreadNotifications] = await Promise.all([
    prisma.playerProfile.findUnique({ where: { userId: user.id } }),
    prisma.creditBalance.findUnique({ where: { userId: user.id } }),
    prisma.notification.count({ where: { userId: user.id, read: false } }),
  ]);

  return NextResponse.json({
    user: {
      id: user.id,
      username: user.username,
      email: user.email,
      role: user.role,
      status: user.status,
      createdAt: user.createdAt,
    },
    profile,
    balance: balance ? balance.balance : 0,
    unreadNotifications,
  });
}

export async function PATCH(request: NextRequest) {
  const guard = await requirePlayer();
  if (guard.response) return guard.response;
  const { user } = guard;

  const body = await request.json().catch(() => null);
  const parsed = profileUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'validation_failed', issues: parsed.error.flatten().fieldErrors },
      { status: 400 },
    );
  }

  const profile = await prisma.playerProfile.update({
    where: { userId: user.id },
    data: {
      ...(parsed.data.displayName !== undefined
        ? { displayName: parsed.data.displayName }
        : {}),
      ...(parsed.data.avatar !== undefined ? { avatar: parsed.data.avatar } : {}),
    },
  });

  return NextResponse.json({ profile });
}
