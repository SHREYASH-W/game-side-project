import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';

import { CreditService } from '@/lib/credits';
import { getGameConfig, diceConfigSchema } from '@/lib/games/config';
import { mapGameError, BetTooSmallError, BetTooLargeError, betGateError } from '@/lib/games/response';
import { evaluateDice, getValidTargetRange, computeMultiplier } from '@/lib/games/dice';
import { startSession, finishSession } from '@/lib/games/session';
import { prisma } from '@/lib/prisma';
import { RiskEngine } from '@/lib/risk';
import { requirePlayer } from '@/lib/session-guards';

const bodySchema = z.object({
  direction: z.enum(['over', 'under']),
  target: z.number().int(),
  amount: z.number().int().positive(),
  idempotencyKey: z.string().min(1).max(128),
});

export async function POST(request: NextRequest) {
  try {
    const guard = await requirePlayer();
    if (guard.response) return guard.response;
    const { user } = guard;

    const config = await getGameConfig('dice');
    const diceConfig = diceConfigSchema.parse(config.parsedConfig);

    const body = await request.json().catch(() => null);
    const parsed = bodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'validation_failed', issues: parsed.error.flatten().fieldErrors },
        { status: 400 },
      );
    }

    const { direction, target, amount, idempotencyKey } = parsed.data;

    if (amount < config.minBet) throw new BetTooSmallError(config.minBet);
    if (amount > config.maxBet) throw new BetTooLargeError(config.maxBet);

    const range = getValidTargetRange(diceConfig.diceCount, diceConfig.sides, direction);
    if (target < range.min || target > range.max) {
      return NextResponse.json(
        { error: 'invalid_target', message: `Target must be ${range.min}–${range.max}.` },
        { status: 400 },
      );
    }

    // Worst-case return for this exact target, priced from the true
    // win probability before any credits move.
    const potentialMultiplier = computeMultiplier(
      diceConfig.diceCount,
      diceConfig.sides,
      direction,
      target,
      diceConfig.houseEdge,
    );
    const potentialPayout = potentialMultiplier > 0 ? Math.ceil(amount * potentialMultiplier) : 0;

    const riskCheck = await RiskEngine.checkBetAllowed(user.id, 'dice', amount, config, potentialPayout);
    if (!riskCheck.allowed) throw betGateError(riskCheck);

    // Place bet
    const betTx = await CreditService.adjust({
      userId: user.id,
      amount: -amount,
      type: 'BET',
      reason: 'dice:bet',
      idempotencyKey: `dice:bet:${idempotencyKey}`,
    });

    if (betTx.duplicate) {
      return NextResponse.json({ error: 'duplicate_request' }, { status: 409 });
    }

    // Pure CSPRNG roll — no forced outcome
    const rollResult = evaluateDice(diceConfig, direction, target, amount);
    const { dice, sum, won, payout, multiplier } = rollResult;

    // Create session
    const sessionId = await startSession('dice', user.id, betTx.previousBalance);

    await prisma.bet.create({
      data: {
        sessionId,
        userId: user.id,
        amount,
        betData: { direction, target, amount, potentialPayout },
        outcome: { dice, sum, won, multiplier },
        payout,
        idempotencyKey: `dice:bet:${idempotencyKey}`,
      },
    });

    let newBalance = betTx.newBalance;
    if (payout > 0) {
      const payTx = await CreditService.adjust({
        userId: user.id,
        amount: payout,
        type: 'WIN',
        reason: `dice:win`,
        idempotencyKey: `dice:win:${idempotencyKey}`,
      });
      newBalance = payTx.newBalance;
    }

    await finishSession(sessionId, won ? 'win' : 'loss', newBalance);

    return NextResponse.json({
      dice,
      sum,
      won,
      payout,
      multiplier,
      newBalance,
    });
  } catch (err) {
    return mapGameError(err);
  }
}
