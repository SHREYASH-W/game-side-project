import { NextResponse, type NextRequest } from 'next/server';
import { createHash, randomBytes } from 'node:crypto';

import { prisma } from '@/lib/prisma';
import { clientIpFromRequest, consume } from '@/lib/rate-limit';
import { passwordResetSchema } from '@/lib/validation/auth';

const TOKEN_TTL_MS = 60 * 60_000; // one hour

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  const parsed = passwordResetSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: 'validation_failed' }, { status: 400 });
  }

  const limited = consume(
    `password-reset:${clientIpFromRequest(request)}`,
    5,
    60 * 60_000,
  );
  if (!limited.ok) {
    return NextResponse.json({ error: 'too_many_requests' }, { status: 429 });
  }

  const { identifier } = parsed.data;
  const user = await prisma.user.findFirst({
    where: { OR: [{ username: identifier }, { email: identifier }] },
    select: { id: true, username: true },
  });

  // Always answer identically so the endpoint cannot be used to enumerate accounts.
  const genericResponse: Record<string, unknown> = {
    message:
      'If the account exists, a password reset request has been recorded. An administrator will contact you.',
  };

  if (!user) {
    return NextResponse.json(genericResponse);
  }

  const token = randomBytes(32).toString('hex');
  const smtpConfigured = Boolean(process.env.SMTP_HOST && process.env.SMTP_PORT);

  await prisma.$transaction(async (tx) => {
    await tx.passwordResetToken.create({
      data: {
        userId: user.id,
        tokenHash: sha256(token),
        expiresAt: new Date(Date.now() + TOKEN_TTL_MS),
      },
    });

    const admins = await tx.user.findMany({
      where: { role: { in: ['OWNER', 'ADMIN'] } },
      select: { id: true },
    });

    if (admins.length > 0) {
      await tx.notification.createMany({
        data: admins.map((admin) => ({
          userId: admin.id,
          message: `Password reset requested for account "${user.username}".`,
        })),
      });
    }
  });

  if (!smtpConfigured && process.env.NODE_ENV !== 'production') {
    // No mail transport in local development: surface the token so the flow is
    // testable. Never exposed in production builds.
    genericResponse.resetToken = token;
  }

  return NextResponse.json(genericResponse);
}
