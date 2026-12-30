import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';

import { CreditService } from '@/lib/credits';
import { getGameConfig, slotsConfigSchema } from '@/lib/games/config';
import { mapGameError, BetTooSmallError, BetTooLargeError, betGateError } from '@/lib/games/response';
import { spin, computeJackpotContribution, applyJackpotPool } from '@/lib/games/slots';
import { startSession, finishSession } from '@/lib/games/session';
import { prisma } from '@/lib/prisma';
import { RiskEngine, readNumberSetting } from '@/lib/risk';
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
    // pool to its seed. The pool value is read and written inside one
    // transaction that holds the slots GameConfig row lock, so overlapping
    // spins serialize: contributions cannot be lost and a stale snapshot can
    // never resurrect a pool a hit has already paid out.
    let jackpotAmount = 0;
    let newJackpot = slotsConfig.jackpot.enabled
      ? (slotsConfig.jackpot.current ?? slotsConfig.jackpot.seed)
      : 0;

    if (slotsConfig.jackpot.enabled) {
      const contribution = computeJackpotContribution(amount, slotsConfig.jackpot.contributionRate);

      const update = await prisma.$transaction(async (tx) => {
        const rows = await tx.$queryRaw<{ customConfig: unknown }[]>`
          SELECT "customConfig" FROM "GameConfig" WHERE "gameSlug" = 'slots' FOR UPDATE
        `;
        const stored = (rows[0]?.customConfig as Record<string, unknown> | undefined) ?? {};
        const storedJackpot = (stored.jackpot as Record<string, unknown> | undefined) ?? {};
        const current = readNumberSetting(
          storedJackpot.current,
          slotsConfig.jackpot.seed,
        );

        const { poolPaid, newCurrent } = applyJackpotPool({
          current,
          seed: slotsConfig.jackpot.seed,
          contribution,
          hit: jackpotHit,
        });

        await tx.gameConfig.update({
          where: { gameSlug: 'slots' },
          data: {
            customConfig: {
              ...stored,
              jackpot: { ...storedJackpot, current: newCurrent },
            } as object,
          },
        });

        return { poolPaid, newCurrent };
      });

      jackpotAmount = update.poolPaid;
      newJackpot = update.newCurrent;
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
