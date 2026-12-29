import { NextResponse, type NextRequest } from 'next/server';

import { recordAdminAction } from '@/lib/admin-audit';
import { CreditError, CreditService } from '@/lib/credits';
import { checkCsrf } from '@/lib/csrf';
import { requireAdmin } from '@/lib/session-guards';
import { platformAdjustSchema } from '@/lib/validation/credits';

export async function POST(request: NextRequest) {
  const csrfError = checkCsrf(request);
  if (csrfError) return csrfError;

  const guard = await requireAdmin();
  if (guard.response) return guard.response;
  const admin = guard.user;

  const body = await request.json().catch(() => null);
  const parsed = platformAdjustSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'validation_failed', issues: parsed.error.issues },
      { status: 400 },
    );
  }

  const { amount, reason } = parsed.data;

  try {
    const result = await CreditService.platformAdjust({ amount, reason, adminId: admin.id });

    await recordAdminAction(admin.id, 'CREDIT_ADJUST_ALL', { amount, reason, affected: result.affected });

    return NextResponse.json({ affected: result.affected }, { status: 200 });
  } catch (err) {
    if (err instanceof CreditError) {
      return NextResponse.json({ error: err.code, message: err.message }, { status: 400 });
    }
    console.error('[credits/adjust-all]', err);
    return NextResponse.json({ error: 'internal_error' }, { status: 500 });
  }
}
