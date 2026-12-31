import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';

import { assertSameOrigin } from '@/lib/csrf';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/session-guards';

const listSchema = z.object({
  status: z.enum(['PENDING', 'COMPLETED', 'REJECTED']).optional(),
  type: z.enum(['WITHDRAWAL', 'BUY']).optional(),
  limit: z.coerce.number().min(1).max(100).default(50),
  offset: z.coerce.number().min(0).default(0),
});

export async function GET(request: NextRequest) {
  const guard = await requireAdmin();
  if (guard.response) return guard.response;

  const params = request.nextUrl.searchParams;
  const parsed = listSchema.safeParse({
    status: params.get('status') ?? undefined,
    type: params.get('type') ?? undefined,
    limit: params.get('limit') ?? '50',
    offset: params.get('offset') ?? '0',
  });
  if (!parsed.success) {
    return NextResponse.json({ error: 'validation_failed' }, { status: 400 });
  }

  const { status, type, limit, offset } = parsed.data;

  const [items, total] = await Promise.all([
    prisma.withdrawalRequest.findMany({
      where: {
        ...(status ? { status } : {}),
        ...(type ? { type } : {}),
      },
      include: {
        user: { select: { id: true, username: true } },
        admin: { select: { id: true, username: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: limit,
      skip: offset,
    }),
    prisma.withdrawalRequest.count({
      where: {
        ...(status ? { status } : {}),
        ...(type ? { type } : {}),
      },
    }),
  ]);

  return NextResponse.json({ items, total, limit, offset });
}

const processSchema = z.object({
  requestId: z.string().min(1),
  status: z.enum(['COMPLETED', 'REJECTED']),
  reason: z.string().optional(),
});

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
  const parsed = processSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'validation_failed', issues: parsed.error.issues },
      { status: 400 },
    );
  }

  const { requestId, status, reason } = parsed.data;

  const withdrawalReq = await prisma.withdrawalRequest.findUnique({
    where: { id: requestId },
    include: { user: true },
  });
  if (!withdrawalReq) {
    return NextResponse.json({ error: 'not_found' }, { status: 404 });
  }
  if (withdrawalReq.status !== 'PENDING') {
    return NextResponse.json(
      { error: 'already_processed', message: 'Request has already been processed.' },
      { status: 400 },
    );
  }

  const now = new Date();

  const updated = await prisma.withdrawalRequest.update({
    where: { id: requestId },
    data: {
      status,
      adminId: admin.id,
      processedAt: now,
      reason: reason ?? null,
    },
  });

  // If a withdrawal is completed, deduct the credits from the player's balance.
  if (status === 'COMPLETED' && withdrawalReq.type === 'WITHDRAWAL') {
    const balance = await prisma.creditBalance.findUnique({
      where: { userId: withdrawalReq.userId },
    });
    if (!balance || balance.balance < withdrawalReq.credits) {
      return NextResponse.json(
        { error: 'insufficient_funds', message: 'Player no longer has enough credits.' },
        { status: 400 },
      );
    }

    await prisma.creditBalance.update({
      where: { userId: withdrawalReq.userId },
      data: { balance: balance.balance - withdrawalReq.credits },
    });

    await prisma.creditTransaction.create({
      data: {
        userId: withdrawalReq.userId,
        amount: -withdrawalReq.credits,
        type: 'DEDUCTION',
        previousBalance: balance.balance,
        newBalance: balance.balance - withdrawalReq.credits,
        adminId: admin.id,
        reason: `Withdrawal processed: ${withdrawalReq.credits} credits`,
        idempotencyKey: `wd-${requestId}`,
      },
    });

    // Notify the player.
    await prisma.notification.create({
      data: {
        userId: withdrawalReq.userId,
        message: `Your withdrawal of ${withdrawalReq.credits.toLocaleString()} credits (${withdrawalReq.gold.toLocaleString()} gold) has been processed.`,
      },
    });
  }

  // If a buy is completed, allocate the credits to the player's balance.
  if (status === 'COMPLETED' && withdrawalReq.type === 'BUY') {
    const balance = await prisma.creditBalance.findUnique({
      where: { userId: withdrawalReq.userId },
    });
    if (!balance) {
      return NextResponse.json({ error: 'no_balance' }, { status: 400 });
    }

    const newBalance = balance.balance + withdrawalReq.credits;

    await prisma.creditBalance.update({
      where: { userId: withdrawalReq.userId },
      data: { balance: newBalance },
    });

    await prisma.creditTransaction.create({
      data: {
        userId: withdrawalReq.userId,
        amount: withdrawalReq.credits,
        type: 'ALLOCATION',
        previousBalance: balance.balance,
        newBalance,
        adminId: admin.id,
        reason: `Credit purchase processed: ${withdrawalReq.credits.toLocaleString()} credits`,
        idempotencyKey: `buy-${requestId}`,
      },
    });

    await prisma.notification.create({
      data: {
        userId: withdrawalReq.userId,
        message: `Your purchase of ${withdrawalReq.credits.toLocaleString()} credits (${withdrawalReq.gold.toLocaleString()} gold) has been processed.`,
      },
    });
  }

  return NextResponse.json({ success: true, request: updated });
}
