import { NextResponse, type NextRequest } from 'next/server';
import type { UserStatus } from '@prisma/client';

import { prisma } from '@/lib/prisma';
import { isPrimaryOwner, requireAdmin } from '@/lib/session-guards';
import { statusActionSchema } from '@/lib/validation/auth';

const ACTION_TO_STATUS: Record<string, UserStatus> = {
  approve: 'APPROVED',
  reject: 'REJECTED',
  suspend: 'SUSPENDED',
  ban: 'BANNED',
  reactivate: 'APPROVED',
};

const NOTIFICATION_MESSAGES: Record<string, string> = {
  approve: 'Your registration has been approved. Welcome to PARLAMENTUM CASINO.',
  reject: 'Your registration request was rejected by an administrator.',
  suspend: 'Your account has been suspended by an administrator.',
  ban: 'Your account has been banned by an administrator.',
  reactivate: 'Your account has been reactivated.',
};

export async function POST(
  request: NextRequest,
  context: { params: { id: string } },
) {
  const guard = await requireAdmin();
  if (guard.response) return guard.response;
  const admin = guard.user;

  const body = await request.json().catch(() => null);
  const parsed = statusActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'validation_failed' }, { status: 400 });
  }

  const { action } = parsed.data;
  const { id } = context.params;

  const target = await prisma.user.findUnique({ where: { id } });
  if (!target) {
    return NextResponse.json({ error: 'user_not_found' }, { status: 404 });
  }

  if (isPrimaryOwner(target)) {
    return NextResponse.json(
      { error: 'primary owner cannot be modified' },
      { status: 403 },
    );
  }

  const nextStatus = ACTION_TO_STATUS[action];
  if (target.status === nextStatus) {
    return NextResponse.json({ id: target.id, status: target.status, unchanged: true });
  }

  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: target.id },
      data: { status: nextStatus },
    });

    await tx.adminAction.create({
      data: {
        adminId: admin.id,
        targetUserId: target.id,
        action: `user.${action}`,
        details: { from: target.status, to: nextStatus },
      },
    });

    await tx.notification.create({
      data: {
        userId: target.id,
        message: NOTIFICATION_MESSAGES[action],
      },
    });
  });

  return NextResponse.json({ id: target.id, status: nextStatus });
}
