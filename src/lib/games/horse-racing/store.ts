import { randomUUID } from 'crypto';
import type { Prisma, PrismaClient } from '@prisma/client';

import { CreditService } from '@/lib/credits';
import { GameDisabledError, horseRacingConfigSchema } from '@/lib/games/config';
import { prisma } from '@/lib/prisma';
import {
  RACE_HORSES,
  calculateHorseProbabilities,
  createRaceSeed,
  deriveRaceFinishOrder,
  raceSeedCommitment,
  settleHorseWagers,
  type Horse,
  type HorseBetType,
  type HorseSelection,
  type HorseWager,
} from '@/lib/games/horse-racing';

const RACE_LOCK_ID = 820_270_101;
const BET_TYPES: HorseBetType[] = ['WIN', 'PLACE', 'SHOW', 'EXACTA'];
const probabilityCache = new Map<string, ReturnType<typeof calculateHorseProbabilities>>();
type Carryovers = Partial<Record<HorseBetType, number>>;

export class HorseRaceError extends Error {
  constructor(message: string, public readonly status = 400) {
    super(message);
    this.name = 'HorseRaceError';
  }
}

function probabilitiesFor(horses: Horse[]) {
  const key = horses.map((horse) => `${horse.id}:${horse.weight}`).join('|');
  const cached = probabilityCache.get(key);
  if (cached) return cached;
  const probabilities = calculateHorseProbabilities(horses);
  if (probabilityCache.size > 16) probabilityCache.clear();
  probabilityCache.set(key, probabilities);
  return probabilities;
}

function horsesFromJson(value: Prisma.JsonValue): Horse[] {
  if (!Array.isArray(value)) throw new HorseRaceError('Race field is unavailable.', 500);
  return value as unknown as Horse[];
}

function objectFromJson(value: Prisma.JsonValue | null): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function parseSelection(value: Prisma.JsonValue): HorseSelection {
  if (typeof value === 'string') return value;
  if (Array.isArray(value) && value.length === 2 && value.every((item) => typeof item === 'string')) {
    return [value[0], value[1]];
  }
  throw new HorseRaceError('The saved wager selection is invalid.', 500);
}

function parseBetType(value: string): HorseBetType {
  if (BET_TYPES.includes(value as HorseBetType)) return value as HorseBetType;
  throw new HorseRaceError('The saved wager type is invalid.', 500);
}

