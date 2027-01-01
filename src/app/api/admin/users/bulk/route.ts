import { NextResponse, type NextRequest } from 'next/server';
import type { UserStatus } from '@prisma/client';

import { checkCsrf } from '@/lib/csrf';
import { prisma } from '@/lib/prisma';
import { isPrimaryOwner, requireAdmin } from '@/lib/session-guards';
import { bulkStatusActionSchema } from '@/lib/validation/auth';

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

export async function POST(request: NextRequest) {
  const csrfError = checkCsrf(request);
  if (csrfError) return csrfError;

  const guard = await requireAdmin();
  if (guard.response) return guard.response;
  const admin = guard.user;

  const body = await request.json().catch(() => null);
  const parsed = bulkStatusActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'validation_failed', issues: parsed.error.flatten().fieldErrors },
      { status: 400 },
    );
  }

  const { userIds, action } = parsed.data;
  const nextStatus = ACTION_TO_STATUS[action];

  const targets = await prisma.user.findMany({
    where: { id: { in: userIds } },
  });

  const applicable = targets.filter(
    (target) =>
      !isPrimaryOwner(target) &&
      target.role !== 'OWNER' &&
      !(target.role === 'ADMIN' && admin.role !== 'OWNER'),
  );
  const skipped = targets.length - applicable.length;

  const changed = applicable.filter((target) => target.status !== nextStatus);

  await prisma.$transaction(async (tx) => {
    for (const target of changed) {
      await tx.user.update({
        where: { id: target.id },
        data: { status: nextStatus },
      });
      await tx.adminAction.create({
        data: {
          adminId: admin.id,
          targetUserId: target.id,
          action: `user.${action}`,
          details: { from: target.status, to: nextStatus, bulk: true },
        },
      });
      await tx.notification.create({
        data: {
          userId: target.id,
          message: NOTIFICATION_MESSAGES[action],
        },
      });
    }
  });

  return NextResponse.json({
    updated: changed.length,
    unchanged: applicable.length - changed.length,
    skipped,
  });
}
