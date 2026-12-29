import { NextResponse, type NextRequest } from 'next/server';

import { prisma } from '@/lib/prisma';
import { requirePlayer } from '@/lib/session-guards';
import { playerPagedSchema } from '@/lib/validation/credits';

export async function GET(request: NextRequest) {
  const guard = await requirePlayer();
  if (guard.response) return guard.response;
  const user = guard.user;

  const { searchParams } = new URL(request.url);
  const parsed = playerPagedSchema.safeParse({
    page: searchParams.get('page') ?? 1,
    pageSize: searchParams.get('pageSize') ?? 20,
  });
  if (!parsed.success) {
    return NextResponse.json({ error: 'validation_failed', issues: parsed.error.issues }, { status: 400 });
  }

  const { page, pageSize } = parsed.data;
  const skip = (page - 1) * pageSize;

  const [items, total] = await Promise.all([
    prisma.creditTransaction.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: 'desc' },
      skip,
      take: pageSize,
      select: {
        id: true,
        type: true,
        amount: true,
        previousBalance: true,
        newBalance: true,
        reason: true,
        createdAt: true,
      },
    }),
    prisma.creditTransaction.count({ where: { userId: user.id } }),
  ]);

  return NextResponse.json({ items, total, page, pageSize });
}
