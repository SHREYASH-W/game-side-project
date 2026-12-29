import { NextResponse, type NextRequest } from 'next/server';

import { recordAdminAction } from '@/lib/admin-audit';
import { CreditError, CreditService } from '@/lib/credits';
import { checkCsrf } from '@/lib/csrf';
import { requireAdmin } from '@/lib/session-guards';
import { resetSchema } from '@/lib/validation/credits';

export async function POST(request: NextRequest) {
  const csrfError = checkCsrf(request);
  if (csrfError) return csrfError;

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

  const { userId, reason } = parsed.data;

  try {
    const result = await CreditService.resetBalance(userId, admin.id, reason);

    await recordAdminAction(admin.id, 'CREDIT_RESET', { reason, result }, userId);

    return NextResponse.json(
      { newBalance: result.newBalance, transactionId: result.transactionId },
      { status: 200 },
    );
  } catch (err) {
    if (err instanceof CreditError) {
      return NextResponse.json({ error: err.code, message: err.message }, { status: 400 });
    }
    console.error('[credits/reset]', err);
    return NextResponse.json({ error: 'internal_error' }, { status: 500 });
  }
}
