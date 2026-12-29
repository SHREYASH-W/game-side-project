import { NextResponse, type NextRequest } from 'next/server';
import bcrypt from 'bcryptjs';
import { createHash } from 'node:crypto';

import { prisma } from '@/lib/prisma';
import { passwordResetConfirmSchema } from '@/lib/validation/auth';

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  const parsed = passwordResetConfirmSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'validation_failed', issues: parsed.error.flatten().fieldErrors },
      { status: 400 },
    );
  }

  const { token, newPassword } = parsed.data;
  const tokenHash = sha256(token);

  const resetToken = await prisma.passwordResetToken.findUnique({
    where: { tokenHash },
    include: { user: { select: { id: true, username: true } } },
  });

  if (!resetToken || resetToken.usedAt || resetToken.expiresAt.getTime() <= Date.now()) {
    return NextResponse.json({ error: 'invalid_token' }, { status: 400 });
  }

  const passwordHash = await bcrypt.hash(newPassword, 12);

  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: resetToken.userId },
      data: { passwordHash },
    });

    // Invalidate every outstanding token for this account, including this one.
    await tx.passwordResetToken.updateMany({
      where: { userId: resetToken.userId, usedAt: null },
      data: { usedAt: new Date() },
    });

    await tx.notification.create({
      data: {
        userId: resetToken.userId,
        message: 'Your password was changed via a reset token.',
      },
    });
  });

  return NextResponse.json({ message: 'password_updated' });
}
