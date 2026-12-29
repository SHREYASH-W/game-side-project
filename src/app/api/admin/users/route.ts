import { NextResponse, type NextRequest } from 'next/server';
import type { Prisma, UserStatus } from '@prisma/client';

import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/session-guards';

const STATUS_VALUES: UserStatus[] = [
  'PENDING',
  'APPROVED',
  'REJECTED',
  'SUSPENDED',
  'BANNED',
];

export async function GET(request: NextRequest) {
  const guard = await requireAdmin();
  if (guard.response) return guard.response;

  const params = request.nextUrl.searchParams;
  const page = Math.max(1, Number.parseInt(params.get('page') ?? '1', 10) || 1);
  const pageSizeRaw = Number.parseInt(params.get('pageSize') ?? '20', 10) || 20;
  const pageSize = Math.min(100, Math.max(1, pageSizeRaw));
  const search = params.get('search')?.trim() ?? '';
  const statusParam = params.get('status') ?? '';
  const status = STATUS_VALUES.find((value) => value === statusParam);

  const where: Prisma.UserWhereInput = {};
  const filters: Prisma.UserWhereInput[] = [];
  if (search) {
    filters.push({
      OR: [
        { username: { contains: search, mode: 'insensitive' } },
        { email: { contains: search, mode: 'insensitive' } },
      ],
    });
  }
  if (status) {
    filters.push({ status });
  }
  if (filters.length > 0) {
    where.AND = filters;
  }

  const [total, users] = await Promise.all([
    prisma.user.count({ where }),
    prisma.user.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: {
        id: true,
        username: true,
        email: true,
        role: true,
        status: true,
        createdAt: true,
        profile: {
          select: { displayName: true, totalWagered: true, totalWon: true, gamesPlayed: true },
        },
        balance: { select: { balance: true } },
      },
    }),
  ]);

  return NextResponse.json({
    users: users.map((user) => ({
      id: user.id,
      username: user.username,
      email: user.email,
      role: user.role,
      status: user.status,
      createdAt: user.createdAt,
      displayName: user.profile?.displayName ?? null,
      totalWagered: user.profile?.totalWagered ?? 0,
      totalWon: user.profile?.totalWon ?? 0,
      gamesPlayed: user.profile?.gamesPlayed ?? 0,
      balance: user.balance?.balance ?? 0,
    })),
    page,
    pageSize,
    total,
  });
}
