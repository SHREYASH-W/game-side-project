import { randomUUID } from 'crypto';
import type { Prisma, PrismaClient } from '@prisma/client';

import { CreditService } from '@/lib/credits';
import { crashConfigSchema, GameDisabledError } from '@/lib/games/config';
import { prisma } from '@/lib/prisma';
import { createCrashSeed, crashCashoutPayout, crashSeedCommitment, deriveCrashPoint, multiplierAt, secondsUntilCrash } from '@/lib/games/crash';

const CRASH_LOCK_ID = 820_270_102;
type Db = PrismaClient | Prisma.TransactionClient;

export class CrashGameError extends Error {
  constructor(message: string, public readonly status = 400) {
    super(message);
    this.name = 'CrashGameError';
  }
}

function settingsFromJson(value: Prisma.JsonValue) {
  return crashConfigSchema.parse(value);
}

function effectiveMaxMultiplier(config: ReturnType<typeof settingsFromJson>) {
  return Math.min(config.maxMultiplier, Math.exp(config.growthRate * config.roundSeconds));
}

async function payCashout(tx: Prisma.TransactionClient, bet: {
  id: string;
  userId: string;
  amount: number;
}, multiplier: number, roundId: string) {
  const payout = crashCashoutPayout(bet.amount, multiplier);
  await CreditService.adjustInTransaction(tx, {
    userId: bet.userId,
    amount: payout,
    type: 'WIN',
    reason: `crash:${roundId}:cashout`,
    idempotencyKey: `crash:payout:${bet.id}`,
  });
  await tx.crashBet.update({
    where: { id: bet.id },
    data: { status: 'CASHED_OUT', cashoutMultiplier: multiplier, payout },
  });
  return payout;
}

