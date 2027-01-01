import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';

import { assertSameOrigin } from '@/lib/csrf';
import { prisma } from '@/lib/prisma';
import { requirePlayer } from '@/lib/session-guards';

/**
 * Buy-credits rules:
 *   - 10 credits = 1 gold
 *   - Maximum purchase: 50,000 credits (5,000 gold)
 *   - Player must message "shreyash" in-game to arrange payment / contract.
 * This is a request flow — credits are NOT allocated here. An admin is
 * alerted and completes the sale manually off-platform.
 */
const buySchema = z.object({
  username: z.string().min(1).max(64),
  credits: z.number().int().min(10).max(50_000),
}).refine((data) => data.credits % 10 === 0, {
  message: 'Credits must be a multiple of 10',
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
  const parsed = buySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'validation_failed', issues: parsed.error.issues },
      { status: 400 },
    );
  }

  const { username, credits } = parsed.data;

  if (username !== user.username) {
    return NextResponse.json(
      { error: 'username_mismatch', message: 'Username does not match your account.' },
      { status: 400 },
    );
  }

  const gold = credits / 10;

  // Record the request so admins can review and process it.
  await prisma.withdrawalRequest.create({
    data: {
      userId: user.id,
      type: 'BUY',
      credits,
      gold,
      status: 'PENDING',
    },
  });

  // Alert every admin.
  const admins = await prisma.user.findMany({
    where: { role: { in: ['OWNER', 'ADMIN'] } },
    select: { id: true, username: true },
  });

  const message =
    `Buy credits request: ${user.username} wants to buy ${credits.toLocaleString()} credits (${gold.toLocaleString()} gold). Player asked to message shreyash in-game to arrange the contract.`;

  if (admins.length > 0) {
    await prisma.notification.createMany({
      data: admins.map((a) => ({ userId: a.id, message })),
    });
  }

  return NextResponse.json({
    success: true,
    username,
    credits,
    gold,
    message: 'Purchase request sent to admin. Message shreyash in-game to arrange the contract.',
  });
}
