import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';

import { CreditService } from '@/lib/credits';
import { getGameConfig, slotsConfigSchema } from '@/lib/games/config';
import { mapGameError, BetTooSmallError, BetTooLargeError, betGateError } from '@/lib/games/response';
import { spin, computeJackpotContribution } from '@/lib/games/slots';
import { startSession, finishSession } from '@/lib/games/session';
import { prisma } from '@/lib/prisma';
import { RiskEngine } from '@/lib/risk';
import { requirePlayer } from '@/lib/session-guards';

const bodySchema = z.object({
  amount: z.number().int().positive(),
  idempotencyKey: z.string().min(1).max(128),
});

export async function POST(request: NextRequest) {
  try {
    const guard = await requirePlayer();
    if (guard.response) return guard.response;
    const { user } = guard;

    const config = await getGameConfig('slots');
    const slotsConfig = slotsConfigSchema.parse(config.parsedConfig);

    const body = await request.json().catch(() => null);
    const parsed = bodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'validation_failed', issues: parsed.error.flatten().fieldErrors },
        { status: 400 },
      );
    }

    const { amount, idempotencyKey } = parsed.data;

    if (amount < config.minBet) throw new BetTooSmallError(config.minBet);
    if (amount > config.maxBet) throw new BetTooLargeError(config.maxBet);

    // Worst-case return: the richest paytable line plus the jackpot pool.
    const maxLineMultiplier = Math.max(1, ...Object.values(slotsConfig.paytable));
    const jackpotLiability = slotsConfig.jackpot.enabled
      ? (slotsConfig.jackpot.current ?? slotsConfig.jackpot.seed)
      : 0;
    const potentialPayout = Math.ceil(amount * maxLineMultiplier) + jackpotLiability;

    const riskCheck = await RiskEngine.checkBetAllowed(user.id, 'slots', amount, config, potentialPayout);
    if (!riskCheck.allowed) throw betGateError(riskCheck);

    // Place bet
    const betTx = await CreditService.adjust({
      userId: user.id,
      amount: -amount,
      type: 'BET',
      reason: 'slots:bet',
      idempotencyKey: `slots:bet:${idempotencyKey}`,
    });

    if (betTx.duplicate) {
      return NextResponse.json({ error: 'duplicate_request' }, { status: 409 });
    }

    // Pure CSPRNG spin — no forced outcome
    const spinResult = spin(slotsConfig);
    const { reels, payout: payoutMultiplier, jackpotHit } = spinResult;
    const payoutCredits = payoutMultiplier > 0 ? Math.floor(amount * payoutMultiplier) : 0;

    // Handle jackpot pool contribution / award. The pool is a real liability:
    // a jackpot hit pays the entire funded pool to the player and resets the
    // pool to its seed, so the exposure the gate priced actually materializes.
    let jackpotAmount = 0;
    let newJackpot = slotsConfig.jackpot.enabled
      ? (slotsConfig.jackpot.current ?? slotsConfig.jackpot.seed)
      : 0;

    if (slotsConfig.jackpot.enabled) {
      const contribution = computeJackpotContribution(amount, slotsConfig.jackpot.contributionRate);
      newJackpot = newJackpot + contribution;

      if (jackpotHit) {
        jackpotAmount = newJackpot;
        newJackpot = slotsConfig.jackpot.seed;
      }

      await prisma.$transaction(async (tx) => {
        const currentConfig = await tx.gameConfig.findUnique({ where: { gameSlug: 'slots' } });
        if (currentConfig) {
          const currentCustom = (currentConfig.customConfig as Record<string, unknown>) ?? {};
          const currentJackpot = (currentCustom.jackpot as Record<string, unknown>) ?? {};
          await tx.gameConfig.update({
            where: { gameSlug: 'slots' },
            data: {
              customConfig: {
                ...currentCustom,
                jackpot: { ...currentJackpot, current: newJackpot },
              },
            },
          });
        }
      });
    }

    const sessionId = await startSession('slots', user.id, betTx.previousBalance);

    await prisma.bet.create({
      data: {
        sessionId,
        userId: user.id,
        amount,
        betData: { amount, potentialPayout } as object,
        outcome: { reels, payout: payoutMultiplier, jackpotHit },
        payout: payoutCredits + jackpotAmount,
        idempotencyKey: `slots:bet:${idempotencyKey}`,
      },
    });

    let newBalance = betTx.newBalance;
    const totalPayout = payoutCredits + jackpotAmount;

    if (totalPayout > 0) {
      const payTx = await CreditService.adjust({
        userId: user.id,
        amount: totalPayout,
        type: 'WIN',
        reason: `slots:win`,
        idempotencyKey: `slots:win:${idempotencyKey}`,
      });
      newBalance = payTx.newBalance;
    }

    await finishSession(
      sessionId,
      totalPayout > amount ? 'win' : totalPayout > 0 ? 'partial' : 'loss',
      newBalance,
    );

    return NextResponse.json({
      reels,
      payout: totalPayout,
      jackpotHit,
      jackpotAmount,
      newJackpot: slotsConfig.jackpot.enabled ? newJackpot : null,
      newBalance,
    });
  } catch (err) {
    return mapGameError(err);
  }
}