async function advanceCrashRound(tx: Prisma.TransactionClient, now: Date) {
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(${CRASH_LOCK_ID})::text`;
  let round = await tx.crashRound.findFirst({
    where: { status: { in: ['BETTING', 'RUNNING'] } },
    orderBy: { createdAt: 'desc' },
  });

  if (!round) {
    const configRow = await tx.gameConfig.findUnique({ where: { gameSlug: 'crash' } });
    if (!configRow?.isEnabled) return null;
    const config = crashConfigSchema.parse(configRow.customConfig);
    const seed = createCrashSeed();
    const id = `cr_${randomUUID()}`;
    round = await tx.crashRound.create({
      data: {
        id,
        bettingEndsAt: new Date(now.getTime() + config.bettingSeconds * 1000),
        serverSeed: seed,
        seedHash: crashSeedCommitment(seed),
        crashPoint: deriveCrashPoint(seed, id, config.houseEdge, effectiveMaxMultiplier(config)),
        settings: config as object,
      },
    });
  }

  if (round.status === 'BETTING' && now >= round.bettingEndsAt) {
    round = await tx.crashRound.update({
      where: { id: round.id },
      data: { status: 'RUNNING', startedAt: round.bettingEndsAt },
    });
  }

  if (round.status === 'RUNNING' && round.startedAt) {
    const config = settingsFromJson(round.settings);
    const active = await tx.crashBet.findMany({
      where: { roundId: round.id, status: 'ACTIVE', autoCashout: { not: null } },
      select: { id: true, userId: true, amount: true, autoCashout: true },
    });
    for (const bet of active) {
      const target = bet.autoCashout;
      if (target === null || target > round.crashPoint) continue;
      const autoAt = new Date(round.startedAt.getTime() + secondsUntilCrash(target, config.growthRate) * 1000);
      if (now >= autoAt && autoAt.getTime() < round.startedAt.getTime() + secondsUntilCrash(round.crashPoint, config.growthRate) * 1000) {
        await payCashout(tx, bet, target, round.id);
      }
    }

    const crashAt = new Date(round.startedAt.getTime() + secondsUntilCrash(round.crashPoint, config.growthRate) * 1000);
    if (now >= crashAt) {
      await tx.crashBet.updateMany({
        where: { roundId: round.id, status: 'ACTIVE' },
        data: { status: 'LOST' },
      });
      round = await tx.crashRound.update({
        where: { id: round.id },
        data: { status: 'CRASHED', crashedAt: crashAt, settledAt: now },
      });
    }
  }

  return round;
}

export async function getCrashState(userId: string) {
  const round = await prisma.$transaction((tx) => advanceCrashRound(tx, new Date()));
  if (!round) return { enabled: false, acceptingBets: false, round: null, bets: [], myBet: null, recentRounds: [], serverNow: new Date().toISOString() };

  const [bets, myBet, history, configRow, balance] = await Promise.all([
    prisma.crashBet.findMany({
      where: { roundId: round.id },
      orderBy: { createdAt: 'desc' },
      take: 40,
      include: { user: { select: { username: true } } },
    }),
    prisma.crashBet.findUnique({ where: { roundId_userId: { roundId: round.id, userId } } }),
    prisma.crashRound.findMany({
      where: { status: 'CRASHED', id: { not: round.id } },
      orderBy: { crashedAt: 'desc' },
      take: 10,
      select: { id: true, crashPoint: true, seedHash: true, serverSeed: true, crashedAt: true },
    }),
    prisma.gameConfig.findUnique({ where: { gameSlug: 'crash' }, select: { isEnabled: true } }),
    prisma.creditBalance.findUnique({ where: { userId }, select: { balance: true } }),
  ]);
  const config = settingsFromJson(round.settings);
  const startedAt = round.startedAt;
  const isCrashed = round.status === 'CRASHED';
  const currentMultiplier = round.status === 'RUNNING' && startedAt
    ? Math.min(effectiveMaxMultiplier(config), multiplierAt(startedAt, new Date(), config.growthRate))
    : null;

  return {
    enabled: true,
    balance: balance?.balance ?? 0,
    acceptingBets: Boolean(configRow?.isEnabled) && round.status === 'BETTING',
    serverNow: new Date().toISOString(),
    round: {
      id: round.id,
      status: round.status,
      bettingEndsAt: round.bettingEndsAt.toISOString(),
      startedAt: startedAt?.toISOString() ?? null,
      crashedAt: round.crashedAt?.toISOString() ?? null,
      seedHash: round.seedHash,
      serverSeed: isCrashed ? round.serverSeed : null,
      crashPoint: isCrashed ? round.crashPoint : null,
      currentMultiplier,
      houseEdge: config.houseEdge,
      maxMultiplier: effectiveMaxMultiplier(config),
      growthRate: config.growthRate,
      bettingSeconds: config.bettingSeconds,
    },
    bets: bets.map((bet) => ({
      id: bet.id,
      username: bet.user.username,
      amount: bet.amount,
      autoCashout: bet.autoCashout,
      status: bet.status,
      cashoutMultiplier: bet.cashoutMultiplier,
      payout: bet.payout,
      mine: bet.userId === userId,
    })),
    myBet: myBet ? {
      id: myBet.id,
      amount: myBet.amount,
      autoCashout: myBet.autoCashout,
      status: myBet.status,
      cashoutMultiplier: myBet.cashoutMultiplier,
      payout: myBet.payout,
    } : null,
    recentRounds: history.map((item) => ({
      id: item.id,
      crashPoint: item.crashPoint,
      seedHash: item.seedHash,
      serverSeed: item.serverSeed,
      crashedAt: item.crashedAt?.toISOString() ?? null,
    })),
  };
}

export async function placeCrashBet(input: {
  userId: string;
  roundId: string;
  amount: number;
  autoCashout: number | null;
  idempotencyKey: string;
}) {
  const configRow = await prisma.gameConfig.findUnique({ where: { gameSlug: 'crash' } });
  if (!configRow?.isEnabled) throw new GameDisabledError('crash');
  if (input.amount < configRow.minBet || input.amount > configRow.maxBet) {
    throw new CrashGameError(`Bet must be between ${configRow.minBet} and ${configRow.maxBet} gold.`);
  }

  return prisma.$transaction(async (tx) => {
    const duplicate = await tx.crashBet.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
    if (duplicate) throw new CrashGameError('This bet request has already been processed.', 409);
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(${CRASH_LOCK_ID})::text`;

    const liveConfig = await tx.gameConfig.findUnique({ where: { gameSlug: 'crash' } });
    if (!liveConfig?.isEnabled) throw new GameDisabledError('crash');
    if (input.amount < liveConfig.minBet || input.amount > liveConfig.maxBet) {
      throw new CrashGameError(`Bet must be between ${liveConfig.minBet} and ${liveConfig.maxBet} gold.`);
    }
    const config = crashConfigSchema.parse(liveConfig.customConfig);
    const maxMultiplier = effectiveMaxMultiplier(config);
    if (input.autoCashout !== null && (input.autoCashout < 1.01 || input.autoCashout > maxMultiplier)) {
      throw new CrashGameError(`Auto cashout must be between 1.01x and ${maxMultiplier.toFixed(2)}x.`);
    }

    const round = await tx.crashRound.findUnique({ where: { id: input.roundId } });
    if (!round || round.status !== 'BETTING' || new Date() >= round.bettingEndsAt) {
      throw new CrashGameError('Betting is closed for this round.');
    }
    const activeExposure = await tx.crashBet.aggregate({
      where: { status: 'ACTIVE', round: { status: { in: ['BETTING', 'RUNNING'] } } },
      _sum: { amount: true },
    });
    const worstCaseExposure = ((activeExposure._sum.amount ?? 0) + input.amount) * maxMultiplier;
    if (worstCaseExposure > config.maxPayoutExposure) {
      throw new CrashGameError('This bet would exceed the published maximum payout exposure.');
    }

    const debit = await CreditService.adjustInTransaction(tx, {
      userId: input.userId,
      amount: -input.amount,
      type: 'BET',
      reason: `crash:${round.id}:bet`,
      idempotencyKey: `crash:bet:${input.idempotencyKey}`,
    });
    if (debit.duplicate) throw new CrashGameError('This bet request has already been processed.', 409);

    const bet = await tx.crashBet.create({
      data: {
        roundId: round.id,
        userId: input.userId,
        amount: input.amount,
        autoCashout: input.autoCashout,
        idempotencyKey: input.idempotencyKey,
      },
    });
    return { betId: bet.id, balance: debit.newBalance };
  });
}

