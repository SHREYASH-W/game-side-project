import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';

import { AdministratorError, revokeAdministrator } from '@/lib/administrators';
import { checkCsrf } from '@/lib/csrf';
import { requireOwner } from '@/lib/session-guards';

const bodySchema = z.object({
  userId: z.string().trim().min(1).max(100),
});

export async function POST(request: NextRequest) {
  const csrfError = checkCsrf(request);
  if (csrfError) return csrfError;

  const guard = await requireOwner();
  if (guard.response) return guard.response;

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ error: 'validation_failed' }, { status: 400 });
  }

  try {
    const player = await revokeAdministrator({
      ownerId: guard.user.id,
      targetUserId: parsed.data.userId,
    });
    return NextResponse.json({ user: player });
  } catch (error) {
    if (error instanceof AdministratorError) {
      return NextResponse.json(
        { error: error.code, message: error.message },
        { status: error.status },
      );
    }
    console.error('[administrators] revoke failed:', error);
    return NextResponse.json({ error: 'revocation_failed' }, { status: 500 });
  }
}
