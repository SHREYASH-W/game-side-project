import { NextResponse, type NextRequest } from 'next/server';
import bcrypt from 'bcryptjs';

import { prisma } from '@/lib/prisma';
import { clientIpFromRequest, consume } from '@/lib/rate-limit';
import { registerSchema } from '@/lib/validation/auth';

export async function POST(request: NextRequest) {
  const body = await request.json().catch(() => null);
  const parsed = registerSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'validation_failed', issues: parsed.error.flatten().fieldErrors },
      { status: 400 },
    );
  }

  const limited = consume(`register:${clientIpFromRequest(request)}`, 5, 60 * 60_000);
  if (!limited.ok) {
    return NextResponse.json({ error: 'too_many_requests' }, { status: 429 });
  }

  const { username, email, password } = parsed.data;

  const [existingUsername, existingEmail] = await Promise.all([
    prisma.user.findUnique({ where: { username }, select: { id: true } }),
    prisma.user.findUnique({ where: { email }, select: { id: true } }),
  ]);
  if (existingUsername) {
    return NextResponse.json({ error: 'username_taken' }, { status: 409 });
  }
  if (existingEmail) {
    return NextResponse.json({ error: 'email_taken' }, { status: 409 });
  }

  const passwordHash = await bcrypt.hash(password, 12);

  const user = await prisma.$transaction(async (tx) => {
    const created = await tx.user.create({
      data: {
        username,
        email,
        passwordHash,
        role: 'PLAYER',
        status: 'PENDING',
      },
      select: { id: true, username: true },
    });

    await tx.playerProfile.create({
      data: { userId: created.id, displayName: created.username },
    });

    await tx.creditBalance.create({
      data: { userId: created.id, balance: 0 },
    });

    await tx.notification.create({
      data: {
        userId: created.id,
        message:
          'Welcome to PARLAMENTUM CASINO. Your registration is pending administrator approval.',
      },
    });

    return created;
  });

  return NextResponse.json(
    { username: user.username, status: 'PENDING' },
    { status: 201 },
  );
}
