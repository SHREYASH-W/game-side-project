import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';

import { CreditService } from '@/lib/credits';
import { getGameConfig, rouletteConfigSchema } from '@/lib/games/config';
import { mapGameError, BetTooSmallError, BetTooLargeError } from '@/lib/games/response';
import { evaluate, spin, validateBets, type BetInput } from '@/lib/games/roulette';
import { startSession, finishSession } from '@/lib/games/session';
import { prisma } from '@/lib/prisma';
import { requirePlayer } from '@/lib/session-guards';

const betInputSchema = z.object({
  type: z.enum(['red', 'black', 'odd', 'even', 'low', 'high', 'dozen', 'column', 'single']),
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

    const minBet = rouletteConfig.evenMoney > 0 ? config.minBet : config.minBet;
    const maxBet = config.maxBet;

    if (totalStake < minBet) throw new BetTooSmallError(minBet);
    if (totalStake > maxBet) throw new BetTooLargeError(maxBet);

    // Validate bets structure
    validateBets(bets as BetInput[], rouletteConfig, minBet, maxBet);

    // Place bet (deducts stake, idempotent)
    const betTx = await CreditService.adjust({
      userId: user.id,
      amount: -totalStake,
      type: 'BET',
      reason: `roulette:bet`,
      idempotencyKey: `bet:${idempotencyKey}`,
    });

    if (betTx.duplicate) {
      // Return cached result — look up bet row
      const existing = await prisma.bet.findUnique({ where: { idempotencyKey: `bet:${idempotencyKey}` } });
      if (existing && existing.outcome) {
        const outcome = existing.outcome as {
          result: number;
          color: string;
          betResults: unknown[];
          totalPayout: number;
        };
        return NextResponse.json({
          result: outcome.result,
          color: outcome.color,
          betResults: outcome.betResults,
          newBalance: betTx.newBalance,
          duplicate: true,
        });
      }
    }

    // Create session
    const sessionId = await startSession('roulette', user.id, betTx.previousBalance);

    // Spin
    const result = spin();
    const evaluation = evaluate(bets as BetInput[], result, rouletteConfig);

    // Create bet row
    await prisma.bet.create({
      data: {
        sessionId,
        userId: user.id,
        amount: totalStake,
        betData: { bets } as object,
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

    // Pay out winnings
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

    // Finish session
    await finishSession(
      sessionId,
      evaluation.totalPayout > totalStake ? 'win' : evaluation.totalPayout > 0 ? 'partial' : 'loss',
      newBalance,
    );

    return NextResponse.json({
      result: evaluation.result,
      color: evaluation.color,
      betResults: evaluation.betResults,
      totalStake,
      totalPayout: evaluation.totalPayout,
      newBalance,
    });
  } catch (err) {
    return mapGameError(err);
  }
}
