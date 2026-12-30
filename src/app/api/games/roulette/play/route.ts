import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';

import { CreditService } from '@/lib/credits';
import { getGameConfig, rouletteConfigSchema } from '@/lib/games/config';
import { mapGameError, BetTooSmallError, BetTooLargeError, betGateError } from '@/lib/games/response';
import { spin, evaluate, getColor, validateBets, type BetInput } from '@/lib/games/roulette';
import { startSession, finishSession } from '@/lib/games/session';
import { prisma } from '@/lib/prisma';
import { RiskEngine } from '@/lib/risk';
import { requirePlayer } from '@/lib/session-guards';

const betInputSchema = z.object({
  type: z.enum(['red','black','odd','even','low','high','dozen','column','single']),
  value: z.number().optional(),
  amount: z.number().int().positive(),
});

const bodySchema = z.object({
  bets: z.array(betInputSchema).min(1),
  idempotencyKey: z.string().min(1).max(128),
});

export async function POST(request: NextRequest) {
  try {
    const guard = await requirePlayer();
    if (guard.response) return guard.response;
    const { user } = guard;

    const config = await getGameConfig('roulette');
    const rouletteConfig = rouletteConfigSchema.parse(config.parsedConfig);

    const body = await request.json().catch(() => null);
    const parsed = bodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'validation_failed', issues: parsed.error.flatten().fieldErrors },
        { status: 400 },
      );
    }

    const { bets, idempotencyKey } = parsed.data;
    const totalStake = bets.reduce((sum, b) => sum + b.amount, 0);

    if (totalStake < config.minBet) throw new BetTooSmallError(config.minBet);
    if (totalStake > config.maxBet) throw new BetTooLargeError(config.maxBet);

    try {
      validateBets(bets as BetInput[], rouletteConfig, config.minBet, config.maxBet);
    } catch (error) {
      return NextResponse.json(
        {
          error: 'invalid_bet',
          message: error instanceof Error ? error.message : 'Invalid roulette bet.',
        },
        { status: 400 },
      );
    }

    // Worst-case return across the round's positions, priced with each
    // bet type's configured payout multiplier.
    const multiplierFor = (type: string): number =>
      type === 'single'
        ? rouletteConfig.single
        : type === 'dozen' || type === 'column'
          ? rouletteConfig.dozen
          : rouletteConfig.evenMoney;
    const potentialPayout = bets.reduce(
      (sum, b) => sum + Math.ceil(b.amount * multiplierFor(b.type)),
      0,
    );

    const riskCheck = await RiskEngine.checkBetAllowed(user.id, 'roulette', totalStake, config, potentialPayout);
    if (!riskCheck.allowed) throw betGateError(riskCheck);

    const betTx = await CreditService.adjust({
      userId: user.id,
      amount: -totalStake,
      type: 'BET',
      reason: `roulette:bet`,
      idempotencyKey: `bet:${idempotencyKey}`,
    });

    if (betTx.duplicate) {
      const existing = await prisma.bet.findUnique({
        where: { idempotencyKey: `bet:${idempotencyKey}` },
      });
      if (!existing?.outcome) {
        // The debit already exists; never spin a second result for this key.
        return NextResponse.json({ error: 'duplicate_request' }, { status: 409 });
      }

      const outcome = existing.outcome as {
        result: number;
        color: string;
        betResults: unknown[];
        totalPayout: number;
      };
      const currentBalance = await prisma.creditBalance.findUnique({
        where: { userId: user.id },
        select: { balance: true },
      });

      return NextResponse.json({
        ...outcome,
        totalStake: existing.amount,
        newBalance: currentBalance?.balance ?? betTx.newBalance,
        duplicate: true,
      });
    }

    // Pure CSPRNG spin — no forced outcome
    const result = spin();
    const evaluation = evaluate(bets as BetInput[], result, rouletteConfig);

    const sessionId = await startSession('roulette', user.id, betTx.previousBalance);

    await prisma.bet.create({
      data: {
        sessionId,
        userId: user.id,
        amount: totalStake,
        betData: { bets, potentialPayout } as object,
        outcome: {
          result: evaluation.result,
          color: evaluation.color,
          betResults: evaluation.betResults,
          totalPayout: evaluation.totalPayout,
        } as object,
        payout: evaluation.totalPayout,
        idempotencyKey: `bet:${idempotencyKey}`,
      },
    });

    let newBalance = betTx.newBalance;
    if (evaluation.totalPayout > 0) {
      const payoutTx = await CreditService.adjust({
        userId: user.id,
        amount: evaluation.totalPayout,
        type: 'WIN',
        reason: `roulette:win`,
        idempotencyKey: `payout:${idempotencyKey}`,
      });
      newBalance = payoutTx.newBalance;
    }

    await finishSession(
      sessionId,
      evaluation.totalPayout > totalStake ? 'win' : evaluation.totalPayout > 0 ? 'partial' : 'loss',
      newBalance,
    );

    return NextResponse.json({
      result: evaluation.result,
      color: getColor(evaluation.result),
      betResults: evaluation.betResults,
      totalStake,
      totalPayout: evaluation.totalPayout,
      newBalance,
    });
  } catch (err) {
    return mapGameError(err);
  }
}