export async function cashoutCrashBet(input: { userId: string; roundId: string }) {
  return prisma.$transaction(async (tx) => {
    const now = new Date();
    const round = await advanceCrashRound(tx, now);
    if (!round || round.id !== input.roundId || round.status !== 'RUNNING' || !round.startedAt) {
      throw new CrashGameError('The flight has ended or is not running.', 409);
    }

    const bet = await tx.crashBet.findUnique({
      where: { roundId_userId: { roundId: input.roundId, userId: input.userId } },
    });
    if (!bet || bet.status !== 'ACTIVE') throw new CrashGameError('No active bet is available to cash out.', 409);

    const config = settingsFromJson(round.settings);
    const crashAt = round.startedAt.getTime() + secondsUntilCrash(round.crashPoint, config.growthRate) * 1000;
    if (now.getTime() >= crashAt || round.crashPoint < 1) {
      throw new CrashGameError('The aircraft crashed before the cashout was accepted.', 409);
    }
    const multiplier = Math.min(effectiveMaxMultiplier(config), multiplierAt(round.startedAt, now, config.growthRate));
    if (multiplier < 1) throw new CrashGameError('Cashout is available once the multiplier reaches 1.00x.', 409);
    const payout = await payCashout(tx, bet, multiplier, round.id);
    return { payout, multiplier, balance: (await tx.creditBalance.findUnique({ where: { userId: input.userId }, select: { balance: true } }))?.balance ?? 0 };
  });
}
