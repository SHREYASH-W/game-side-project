import type { Prisma } from '@prisma/client';

import { prisma } from './prisma';

/**
 * Write a uniform AdminAction row.  Pass `targetUserId` for actions that
 * affect a specific user.
 */
export async function recordAdminAction(
  adminId: string,
  action: string,
  details: Record<string, unknown>,
  targetUserId?: string,
): Promise<string> {
  const row = await prisma.adminAction.create({
    data: {
      adminId,
      targetUserId: targetUserId ?? null,
      action,
      details: details as Prisma.InputJsonValue,
    },
  });
  return row.id;
}