async function settleRound(tx: Prisma.TransactionClient, race: {
  id: string;
  serverSeed: string;
  horses: Prisma.JsonValue;
  result: Prisma.JsonValue | null;
  carryoverPools: Prisma.JsonValue;
  commissionRate: number;
}) {
  const storedResult = objectFromJson(race.result);
  const order = Array.isArray(storedResult.finishOrder)
    ? storedResult.finishOrder as string[]
    : deriveRaceFinishOrder(race.serverSeed, race.id, horsesFromJson(race.horses));
  const rows = await tx.horseRaceBet.findMany({ where: { raceId: race.id } });
  const rowById = new Map(rows.map((row) => [row.id, row]));
  const wagers: HorseWager[] = rows.map((row) => ({
    id: row.id,
    betType: parseBetType(row.betType),
    selection: parseSelection(row.selection),
    amount: row.amount,
  }));
  const settlement = settleHorseWagers(
    wagers,
    order,
    objectFromJson(race.carryoverPools) as Carryovers,
    race.commissionRate,
  );

  const payoutByUser = new Map<string, number>();
  const participants = new Set<string>();
  for (const wager of wagers) {
    const payout = settlement.payouts[wager.id] ?? 0;
    const bet = rowById.get(wager.id)!;
    participants.add(bet.userId);
    if (payout > 0) payoutByUser.set(bet.userId, (payoutByUser.get(bet.userId) ?? 0) + payout);
    await tx.horseRaceBet.update({ where: { id: wager.id }, data: { payout } });
  }

  for (const [userId, payout] of [...payoutByUser.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    if (payout <= 0) continue;
    await CreditService.adjustInTransaction(tx, {
      userId,
      amount: payout,
      type: 'WIN',
      reason: `horse-racing:${race.id}:payout`,
      idempotencyKey: `horse-racing:payout:${race.id}:${userId}`,
    });
  }
  for (const userId of [...participants].sort()) {
    await tx.playerProfile.updateMany({ where: { userId }, data: { gamesPlayed: { increment: 1 } } });
  }

  const finishedAt = new Date();
  return tx.horseRace.update({
    where: { id: race.id },
    data: {
      status: 'FINISHED',
      finishedAt,
      rolloverPools: settlement.rolloverPools as object,
      result: {
        finishOrder: order,
        payouts: settlement.payouts,
        poolTotals: settlement.poolTotals,
        houseCommission: settlement.houseCommission,
        rolloverPools: settlement.rolloverPools,
        seed: race.serverSeed,
      } as object,
    },
  });
}

async function advanceRace(tx: Prisma.TransactionClient, now: Date) {
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(${RACE_LOCK_ID})::text`;
  let race = await tx.horseRace.findFirst({
    where: { status: { in: ['BETTING', 'RUNNING'] } },
    orderBy: { createdAt: 'desc' },
  });

  if (!race) {
    const configRow = await tx.gameConfig.findUnique({ where: { gameSlug: 'horse-racing' } });
    if (!configRow?.isEnabled) return null;
    const config = horseRacingConfigSchema.parse(configRow.customConfig);
    const previous = await tx.horseRace.findFirst({ orderBy: { createdAt: 'desc' }, select: { rolloverPools: true } });
    const seed = createRaceSeed();
    const id = `hr_${randomUUID()}`;
    const horses = RACE_HORSES.slice(0, config.horseCount)
      .map((horse) => ({ ...horse, weight: config.horseWeights[horse.id] }));
    race = await tx.horseRace.create({
      data: {
        id,
        bettingEndsAt: new Date(now.getTime() + config.bettingSeconds * 1000),
        raceEndsAt: new Date(now.getTime() + (config.bettingSeconds + config.raceSeconds) * 1000),
        serverSeed: seed,
        seedHash: raceSeedCommitment(seed),
        horses: horses as unknown as object,
        carryoverPools: (previous?.rolloverPools ?? {}) as object,
        commissionRate: config.commissionRate,
      },
    });
  }

  if (race.status === 'BETTING' && now >= race.bettingEndsAt) {
    const finishOrder = deriveRaceFinishOrder(race.serverSeed, race.id, horsesFromJson(race.horses));
    race = await tx.horseRace.update({
      where: { id: race.id },
      data: {
        status: 'RUNNING',
        startedAt: race.bettingEndsAt,
        result: { finishOrder } as object,
      },
    });
  }

  if (race.status === 'RUNNING' && now >= race.raceEndsAt) {
    race = await settleRound(tx, race);
  }

  return race;
}

export async function getHorseRaceState(userId: string) {
  const race = await prisma.$transaction((tx) => advanceRace(tx, new Date()));
  if (!race) return { enabled: false, acceptingBets: false, race: null, bets: [], myBets: [], recentRaces: [] };

  const [bets, myBets, poolStats, history, gameConfig] = await Promise.all([
    prisma.horseRaceBet.findMany({
      where: { raceId: race.id },
      orderBy: { createdAt: 'desc' },
      take: 40,
      include: { user: { select: { username: true } } },
    }),
    prisma.horseRaceBet.findMany({ where: { raceId: race.id, userId }, orderBy: { createdAt: 'desc' } }),
    prisma.horseRaceBet.groupBy({ by: ['betType'], where: { raceId: race.id }, _sum: { amount: true } }),
    prisma.horseRace.findMany({
      where: { status: 'FINISHED', id: { not: race.id } },
      orderBy: { finishedAt: 'desc' },
      take: 5,
      select: { id: true, finishedAt: true, seedHash: true, result: true },
    }),
    prisma.gameConfig.findUnique({ where: { gameSlug: 'horse-racing' }, select: { isEnabled: true } }),
  ]);

  const horseList = horsesFromJson(race.horses);
  const horseProbabilities = probabilitiesFor(horseList);
  const carryovers = objectFromJson(race.carryoverPools) as Carryovers;
  const poolTotals: Record<string, number> = { ...carryovers };
  for (const pool of poolStats) poolTotals[pool.betType] = (poolTotals[pool.betType] ?? 0) + (pool._sum.amount ?? 0);
  const result = objectFromJson(race.result);
  const completed = race.status === 'FINISHED' || race.status === 'CANCELLED';

  return {
    enabled: true,
    acceptingBets: Boolean(gameConfig?.isEnabled) && race.status === 'BETTING',
    race: {
      id: race.id,
      status: race.status,
      bettingEndsAt: race.bettingEndsAt.toISOString(),
      raceEndsAt: race.raceEndsAt.toISOString(),
      startedAt: race.startedAt?.toISOString() ?? null,
      finishedAt: race.finishedAt?.toISOString() ?? null,
      seedHash: race.seedHash,
      serverSeed: completed ? race.serverSeed : null,
      horses: horseList,
      probabilities: {
        win: Object.fromEntries(horseProbabilities.win),
        place: Object.fromEntries(horseProbabilities.place),
        show: Object.fromEntries(horseProbabilities.show),
        exacta: Object.fromEntries(horseProbabilities.exacta),
      },
      finishOrder: Array.isArray(result.finishOrder) ? result.finishOrder : null,
      poolTotals,
      commissionRate: race.commissionRate,
      carryoverPools: carryovers,
      cancellationReason: typeof result.cancellationReason === 'string' ? result.cancellationReason : null,
    },
    bets: bets.map((bet) => ({
      id: bet.id,
      username: bet.user.username,
      betType: bet.betType,
      selection: bet.selection,
      amount: bet.amount,
      payout: bet.payout,
      mine: bet.userId === userId,
    })),
    myBets: myBets.map((bet) => ({
      id: bet.id,
      betType: bet.betType,
      selection: bet.selection,
      amount: bet.amount,
      payout: bet.payout,
    })),
    recentRaces: history.map((item) => {
      const itemResult = objectFromJson(item.result);
      return {
        id: item.id,
        finishedAt: item.finishedAt?.toISOString() ?? null,
        seedHash: item.seedHash,
        serverSeed: typeof itemResult.seed === 'string' ? itemResult.seed : null,
        finishOrder: Array.isArray(itemResult.finishOrder) ? itemResult.finishOrder : [],
      };
    }),
  };
}

export async function placeHorseWager(input: {
  userId: string;
  raceId: string;
  betType: HorseBetType;
  selection: HorseSelection;
  amount: number;
  idempotencyKey: string;
}) {
  const configRow = await prisma.gameConfig.findUnique({ where: { gameSlug: 'horse-racing' } });
  if (!configRow?.isEnabled) throw new GameDisabledError('horse-racing');
  if (input.amount < configRow.minBet) throw new HorseRaceError(`Minimum wager is ${configRow.minBet} gold.`);
  if (input.amount > configRow.maxBet) throw new HorseRaceError(`Maximum wager is ${configRow.maxBet} gold.`);

  const ids = Array.isArray(input.selection) ? input.selection : [input.selection];
  if (input.betType === 'EXACTA') {
    if (!Array.isArray(input.selection) || input.selection.length !== 2 || input.selection[0] === input.selection[1]) {
      throw new HorseRaceError('Choose two different horses in finishing order for an exacta.');
    }
  } else if (Array.isArray(input.selection)) {
    throw new HorseRaceError('Choose a single horse for this wager.');
  }
  if (ids.some((id) => !RACE_HORSES.some((horse) => horse.id === id))) {
    throw new HorseRaceError('Choose a horse in this race.');
  }

  return prisma.$transaction(async (tx) => {
    if (await tx.horseRaceBet.findUnique({ where: { idempotencyKey: input.idempotencyKey } })) {
      throw new HorseRaceError('This wager request has already been processed.', 409);
    }
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(${RACE_LOCK_ID})::text`;
    const liveConfig = await tx.gameConfig.findUnique({ where: { gameSlug: 'horse-racing' } });
    if (!liveConfig?.isEnabled) throw new GameDisabledError('horse-racing');
    if (input.amount < liveConfig.minBet || input.amount > liveConfig.maxBet) {
      throw new HorseRaceError(`Wagers must be between ${liveConfig.minBet} and ${liveConfig.maxBet} gold.`);
    }
    const raceConfig = horseRacingConfigSchema.parse(liveConfig.customConfig);
    const race = await tx.horseRace.findUnique({ where: { id: input.raceId } });
    if (!race || race.status !== 'BETTING' || new Date() >= race.bettingEndsAt) {
      throw new HorseRaceError('The betting window is closed.');
    }
    const raceHorses = horsesFromJson(race.horses);
    if (ids.some((id) => !raceHorses.some((horse) => horse.id === id))) {
      throw new HorseRaceError('That horse is not entered in this race.');
    }
    const pool = await tx.horseRaceBet.aggregate({ where: { raceId: race.id, betType: input.betType }, _sum: { amount: true } });
    const carryover = objectFromJson(race.carryoverPools)[input.betType];
    const currentPool = (typeof carryover === 'number' ? carryover : 0) + (pool._sum.amount ?? 0);
    if (currentPool + input.amount > raceConfig.maxPayoutExposure) {
      throw new HorseRaceError('This wager would exceed the published pool exposure limit.');
    }

    const debit = await CreditService.adjustInTransaction(tx, {
      userId: input.userId,
      amount: -input.amount,
      type: 'BET',
      reason: `horse-racing:${race.id}:wager`,
      idempotencyKey: `horse-racing:bet:${input.idempotencyKey}`,
    });
    if (debit.duplicate) throw new HorseRaceError('This wager request has already been processed.', 409);

    const bet = await tx.horseRaceBet.create({
      data: {
        raceId: race.id,
        userId: input.userId,
        betType: input.betType,
        selection: input.selection as object,
        amount: input.amount,
        idempotencyKey: input.idempotencyKey,
      },
    });
    return { betId: bet.id, balance: debit.newBalance };
  });
}

