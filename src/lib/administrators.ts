import type { Prisma } from '@prisma/client';

import { prisma } from '@/lib/prisma';

export class AdministratorError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status = 400,
  ) {
    super(message);
    this.name = 'AdministratorError';
  }
}

export interface AdministratorSummary {
  id: string;
  username: string;
  email: string;
  role: 'OWNER' | 'ADMIN';
  status: string;
  appointmentDate: string;
  promotedAt: string | null;
  promotedById: string | null;
  lastLoginAt: string | null;
  adminActionCount: number;
  recentAdminActionCount: number;
  lastAdminActionAt: string | null;
}

/** Lists the OWNER and all ADMIN accounts with activity metadata. */
export async function listAdministrators(): Promise<AdministratorSummary[]> {
  const since30d = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const [users, totals, recent] = await Promise.all([
    prisma.user.findMany({
      where: { role: { in: ['OWNER', 'ADMIN'] } },
      orderBy: [{ role: 'asc' }, { promotedAt: 'desc' }, { createdAt: 'asc' }],
      select: {
        id: true,
        username: true,
        email: true,
        role: true,
        status: true,
        createdAt: true,
        promotedAt: true,
        promotedById: true,
        lastLoginAt: true,
      },
    }),
    prisma.adminAction.groupBy({
      by: ['adminId'],
      _count: { _all: true },
      _max: { createdAt: true },
    }),
    prisma.adminAction.groupBy({
      by: ['adminId'],
      where: { createdAt: { gte: since30d } },
      _count: { _all: true },
    }),
  ]);

  const totalMap = new Map(totals.map((row) => [row.adminId, row]));
  const recentMap = new Map(recent.map((row) => [row.adminId, row._count._all]));

  // Keep OWNER first, then most recently appointed administrators.
  const rank = (role: string) => (role === 'OWNER' ? 0 : 1);
  return users
    .map((user) => {
      const total = totalMap.get(user.id);
      return {
        id: user.id,
        username: user.username,
        email: user.email,
        role: user.role as 'OWNER' | 'ADMIN',
        status: user.status,
        appointmentDate: (user.promotedAt ?? user.createdAt).toISOString(),
        promotedAt: user.promotedAt?.toISOString() ?? null,
        promotedById: user.promotedById,
        lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
        adminActionCount: total?._count._all ?? 0,
        recentAdminActionCount: recentMap.get(user.id) ?? 0,
        lastAdminActionAt: total?._max.createdAt?.toISOString() ?? null,
      };
    })
    .sort((a, b) => rank(a.role) - rank(b.role));
}

export interface PromotablePlayer {
  id: string;
  username: string;
  email: string;
  status: string;
  createdAt: string;
  balance: number;
}

/** Username search over accounts that are still normal PLAYERs. */
export async function searchPromotablePlayers(search: string): Promise<PromotablePlayer[]> {
  const term = search.trim();
  if (term.length < 1) return [];
  const users = await prisma.user.findMany({
    where: {
      role: 'PLAYER',
      username: { contains: term, mode: 'insensitive' },
    },
    orderBy: { username: 'asc' },
    take: 20,
    select: {
      id: true,
      username: true,
      email: true,
      status: true,
      createdAt: true,
      balance: { select: { balance: true } },
    },
  });
  return users.map((user) => ({
    id: user.id,
    username: user.username,
    email: user.email,
    status: user.status,
    createdAt: user.createdAt.toISOString(),
    balance: user.balance?.balance ?? 0,
  }));
}

async function lockUser(tx: Prisma.TransactionClient, userId: string) {
  await tx.$queryRaw`SELECT "id" FROM "User" WHERE "id" = ${userId} FOR UPDATE`;
  const user = await tx.user.findUnique({ where: { id: userId } });
  if (!user) throw new AdministratorError('user_not_found', 'Account not found.', 404);
  return user;
}

async function assertActorIsOwner(tx: Prisma.TransactionClient, ownerId: string) {
  const actor = await tx.user.findUnique({ where: { id: ownerId }, select: { role: true } });
  if (!actor || actor.role !== 'OWNER') {
    throw new AdministratorError('owner_role_required', 'Only the owner can manage administrators.', 403);
  }
}

/** Atomically promotes a PLAYER account to ADMIN (owner only). */
export async function promotePlayer(input: { ownerId: string; targetUserId: string }) {
  return prisma.$transaction(async (tx) => {
    await assertActorIsOwner(tx, input.ownerId);
    const target = await lockUser(tx, input.targetUserId);
    if (target.role === 'OWNER') {
      throw new AdministratorError('owner_protected', 'The owner account cannot be modified.', 403);
    }
    if (target.role === 'ADMIN') {
      throw new AdministratorError('already_admin', 'This account is already an administrator.', 409);
    }
    if (target.role !== 'PLAYER') {
      throw new AdministratorError('invalid_role', 'Only players can be promoted.', 400);
    }

    const now = new Date();
    const updated = await tx.user.update({
      where: { id: target.id },
      data: { role: 'ADMIN', promotedAt: now, promotedById: input.ownerId },
      select: {
        id: true,
        username: true,
        role: true,
        status: true,
        promotedAt: true,
        promotedById: true,
      },
    });

    await tx.adminAction.create({
      data: {
        adminId: input.ownerId,
        targetUserId: target.id,
        action: 'admin.promote',
        details: { username: target.username, fromRole: 'PLAYER', toRole: 'ADMIN' },
      },
    });
    await tx.notification.create({
      data: {
        userId: target.id,
        message:
          'You have been promoted to ADMINISTRATOR. You now have access to the administrator dashboard.',
      },
    });

    return updated;
  });
}

/** Atomically revokes ADMIN access, returning the account to PLAYER (owner only). */
export async function revokeAdministrator(input: { ownerId: string; targetUserId: string }) {
  return prisma.$transaction(async (tx) => {
    await assertActorIsOwner(tx, input.ownerId);
    const target = await lockUser(tx, input.targetUserId);
    if (target.role === 'OWNER') {
      throw new AdministratorError('owner_protected', 'The owner account cannot be revoked.', 403);
    }
    if (target.role !== 'ADMIN') {
      throw new AdministratorError('not_admin', 'This account is not an administrator.', 409);
    }

    const updated = await tx.user.update({
      where: { id: target.id },
      data: { role: 'PLAYER', promotedAt: null, promotedById: null },
      select: { id: true, username: true, role: true, status: true },
    });

    await tx.adminAction.create({
      data: {
        adminId: input.ownerId,
        targetUserId: target.id,
        action: 'admin.revoke',
        details: { username: target.username, fromRole: 'ADMIN', toRole: 'PLAYER' },
      },
    });
    await tx.notification.create({
      data: {
        userId: target.id,
        message: 'Your administrator access has been removed. Your account and balance remain unchanged.',
      },
    });

    return updated;
  });
}
