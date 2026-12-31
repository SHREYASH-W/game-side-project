import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';

import { assertSameOrigin } from '@/lib/csrf';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/session-guards';

const resetSchema = z.object({
  userId: z.string().min(1),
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
  const parsed = resetSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'validation_failed', issues: parsed.error.issues },
      { status: 400 },
    );
  }

  const { userId } = parsed.data;

  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, username: true, role: true },
  });
  if (!user) {
    return NextResponse.json({ error: 'not_found' }, { status: 404 });
  }

  const balance = await prisma.creditBalance.update({
    where: { userId },
    data: { lastWithdrawalAt: null },
  });

  await prisma.notification.create({
    data: {
      userId,
      message: 'An admin has reset your withdrawal cooldown. You can now withdraw again.',
    },
  });

  return NextResponse.json({
    success: true,
    username: user.username,
    message: 'Withdrawal cooldown reset. Player can withdraw again.',
  });
}
