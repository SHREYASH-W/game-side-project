import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';

import { CreditService } from '@/lib/credits';
import { getGameConfig, slotsConfigSchema } from '@/lib/games/config';
import { mapGameError, BetTooSmallError, BetTooLargeError } from '@/lib/games/response';
import { spin, computeJackpotContribution, isJackpot } from '@/lib/games/slots';
import { startSession, finishSession } from '@/lib/games/session';
import { prisma } from '@/lib/prisma';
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

    // Create session
    const sessionId = await startSession('slots', user.id, betTx.previousBalance);

    // Spin
    const spinResult = spin(slotsConfig);
    const payoutCredits = spinResult.payout > 0 ? Math.floor(amount * spinResult.payout) : 0;

    // Handle jackpot
    let jackpotAmount = 0;
    let newJackpot = slotsConfig.jackpot.current ?? slotsConfig.jackpot.seed;

    if (slotsConfig.jackpot.enabled) {
      const contribution = computeJackpotContribution(amount, slotsConfig.jackpot.contributionRate);

      if (spinResult.jackpotHit) {
        // Award jackpot
        jackpotAmount = newJackpot;
        newJackpot = slotsConfig.jackpot.seed; // reset to seed

        // Update jackpot in config atomically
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
                  jackpot: {
                    ...currentJackpot,
                    current: slotsConfig.jackpot.seed,
                  },
                },
              },
            });
          }
        });
      } else {
        // Increment jackpot
        newJackpot = newJackpot + contribution;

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
                  jackpot: {
                    ...currentJackpot,
                    current: newJackpot,
                  },
                },
              },
            });
          }
        });
      }
    }

    // Create bet row
    await prisma.bet.create({
      data: {
        sessionId,
        userId: user.id,
        amount,
        betData: { amount },
        outcome: { reels: spinResult.reels, payout: spinResult.payout, jackpotHit: spinResult.jackpotHit },
        payout: payoutCredits + jackpotAmount,
        idempotencyKey: `slots:bet:${idempotencyKey}`,
      },
    });

    // Pay out
    let newBalance = betTx.newBalance;
    const totalPayout = payoutCredits + jackpotAmount;

    if (totalPayout > 0) {
      const payTx = await CreditService.adjust({
        userId: user.id,
        amount: totalPayout,
        type: 'WIN',
        reason: `slots:win${spinResult.jackpotHit ? ':jackpot' : ''}`,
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
      reels: spinResult.reels,
      payout: totalPayout,
      jackpotHit: spinResult.jackpotHit,
      jackpotAmount,
      newJackpot: slotsConfig.jackpot.enabled ? newJackpot : null,
      newBalance,
    });
  } catch (err) {
    return mapGameError(err);
  }
}
