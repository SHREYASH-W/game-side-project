import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';

import { assertSameOrigin } from '@/lib/csrf';
import { prisma } from '@/lib/prisma';
import { requirePlayer } from '@/lib/session-guards';

/**
 * Withdrawal rules:
 *   - 10 credits = 1 gold
 *   - Minimum withdrawal: 500 credits (50 gold)
 *   - Maximum withdrawal: 10,000 credits (1,000 gold)
 * This is a request flow — credits are NOT deducted here. An admin is
 * alerted and completes the payout manually off-platform.
 */
const withdrawSchema = z.object({
  credits: z.number().int().min(500).max(10_000),
});

export async function POST(request: NextRequest) {
  try {
    assertSameOrigin(request);
  } catch (resp) {
    return resp as Response;
  }

  const guard = await requirePlayer();
  if (guard.response) return guard.response;
  const { user } = guard;

  const body = await request.json().catch(() => null);
  const parsed = withdrawSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'validation_failed', issues: parsed.error.issues },
      { status: 400 },
    );
  }

  const { credits } = parsed.data;
  const gold = credits / 10;

  // Verify the player has enough credits to cover the request.
  const balance = await prisma.creditBalance.findUnique({
    where: { userId: user.id },
  });
  if (!balance || balance.balance < credits) {
    return NextResponse.json(
      { error: 'insufficient_funds', message: 'Insufficient credits.' },
      { status: 400 },
    );
  }

  // Alert every admin so someone can complete the payout.
  const admins = await prisma.user.findMany({
    where: { role: 'ADMIN' },
    select: { id: true, username: true },
  });

  const message =
    `Withdrawal request: ${user.username} wants to withdraw ${credits.toLocaleString()} credits (${gold.toLocaleString()} gold).`;

  if (admins.length > 0) {
    await prisma.notification.createMany({
      data: admins.map((a) => ({ userId: a.id, message })),
    });
  }

  return NextResponse.json({
    success: true,
    credits,
    gold,
    message: 'Withdrawal request sent to admin. You will be credited once it is processed.',
  });
}