export async function cancelHorseRace(input: { raceId: string; adminId: string; reason: string }) {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(${RACE_LOCK_ID})::text`;
    const race = await tx.horseRace.findUnique({ where: { id: input.raceId } });
    if (!race || race.status !== 'BETTING') throw new HorseRaceError('Only a race with open betting can be cancelled.', 409);
    if (new Date() >= race.bettingEndsAt) throw new HorseRaceError('Race betting has closed; this race can no longer be cancelled.', 409);
    const bets = await tx.horseRaceBet.findMany({ where: { raceId: race.id }, orderBy: { userId: 'asc' } });
    const refundByUser = new Map<string, number>();
    for (const bet of bets) {
      refundByUser.set(bet.userId, (refundByUser.get(bet.userId) ?? 0) + bet.amount);
      await tx.horseRaceBet.update({ where: { id: bet.id }, data: { payout: bet.amount } });
    }
    for (const [userId, amount] of refundByUser) {
      await CreditService.adjustInTransaction(tx, {
        userId,
        amount,
        type: 'WIN',
        bypassMaximum: true,
        reason: `horse-racing:${race.id}:cancel-refund`,
        idempotencyKey: `horse-racing:cancel-refund:${race.id}:${userId}`,
      });
    }
    return tx.horseRace.update({
      where: { id: race.id },
      data: {
        status: 'CANCELLED',
        finishedAt: new Date(),
        rolloverPools: race.carryoverPools as object,
        result: { cancellationReason: input.reason.trim(), seed: race.serverSeed } as object,
      },
    });
  });
}
