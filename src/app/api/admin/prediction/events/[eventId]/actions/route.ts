import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';

import { checkCsrf } from '@/lib/csrf';
import {
  closeEvent,
  getAdminEvent,
  pauseEvent,
  PredictionError,
  publishEvent,
  resolveEvent,
  resumeEvent,
  settleEvent,
  voidEvent,
} from '@/lib/games/prediction/store';
import { requireAdmin } from '@/lib/session-guards';

type Context = { params: Promise<{ eventId: string }> };

const bodySchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('PUBLISH') }),
  z.object({ action: z.literal('PAUSE') }),
  z.object({ action: z.literal('RESUME') }),
  z.object({ action: z.literal('CLOSE') }),
  z.object({
    action: z.literal('RESOLVE'),
    winningSide: z.enum(['YES', 'NO']),
    notes: z.string().trim().min(4).max(1500),
  }),
  z.object({ action: z.literal('SETTLE') }),
  z.object({ action: z.literal('VOID'), reason: z.string().trim().min(4).max(1000) }),
]);

export async function POST(request: NextRequest, context: Context) {
  const csrfError = checkCsrf(request);
  if (csrfError) return csrfError;

  const guard = await requireAdmin();
  if (guard.response) return guard.response;
  const { eventId } = await context.params;

  const parsed = bodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json(
      { error: 'validation_failed', issues: parsed.error.flatten().fieldErrors },
      { status: 400 },
    );
  }

  try {
    let message = 'Event updated.';
    switch (parsed.data.action) {
      case 'PUBLISH':
        await publishEvent(eventId, guard.user.id);
        message = 'Event published and open for bets.';
        break;
      case 'PAUSE':
        await pauseEvent(eventId, guard.user.id);
        message = 'Event paused. New bets are blocked.';
        break;
      case 'RESUME':
        await resumeEvent(eventId, guard.user.id);
        message = 'Event resumed and accepting bets.';
        break;
      case 'CLOSE':
        await closeEvent(eventId, guard.user.id);
        message = 'Event closed. It can now be resolved.';
        break;
      case 'RESOLVE':
        await resolveEvent({
          eventId,
          adminId: guard.user.id,
          winningSide: parsed.data.winningSide,
          notes: parsed.data.notes,
        });
        message = `Resolution prepared: ${parsed.data.winningSide}. Finalize settlement to pay winners.`;
        break;
      case 'SETTLE': {
        const result = await settleEvent({ eventId, adminId: guard.user.id });
        message = result.settlement.refunded
          ? 'Event settled with no winners — all stakes were refunded with no commission.'
          : `Event settled. ${result.settlement.paidOutTotal.toLocaleString()} gold paid out; ${result.settlement.houseFee.toLocaleString()} gold commission retained.`;
        break;
      }
      case 'VOID': {
        const result = await voidEvent({ eventId, adminId: guard.user.id, reason: parsed.data.reason });
        message = `Event voided. ${result.settlement.refundedTotal.toLocaleString()} gold refunded to players with no commission.`;
        break;
      }
    }
    const event = await getAdminEvent(eventId);
    return NextResponse.json({ success: true, message, event });
  } catch (error) {
    if (error instanceof PredictionError) {
      return NextResponse.json({ error: error.code, message: error.message }, { status: error.status });
    }
    console.error('[prediction-admin] action failed:', error);
    return NextResponse.json({ error: 'action_failed', message: 'Unable to process this action.' }, { status: 500 });
  }
}
