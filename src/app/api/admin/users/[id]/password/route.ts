import { NextResponse, type NextRequest } from 'next/server';
import bcrypt from 'bcryptjs';

import { checkCsrf } from '@/lib/csrf';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/session-guards';
import { adminSetPasswordSchema } from '@/lib/validation/auth';

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  const csrfError = checkCsrf(request);
  if (csrfError) return csrfError;

  const guard = await requireAdmin();
  if (guard.response) return guard.response;
  const admin = guard.user;

  const body = await request.json().catch(() => null);
  const parsed = adminSetPasswordSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'validation_failed', issues: parsed.error.flatten().fieldErrors },
      { status: 400 },
    );
  }

  const { id } = await context.params;
  const target = await prisma.user.findUnique({
    where: { id },
    select: { id: true, role: true, username: true },
  });
  if (!target) {
    return NextResponse.json({ error: 'user_not_found' }, { status: 404 });
  }
  if (
    (target.role === 'OWNER' && target.id !== admin.id) ||
    (target.role === 'ADMIN' && admin.role !== 'OWNER')
  ) {
    return NextResponse.json({ error: 'owner_role_required' }, { status: 403 });
  }

  const passwordHash = await bcrypt.hash(parsed.data.newPassword, 12);

  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { id: target.id },
      data: { passwordHash },
    });

    await tx.adminAction.create({
      data: {
        adminId: admin.id,
        targetUserId: target.id,
        action: 'user.password_reset',
        details: { method: 'admin_manual' },
      },
    });

    await tx.notification.create({
      data: {
        userId: target.id,
        message: 'Your password was reset by an administrator.',
      },
    });
  });

  return NextResponse.json({ message: 'password_updated' });
}
