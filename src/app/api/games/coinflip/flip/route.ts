import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';

import { CreditService } from '@/lib/credits';
import { getGameConfig, coinflipConfigSchema } from '@/lib/games/config';
import { mapGameError, BetTooSmallError, BetTooLargeError } from '@/lib/games/response';
import { evaluateCoinflip } from '@/lib/games/coinflip';
import { startSession, finishSession } from '@/lib/games/session';
import { prisma } from '@/lib/prisma';
import { requirePlayer } from '@/lib/session-guards';

const bodySchema = z.object({
  choice: z.enum(['heads', 'tails']),
  amount: z.number().int().positive(),
  idempotencyKey: z.string().min(1).max(128),
});

export async function POST(request: NextRequest) {
  try {
    const guard = await requirePlayer();
    if (guard.response) return guard.response;
    const { user } = guard;

    const config = await getGameConfig('coinflip');
    const coinConfig = coinflipConfigSchema.parse(config.parsedConfig);

    const body = await request.json().catch(() => null);
    const parsed = bodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'validation_failed', issues: parsed.error.flatten().fieldErrors },
        { status: 400 },
      );
    }

    const { choice, amount, idempotencyKey } = parsed.data;

    if (amount < config.minBet) throw new BetTooSmallError(config.minBet);
    if (amount > config.maxBet) throw new BetTooLargeError(config.maxBet);

    // Place bet
    const betTx = await CreditService.adjust({
      userId: user.id,
      amount: -amount,
      type: 'BET',
      reason: 'coinflip:bet',
      idempotencyKey: `coinflip:bet:${idempotencyKey}`,
    });

    if (betTx.duplicate) {
      // Return cached outcome
      const existing = await prisma.bet.findUnique({
        where: { idempotencyKey: `coinflip:bet:${idempotencyKey}` },
      });
      if (existing?.outcome) {
        const outcome = existing.outcome as { outcome: string; won: boolean };
        return NextResponse.json({
          outcome: outcome.outcome,
          won: outcome.won,
          payout: existing.payout,
          newBalance: betTx.newBalance,
          duplicate: true,
        });
      }
      return NextResponse.json({ error: 'duplicate_request' }, { status: 409 });
    }

    // Create session
    const sessionId = await startSession('coinflip', user.id, betTx.previousBalance);

    // Flip
    const result = evaluateCoinflip(choice, amount, coinConfig);

    // Create bet row
    await prisma.bet.create({
      data: {
        sessionId,
        userId: user.id,
        amount,
        betData: { choice, amount },
        outcome: { outcome: result.outcome, won: result.won },
        payout: result.payout,
        idempotencyKey: `coinflip:bet:${idempotencyKey}`,
      },
    });

    // Pay out
    let newBalance = betTx.newBalance;
    if (result.payout > 0) {
      const payTx = await CreditService.adjust({
        userId: user.id,
        amount: result.payout,
        type: 'WIN',
        reason: `coinflip:win`,
        idempotencyKey: `coinflip:win:${idempotencyKey}`,
      });
      newBalance = payTx.newBalance;
    }

    await finishSession(sessionId, result.won ? 'win' : 'loss', newBalance);

    return NextResponse.json({
      outcome: result.outcome,
      won: result.won,
      payout: result.payout,
      newBalance,
    });
  } catch (err) {
    return mapGameError(err);
  }
}
