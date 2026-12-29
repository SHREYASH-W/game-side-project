import { NextResponse, type NextRequest } from 'next/server';

import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/session-guards';

export async function GET(request: NextRequest) {
  const guard = await requireAdmin();
  if (guard.response) return guard.response;

  const params = request.nextUrl.searchParams;
  const page = Math.max(1, Number.parseInt(params.get('page') ?? '1', 10) || 1);
  const pageSizeRaw = Number.parseInt(params.get('pageSize') ?? '20', 10) || 20;
  const pageSize = Math.min(100, Math.max(1, pageSizeRaw));

  const action = params.get('action')?.trim() ?? '';
  const from = params.get('from') ?? '';
  const to = params.get('to') ?? '';
  const targetUserId = params.get('targetUserId')?.trim() ?? '';

  const where: Record<string, unknown> = {};
  if (action) {
    where.action = { contains: action, mode: 'insensitive' };
  }
  if (targetUserId) {
    where.targetUserId = targetUserId;
  }
  if (from || to) {
    const dateFilter: Record<string, Date> = {};
    if (from) {
      const d = new Date(from);
      if (!isNaN(d.getTime())) dateFilter.gte = d;
    }
    if (to) {
      const d = new Date(to);
      if (!isNaN(d.getTime())) dateFilter.lte = d;
    }
    if (Object.keys(dateFilter).length > 0) {
      where.createdAt = dateFilter;
    }
  }

  const [total, items] = await Promise.all([
    prisma.adminAction.count({ where }),
    prisma.adminAction.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
      select: {
        id: true,
        action: true,
        details: true,
        createdAt: true,
        adminId: true,
        targetUserId: true,
        admin: { select: { username: true } },
        targetUser: { select: { username: true } },
      },
    }),
  ]);

  return NextResponse.json({ items, total, page, pageSize });
}
