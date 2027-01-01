import type { Prisma, PrismaClient, PredictionAdminAction, PredictionBet, PredictionEvent, PredictionPool, PredictionSettlement } from '@prisma/client';

import { CreditService } from '@/lib/credits';
import { predictionConfigSchema, type PredictionConfig } from '@/lib/games/config';
import {
  calculateSettlement,
  computePoolBreakdown,
  estimateStakePayout,
  isValidCommissionRate,
  sideMultiplier,
  type PredictionSide,
  type SettlementCalculation,
} from '@/lib/games/prediction';
import { prisma } from '@/lib/prisma';

type Db = PrismaClient | Prisma.TransactionClient;

export class PredictionError extends Error {
  constructor(
    message: string,
    public readonly status = 400,
    public readonly code = 'prediction_error',
  ) {
    super(message);
    this.name = 'PredictionError';
  }
}

// ---------------------------------------------------------------------------
// Config helpers
// ---------------------------------------------------------------------------

export interface EffectivePredictionConfig {
  isEnabled: boolean;
  commissionRate: number;
  categories: string[];
  defaultMinBet: number;
  defaultMaxBet: number;
}

function readConfig(row: { customConfig: unknown; minBet?: number | null; maxBet?: number | null } | null): {
  parsed: PredictionConfig;
  globalMinBet: number;
  globalMaxBet: number;
} {
  let parsed: PredictionConfig = predictionConfigSchema.parse({});
  if (row) {
    const safe = predictionConfigSchema.safeParse(row.customConfig ?? {});
    parsed = safe.success ? safe.data : predictionConfigSchema.parse({});
  }
  return {
    parsed,
    globalMinBet: row?.minBet && row.minBet > 0 ? row.minBet : 1,
    globalMaxBet: row?.maxBet && row.maxBet > 0 ? row.maxBet : 10000,
  };
}

export async function getEffectivePredictionConfig(db: Db = prisma): Promise<EffectivePredictionConfig> {
  const row = await db.gameConfig.findUnique({
    where: { gameSlug: 'prediction' },
    select: { customConfig: true, minBet: true, maxBet: true, isEnabled: true },
  });
  const { parsed, globalMinBet, globalMaxBet } = readConfig(row);
  return {
    isEnabled: Boolean(row?.isEnabled),
    commissionRate: parsed.commissionRate,
    categories: parsed.categories,
    defaultMinBet: globalMinBet,
    defaultMaxBet: globalMaxBet,
  };
}

// ---------------------------------------------------------------------------
// Validation helpers
// ---------------------------------------------------------------------------

function assertDateOrder(opensAt: Date, closesAt: Date, resolutionDeadline: Date): void {
  if (Number.isNaN(opensAt.getTime()) || Number.isNaN(closesAt.getTime()) || Number.isNaN(resolutionDeadline.getTime())) {
    throw new PredictionError('Opening, closing and resolution deadlines must be valid dates.');
  }
  if (opensAt >= closesAt) {
    throw new PredictionError('Opening deadline must be before the closing deadline.');
  }
  if (closesAt >= resolutionDeadline) {
    throw new PredictionError('Resolution deadline must be after the closing deadline.');
  }
}

export interface EventLimits {
  minBet: number | null;
  maxBet: number | null;
  maxTotalStakePerUser: number | null;
  maxTotalPool: number | null;
}

function validateLimits(limits: EventLimits, globalMinBet: number, globalMaxBet: number): void {
  const positiveOrNull = (value: number | null, label: string) => {
    if (value === null || value === undefined) return;
    if (!Number.isSafeInteger(value) || value <= 0) {
      throw new PredictionError(`${label} must be a positive whole number of gold.`);
    }
  };
  positiveOrNull(limits.minBet, 'Minimum bet');
  positiveOrNull(limits.maxBet, 'Maximum bet');
  positiveOrNull(limits.maxTotalStakePerUser, 'Per-player maximum');
  positiveOrNull(limits.maxTotalPool, 'Maximum total pool');

  const effectiveMin = limits.minBet ?? globalMinBet;
  const effectiveMax = limits.maxBet ?? globalMaxBet;
  if (effectiveMin > effectiveMax) {
    throw new PredictionError('Minimum bet cannot exceed the maximum bet.');
  }
  if (
    limits.maxTotalPool !== null &&
    limits.maxTotalStakePerUser !== null &&
    limits.maxTotalStakePerUser > limits.maxTotalPool
  ) {
    throw new PredictionError('Per-player maximum cannot exceed the maximum total pool.');
  }
}

// ---------------------------------------------------------------------------
// Serialization helpers
// ---------------------------------------------------------------------------

function poolAmount(pools: Pick<PredictionPool, 'side' | 'totalStaked'>[], side: PredictionSide): number {
  return pools.find((pool) => pool.side === side)?.totalStaked ?? 0;
}

function poolBetCount(pools: Pick<PredictionPool, 'side' | 'betCount'>[], side: PredictionSide): number {
  return pools.find((pool) => pool.side === side)?.betCount ?? 0;
}

function serializePools(pools: Pick<PredictionPool, 'side' | 'totalStaked' | 'betCount'>[]) {
  const yes = poolAmount(pools, 'YES');
  const no = poolAmount(pools, 'NO');
  return {
    yes,
    no,
    total: yes + no,
    betCount: poolBetCount(pools, 'YES') + poolBetCount(pools, 'NO'),
  };
}

function serializeSettlement(settlement: PredictionSettlement) {
  return {
    id: settlement.id,
    eventId: settlement.eventId,
    outcome: settlement.outcome,
    refunded: settlement.refunded,
    totalPool: settlement.totalPool,
    houseFee: settlement.houseFee,
    distributablePool: settlement.distributablePool,
    totalWinningStake: settlement.totalWinningStake,
    paidOutTotal: settlement.paidOutTotal,
    refundedTotal: settlement.refundedTotal,
    commissionRate: settlement.commissionRate,
    notes: settlement.notes,
    settledById: settlement.settledById,
    createdAt: settlement.createdAt.toISOString(),
  };
}

function serializeBet(bet: PredictionBet) {
  return {
    id: bet.id,
    eventId: bet.eventId,
    userId: bet.userId,
    side: bet.side,
    amount: bet.amount,
    status: bet.status,
    payout: bet.payout,
    createdAt: bet.createdAt.toISOString(),
    settledAt: bet.settledAt?.toISOString() ?? null,
  };
}

function serializeEventCore(
  event: PredictionEvent,
  pools: Pick<PredictionPool, 'side' | 'totalStaked' | 'betCount'>[],
  settlement: PredictionSettlement | null,
  effective: EffectivePredictionConfig,
) {
  const poolSummary = serializePools(pools);
  const breakdown = computePoolBreakdown(poolSummary.yes, poolSummary.no, event.commissionRate);
  const yesMultiplier = sideMultiplier(poolSummary.yes, breakdown.distributablePool);
  const noMultiplier = sideMultiplier(poolSummary.no, breakdown.distributablePool);

  return {
    id: event.id,
    title: event.title,
    description: event.description,
    category: event.category,
    status: event.status,
    yesCriteria: event.yesCriteria,
    noCriteria: event.noCriteria,
    resolutionSource: event.resolutionSource,
    opensAt: event.opensAt.toISOString(),
    closesAt: event.closesAt.toISOString(),
    resolutionDeadline: event.resolutionDeadline.toISOString(),
    commissionRate: event.commissionRate,
    eventMinBet: event.minBet,
    eventMaxBet: event.maxBet,
    minBet: event.minBet ?? effective.defaultMinBet,
    maxBet: event.maxBet ?? effective.defaultMaxBet,
    maxTotalStakePerUser: event.maxTotalStakePerUser,
    maxTotalPool: event.maxTotalPool,
    winningSide: event.winningSide,
    resolutionNotes: event.resolutionNotes,
    voidReason: event.voidReason,
    createdById: event.createdById,
    resolvedById: event.resolvedById,
    publishedAt: event.publishedAt?.toISOString() ?? null,
    closedAt: event.closedAt?.toISOString() ?? null,
    resolvedAt: event.resolvedAt?.toISOString() ?? null,
    settledAt: event.settledAt?.toISOString() ?? null,
    firstBetAt: event.firstBetAt?.toISOString() ?? null,
    createdAt: event.createdAt.toISOString(),
    updatedAt: event.updatedAt.toISOString(),
    isEnabled: effective.isEnabled,
    pools: poolSummary,
    breakdown: {
      totalPool: breakdown.totalPool,
      houseFee: breakdown.houseFee,
      distributablePool: breakdown.distributablePool,
      commissionRate: breakdown.commissionRate,
    },
    multipliers: {
      yes: yesMultiplier,
      no: noMultiplier,
    },
    settlement: settlement ? serializeSettlement(settlement) : null,
  };
}

// ---------------------------------------------------------------------------
// Audit helper (transactional; records both prediction-specific and global logs)
// ---------------------------------------------------------------------------

async function logAdminAction(
  tx: Prisma.TransactionClient,
  input: {
    eventId?: string | null;
    adminId: string | null;
    action: string;
    details: Record<string, unknown>;
    global?: boolean;
  },
): Promise<void> {
  await tx.predictionAdminAction.create({
    data: {
      eventId: input.eventId ?? null,
      adminId: input.adminId,
      action: input.action,
      details: input.details as Prisma.InputJsonValue,
    },
  });
  if (input.adminId && input.global !== false) {
    await tx.adminAction.create({
      data: {
        adminId: input.adminId,
        targetUserId: null,
        action: `PREDICTION_EVENT_${input.action}`,
        details: {
          eventId: input.eventId ?? null,
          ...input.details,
        } as Prisma.InputJsonValue,
      },
    });
  }
}

async function lockEvent(tx: Prisma.TransactionClient, eventId: string): Promise<PredictionEvent> {
  await tx.$queryRaw`SELECT "id" FROM "PredictionEvents" WHERE "id" = ${eventId} FOR UPDATE`;
  const event = await tx.predictionEvent.findUnique({ where: { id: eventId } });
  if (!event) throw new PredictionError('Event not found.', 404, 'event_not_found');
  return event;
}

// ---------------------------------------------------------------------------
// Automatic close of expired OPEN events
// ---------------------------------------------------------------------------

export async function closeExpiredEvents(): Promise<number> {
  const now = new Date();
  const expired = await prisma.predictionEvent.findMany({
    where: { status: 'OPEN', closesAt: { lte: now } },
    select: { id: true, closesAt: true },
  });
  let closed = 0;
  for (const row of expired) {
    await prisma.$transaction(async (tx) => {
      const updated = await tx.predictionEvent.updateMany({
        where: { id: row.id, status: 'OPEN', closesAt: { lte: now } },
        data: { status: 'CLOSED', closedAt: now },
      });
      if (updated.count > 0) {
        closed += 1;
        await logAdminAction(tx, {
          eventId: row.id,
          adminId: null,
          action: 'AUTO_CLOSE',
          details: { closesAt: row.closesAt.toISOString() },
          global: false,
        });
      }
    });
  }
  return closed;
}

// ---------------------------------------------------------------------------
// Admin: create / edit / list / detail
// ---------------------------------------------------------------------------

export interface CreateEventInput {
  adminId: string;
  title: string;
  description: string;
  category: string;
  yesCriteria: string;
  noCriteria: string;
  resolutionSource: string;
  opensAt: Date;
  closesAt: Date;
  resolutionDeadline: Date;
  commissionRate?: number | null;
  minBet?: number | null;
  maxBet?: number | null;
  maxTotalStakePerUser?: number | null;
  maxTotalPool?: number | null;
}

export async function createEvent(input: CreateEventInput) {
  assertDateOrder(input.opensAt, input.closesAt, input.resolutionDeadline);
  if (input.closesAt.getTime() <= Date.now()) {
    throw new PredictionError('Closing deadline must be in the future.');
  }

  return prisma.$transaction(async (tx) => {
    const configRow = await tx.gameConfig.findUnique({
      where: { gameSlug: 'prediction' },
      select: { customConfig: true, minBet: true, maxBet: true, isEnabled: true },
    });
    const { parsed, globalMinBet, globalMaxBet } = readConfig(configRow);
    const commissionRate = input.commissionRate ?? parsed.commissionRate;
    if (!isValidCommissionRate(commissionRate)) {
      throw new PredictionError('Commission rate must be between 2% and 8%.');
    }
    const limits: EventLimits = {
      minBet: input.minBet ?? null,
      maxBet: input.maxBet ?? null,
      maxTotalStakePerUser: input.maxTotalStakePerUser ?? null,
      maxTotalPool: input.maxTotalPool ?? null,
    };
    validateLimits(limits, globalMinBet, globalMaxBet);

    const event = await tx.predictionEvent.create({
      data: {
        title: input.title.trim(),
        description: input.description.trim(),
        category: input.category.trim().toUpperCase(),
        status: 'DRAFT',
        yesCriteria: input.yesCriteria.trim(),
        noCriteria: input.noCriteria.trim(),
        resolutionSource: input.resolutionSource.trim(),
        opensAt: input.opensAt,
        closesAt: input.closesAt,
        resolutionDeadline: input.resolutionDeadline,
        commissionRate,
        minBet: limits.minBet,
        maxBet: limits.maxBet,
        maxTotalStakePerUser: limits.maxTotalStakePerUser,
        maxTotalPool: limits.maxTotalPool,
        createdById: input.adminId,
        pools: {
          create: [{ side: 'YES' }, { side: 'NO' }],
        },
      },
      include: { pools: true },
    });

    await logAdminAction(tx, {
      eventId: event.id,
      adminId: input.adminId,
      action: 'CREATE',
      details: {
        title: event.title,
        category: event.category,
        commissionRate,
        opensAt: event.opensAt.toISOString(),
        closesAt: event.closesAt.toISOString(),
        resolutionDeadline: event.resolutionDeadline.toISOString(),
      },
    });

    return event;
  });
}

export interface EditEventInput {
  eventId: string;
  adminId: string;
  title?: string;
  description?: string;
  category?: string;
  yesCriteria?: string;
  noCriteria?: string;
  resolutionSource?: string;
  opensAt?: Date;
  closesAt?: Date;
  resolutionDeadline?: Date;
  commissionRate?: number;
  minBet?: number | null;
  maxBet?: number | null;
  maxTotalStakePerUser?: number | null;
  maxTotalPool?: number | null;
}

export async function editEvent(input: EditEventInput) {
  return prisma.$transaction(async (tx) => {
    const event = await lockEvent(tx, input.eventId);
    if (event.firstBetAt) {
      throw new PredictionError('Event details are locked once the first bet has been accepted.', 409, 'event_locked');
    }
    if (!['DRAFT', 'OPEN', 'PAUSED'].includes(event.status)) {
      throw new PredictionError('This event can no longer be edited.', 409, 'invalid_status');
    }

    const configRow = await tx.gameConfig.findUnique({
      where: { gameSlug: 'prediction' },
      select: { customConfig: true, minBet: true, maxBet: true, isEnabled: true },
    });
    const { globalMinBet, globalMaxBet } = readConfig(configRow);

    const opensAt = input.opensAt ?? event.opensAt;
    const closesAt = input.closesAt ?? event.closesAt;
    const resolutionDeadline = input.resolutionDeadline ?? event.resolutionDeadline;
    assertDateOrder(opensAt, closesAt, resolutionDeadline);
    if (closesAt.getTime() <= Date.now()) {
      throw new PredictionError('Closing deadline must be in the future.');
    }

    const commissionRate = input.commissionRate ?? event.commissionRate;
    if (!isValidCommissionRate(commissionRate)) {
      throw new PredictionError('Commission rate must be between 2% and 8%.');
    }

    const limits: EventLimits = {
      minBet: input.minBet !== undefined ? input.minBet : event.minBet,
      maxBet: input.maxBet !== undefined ? input.maxBet : event.maxBet,
      maxTotalStakePerUser:
        input.maxTotalStakePerUser !== undefined ? input.maxTotalStakePerUser : event.maxTotalStakePerUser,
      maxTotalPool: input.maxTotalPool !== undefined ? input.maxTotalPool : event.maxTotalPool,
    };
    validateLimits(limits, globalMinBet, globalMaxBet);

    const before = {
      title: event.title,
      description: event.description,
      category: event.category,
      yesCriteria: event.yesCriteria,
      noCriteria: event.noCriteria,
      resolutionSource: event.resolutionSource,
      opensAt: event.opensAt.toISOString(),
      closesAt: event.closesAt.toISOString(),
      resolutionDeadline: event.resolutionDeadline.toISOString(),
      commissionRate: event.commissionRate,
      minBet: event.minBet,
      maxBet: event.maxBet,
      maxTotalStakePerUser: event.maxTotalStakePerUser,
      maxTotalPool: event.maxTotalPool,
    };
    const after = {
      title: (input.title ?? event.title).trim(),
      description: (input.description ?? event.description).trim(),
      category: (input.category ?? event.category).trim().toUpperCase(),
      yesCriteria: (input.yesCriteria ?? event.yesCriteria).trim(),
      noCriteria: (input.noCriteria ?? event.noCriteria).trim(),
      resolutionSource: (input.resolutionSource ?? event.resolutionSource).trim(),
      opensAt: opensAt.toISOString(),
      closesAt: closesAt.toISOString(),
      resolutionDeadline: resolutionDeadline.toISOString(),
      commissionRate,
      minBet: limits.minBet,
      maxBet: limits.maxBet,
      maxTotalStakePerUser: limits.maxTotalStakePerUser,
      maxTotalPool: limits.maxTotalPool,
    };
    const changedFields = Object.keys(after).filter(
      (key) => before[key as keyof typeof before] !== after[key as keyof typeof after],
    );
    if (changedFields.length === 0) {
      throw new PredictionError('No changes were provided.', 400, 'no_changes');
    }

    const updated = await tx.predictionEvent.update({
      where: { id: event.id },
      data: {
        title: after.title,
        description: after.description,
        category: after.category,
        yesCriteria: after.yesCriteria,
        noCriteria: after.noCriteria,
        resolutionSource: after.resolutionSource,
        opensAt,
        closesAt,
        resolutionDeadline,
        commissionRate,
        minBet: limits.minBet,
        maxBet: limits.maxBet,
        maxTotalStakePerUser: limits.maxTotalStakePerUser,
        maxTotalPool: limits.maxTotalPool,
      },
      include: { pools: true },
    });

    await logAdminAction(tx, {
      eventId: event.id,
      adminId: input.adminId,
      action: 'EDIT',
      details: {
        changedFields,
        before: Object.fromEntries(changedFields.map((key) => [key, before[key as keyof typeof before]])),
        after: Object.fromEntries(changedFields.map((key) => [key, after[key as keyof typeof after]])),
      },
    });

    return updated;
  });
}

export async function listAdminEvents() {
  await closeExpiredEvents();
  const effective = await getEffectivePredictionConfig();
  const events = await prisma.predictionEvent.findMany({
    orderBy: [{ createdAt: 'desc' }],
    include: {
      pools: true,
      settlements: true,
      bets: { select: { userId: true, status: true, amount: true } },
    },
  });
  return events.map((event) => {
    const settlement = event.settlements[0] ?? null;
    const core = serializeEventCore(event, event.pools, settlement, effective);
    return {
      ...core,
      betCount: event.bets.length,
      participantCount: new Set(event.bets.map((bet) => bet.userId)).size,
    };
  });
}

export async function getAdminEvent(eventId: string) {
  await closeExpiredEvents();
  const effective = await getEffectivePredictionConfig();
  const event = await prisma.predictionEvent.findUnique({
    where: { id: eventId },
    include: {
      pools: true,
      settlements: true,
      bets: {
        orderBy: { createdAt: 'desc' },
        include: { user: { select: { username: true } } },
      },
      adminActions: {
        orderBy: { createdAt: 'desc' },
        take: 100,
        include: { admin: { select: { username: true } } },
      },
    },
  });
  if (!event) throw new PredictionError('Event not found.', 404, 'event_not_found');
  const settlement = event.settlements[0] ?? null;
  const core = serializeEventCore(event, event.pools, settlement, effective);
  return {
    ...core,
    betCount: event.bets.length,
    participantCount: new Set(event.bets.map((bet) => bet.userId)).size,
    betTotals: {
      yes: event.bets.filter((bet) => bet.side === 'YES').reduce((sum, bet) => sum + bet.amount, 0),
      no: event.bets.filter((bet) => bet.side === 'NO').reduce((sum, bet) => sum + bet.amount, 0),
      activeCount: event.bets.filter((bet) => bet.status === 'ACTIVE').length,
    },
    bets: event.bets.map((bet) => ({
      ...serializeBet(bet),
      username: bet.user.username,
    })),
    adminActions: event.adminActions.map((action) => serializeAdminAction(action)),
  };
}

function serializeAdminAction(action: PredictionAdminAction & { admin?: { username: string } | null }) {
  return {
    id: action.id,
    eventId: action.eventId,
    adminId: action.adminId,
    adminUsername: action.admin?.username ?? null,
    action: action.action,
    details: action.details,
    createdAt: action.createdAt.toISOString(),
  };
}

// ---------------------------------------------------------------------------
// Admin actions
// ---------------------------------------------------------------------------

export async function publishEvent(eventId: string, adminId: string) {
  return prisma.$transaction(async (tx) => {
    const event = await lockEvent(tx, eventId);
    if (event.status !== 'DRAFT') {
      throw new PredictionError('Only draft events can be published.', 409, 'invalid_status');
    }
    if (event.closesAt.getTime() <= Date.now()) {
      throw new PredictionError('Update the closing deadline before publishing this event.', 409, 'closing_passed');
    }
    const updated = await tx.predictionEvent.update({
      where: { id: eventId },
      data: { status: 'OPEN', publishedAt: new Date() },
    });
    await logAdminAction(tx, {
      eventId,
      adminId,
      action: 'PUBLISH',
      details: { title: event.title, opensAt: event.opensAt.toISOString(), closesAt: event.closesAt.toISOString() },
    });
    return updated;
  });
}

export async function pauseEvent(eventId: string, adminId: string) {
  return prisma.$transaction(async (tx) => {
    const event = await lockEvent(tx, eventId);
    if (event.status !== 'OPEN') {
      throw new PredictionError('Only open events can be paused.', 409, 'invalid_status');
    }
    const updated = await tx.predictionEvent.update({
      where: { id: eventId },
      data: { status: 'PAUSED' },
    });
    await logAdminAction(tx, { eventId, adminId, action: 'PAUSE', details: { title: event.title } });
    return updated;
  });
}

export async function resumeEvent(eventId: string, adminId: string) {
  return prisma.$transaction(async (tx) => {
    const event = await lockEvent(tx, eventId);
    if (event.status !== 'PAUSED') {
      throw new PredictionError('Only paused events can be resumed.', 409, 'invalid_status');
    }
    if (event.closesAt.getTime() <= Date.now()) {
      throw new PredictionError('The closing deadline has passed; close and resolve the event instead.', 409, 'closing_passed');
    }
    const updated = await tx.predictionEvent.update({
      where: { id: eventId },
      data: { status: 'OPEN' },
    });
    await logAdminAction(tx, { eventId, adminId, action: 'RESUME', details: { title: event.title } });
    return updated;
  });
}

export async function closeEvent(eventId: string, adminId: string) {
  return prisma.$transaction(async (tx) => {
    const event = await lockEvent(tx, eventId);
    if (event.status !== 'OPEN' && event.status !== 'PAUSED') {
      throw new PredictionError('Only open or paused events can be closed.', 409, 'invalid_status');
    }
    const now = new Date();
    const updated = await tx.predictionEvent.update({
      where: { id: eventId },
      data: { status: 'CLOSED', closedAt: now },
    });
    await logAdminAction(tx, { eventId, adminId, action: 'CLOSE', details: { title: event.title, closedAt: now.toISOString() } });
    return updated;
  });
}

export async function resolveEvent(input: { eventId: string; adminId: string; winningSide: PredictionSide; notes: string }) {
  return prisma.$transaction(async (tx) => {
    const event = await lockEvent(tx, input.eventId);
    if (event.status !== 'CLOSED') {
      throw new PredictionError('Close the event before starting resolution.', 409, 'invalid_status');
    }
    if (input.winningSide !== 'YES' && input.winningSide !== 'NO') {
      throw new PredictionError('Winning side must be YES or NO.');
    }
    if (Date.now() > event.resolutionDeadline.getTime()) {
      throw new PredictionError(
        'The resolution deadline has passed. Void the event to refund all stakes.',
        409,
        'resolution_overdue',
      );
    }
    const notes = input.notes.trim();
    if (notes.length < 4) {
      throw new PredictionError('Provide objective resolution notes referencing the resolution source.');
    }
    const now = new Date();
    const updated = await tx.predictionEvent.update({
      where: { id: input.eventId },
      data: {
        status: 'RESOLVING',
        winningSide: input.winningSide,
        resolutionNotes: notes,
        resolvedById: input.adminId,
        resolvedAt: now,
      },
    });
    await logAdminAction(tx, {
      eventId: input.eventId,
      adminId: input.adminId,
      action: 'RESOLVE',
      details: { winningSide: input.winningSide, notes },
    });
    return updated;
  });
}

export interface SettleEventResult {
  event: PredictionEvent;
  settlement: PredictionSettlement;
  calculation: SettlementCalculation;
  paidUsers: number;
}

/**
 * Atomically settles a RESOLVING event. Locks the event row, rejects any
 * existing settlement, pays each winning bet exactly once using a per-bet
 * idempotency key, and records the settlement + audit rows in the same
 * transaction. If the declared winning side has no stakes, all accepted
 * stakes are refunded with zero commission.
 */
export async function settleEvent(input: { eventId: string; adminId: string }): Promise<SettleEventResult> {
  return prisma.$transaction(async (tx) => {
    const event = await lockEvent(tx, input.eventId);
    if (event.status !== 'RESOLVING' || !event.winningSide) {
      throw new PredictionError('Resolve the event before settling it.', 409, 'invalid_status');
    }
    if (event.winningSide !== 'YES' && event.winningSide !== 'NO') {
      throw new PredictionError('Event has an invalid winning side.', 500, 'invalid_winning_side');
    }
    const existingSettlement = await tx.predictionSettlement.findUnique({ where: { eventId: input.eventId } });
    if (existingSettlement) {
      throw new PredictionError('This event has already been settled.', 409, 'already_settled');
    }

    const bets = await tx.predictionBet.findMany({
      where: { eventId: input.eventId },
      orderBy: [{ userId: 'asc' }, { id: 'asc' }],
    });
    if (bets.some((bet) => bet.status !== 'ACTIVE')) {
      throw new PredictionError('One or more bets have already been settled.', 409, 'bets_already_settled');
    }

    const calculation = calculateSettlement({
      yesBets: bets.filter((bet) => bet.side === 'YES').map((bet) => ({ id: bet.id, stake: bet.amount })),
      noBets: bets.filter((bet) => bet.side === 'NO').map((bet) => ({ id: bet.id, stake: bet.amount })),
      commissionRate: event.commissionRate,
      resolution: event.winningSide,
    });

    const now = new Date();
    const paidUsers = new Set<string>();
    for (const bet of bets) {
      const payout = calculation.payouts.get(bet.id) ?? 0;
      const status = calculation.refunded ? 'VOID' : bet.side === event.winningSide ? 'WON' : 'LOST';
      if (payout > 0) {
        const credit = await CreditService.adjustInTransaction(tx, {
          userId: bet.userId,
          amount: payout,
          type: 'WIN',
          bypassMaximum: true,
          reason: calculation.refunded
            ? `prediction:${input.eventId}:refund`
            : `prediction:${input.eventId}:settlement`,
          idempotencyKey: `prediction:settlement:${input.eventId}:${bet.id}`,
        });
        if (credit.duplicate) {
          throw new PredictionError('Duplicate settlement payout detected.', 409, 'duplicate_settlement');
        }
        paidUsers.add(bet.userId);
      }
      await tx.predictionBet.update({
        where: { id: bet.id },
        data: { status, payout, settledAt: now },
      });
    }

    const settlement = await tx.predictionSettlement.create({
      data: {
        eventId: input.eventId,
        outcome: event.winningSide,
        refunded: calculation.refunded,
        totalPool: calculation.totalPool,
        houseFee: calculation.houseFee,
        distributablePool: calculation.distributablePool,
        totalWinningStake: calculation.totalWinningStake,
        paidOutTotal: calculation.paidOutTotal,
        refundedTotal: calculation.refundedTotal,
        commissionRate: event.commissionRate,
        notes: event.resolutionNotes,
        settledById: input.adminId,
      },
    });

    const updated = await tx.predictionEvent.update({
      where: { id: input.eventId },
      data: { status: 'SETTLED', settledAt: now },
    });

    await logAdminAction(tx, {
      eventId: input.eventId,
      adminId: input.adminId,
      action: 'SETTLE',
      details: {
        outcome: calculation.outcome,
        refunded: calculation.refunded,
        totalPool: calculation.totalPool,
        houseFee: calculation.houseFee,
        distributablePool: calculation.distributablePool,
        paidOutTotal: calculation.paidOutTotal,
        refundedTotal: calculation.refundedTotal,
        winningBets: bets.filter((bet) => bet.side === event.winningSide).length,
        losingBets: bets.filter((bet) => bet.side !== event.winningSide).length,
      },
    });

    return { event: updated, settlement, calculation, paidUsers: paidUsers.size };
  });
}

/**
 * Atomically voids an unsettled event and refunds every accepted stake with
 * zero commission. Can be called from DRAFT, OPEN, PAUSED, CLOSED or
 * RESOLVING. Already SETTLED or VOID events are rejected.
 */
export async function voidEvent(input: { eventId: string; adminId: string; reason: string }) {
  const reason = input.reason.trim();
  if (reason.length < 4) {
    throw new PredictionError('Provide a clear reason for voiding this event.');
  }
  return prisma.$transaction(async (tx) => {
    const event = await lockEvent(tx, input.eventId);
    if (event.status === 'SETTLED' || event.status === 'VOID') {
      throw new PredictionError(
        event.status === 'VOID' ? 'This event has already been voided.' : 'Settled events cannot be voided.',
        409,
        'invalid_status',
      );
    }
    const existingSettlement = await tx.predictionSettlement.findUnique({ where: { eventId: input.eventId } });
    if (existingSettlement) {
      throw new PredictionError('This event already has a settlement record.', 409, 'already_settled');
    }

    const bets = await tx.predictionBet.findMany({
      where: { eventId: input.eventId },
      orderBy: [{ userId: 'asc' }, { id: 'asc' }],
    });
    if (bets.some((bet) => bet.status !== 'ACTIVE')) {
      throw new PredictionError('One or more bets have already been settled.', 409, 'bets_already_settled');
    }

    const yesPool = bets.filter((bet) => bet.side === 'YES').reduce((sum, bet) => sum + bet.amount, 0);
    const noPool = bets.filter((bet) => bet.side === 'NO').reduce((sum, bet) => sum + bet.amount, 0);
    const totalPool = yesPool + noPool;

    const now = new Date();
    for (const bet of bets) {
      const credit = await CreditService.adjustInTransaction(tx, {
        userId: bet.userId,
        amount: bet.amount,
        type: 'WIN',
        bypassMaximum: true,
        reason: `prediction:${input.eventId}:void-refund`,
        idempotencyKey: `prediction:void:${input.eventId}:${bet.id}`,
      });
      if (credit.duplicate) {
        throw new PredictionError('Duplicate void refund detected.', 409, 'duplicate_refund');
      }
      await tx.predictionBet.update({
        where: { id: bet.id },
        data: { status: 'VOID', payout: bet.amount, settledAt: now },
      });
    }

    const settlement = await tx.predictionSettlement.create({
      data: {
        eventId: input.eventId,
        outcome: 'VOID',
        refunded: true,
        totalPool,
        houseFee: 0,
        distributablePool: totalPool,
        totalWinningStake: 0,
        paidOutTotal: 0,
        refundedTotal: totalPool,
        commissionRate: event.commissionRate,
        notes: reason,
        settledById: input.adminId,
      },
    });

    const updated = await tx.predictionEvent.update({
      where: { id: input.eventId },
      data: {
        status: 'VOID',
        voidReason: reason,
        resolvedById: input.adminId,
        resolvedAt: now,
        settledAt: now,
      },
    });

    await logAdminAction(tx, {
      eventId: input.eventId,
      adminId: input.adminId,
      action: 'VOID',
      details: {
        reason,
        totalPool,
        refundedTotal: totalPool,
        refundedBets: bets.length,
      },
    });

    return { event: updated, settlement, refundedBets: bets.length };
  });
}

// ---------------------------------------------------------------------------
// Player: lobby / detail / bet placement / history
// ---------------------------------------------------------------------------

export async function listPublicEvents() {
  await closeExpiredEvents();
  const effective = await getEffectivePredictionConfig();
  const events = await prisma.predictionEvent.findMany({
    where: { status: { in: ['OPEN', 'PAUSED', 'CLOSED', 'RESOLVING', 'SETTLED', 'VOID'] } },
    orderBy: [{ closesAt: 'asc' }, { createdAt: 'desc' }],
    include: { pools: true, settlements: true },
  });
  return {
    config: {
      isEnabled: effective.isEnabled,
      commissionRate: effective.commissionRate,
      categories: effective.categories,
      minBet: effective.defaultMinBet,
      maxBet: effective.defaultMaxBet,
    },
    events: events.map((event) => {
      const settlement = event.settlements[0] ?? null;
      return serializeEventCore(event, event.pools, settlement, effective);
    }),
  };
}

export async function getPublicEvent(eventId: string, userId: string) {
  await closeExpiredEvents();
  const effective = await getEffectivePredictionConfig();
  const [event, myBets, balance] = await Promise.all([
    prisma.predictionEvent.findUnique({
      where: { id: eventId },
      include: { pools: true, settlements: true },
    }),
    prisma.predictionBet.findMany({
      where: { eventId, userId },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.creditBalance.findUnique({ where: { userId }, select: { balance: true } }),
  ]);
  if (!event || event.status === 'DRAFT') {
    throw new PredictionError('Event not found.', 404, 'event_not_found');
  }

  const settlement = event.settlements[0] ?? null;
  const core = serializeEventCore(event, event.pools, settlement, effective);

  // One aggregated position per side for active stakes, and one aggregated
  // settled result per side once the event has paid out.
  const activeBySide = new Map<PredictionSide, { side: PredictionSide; totalStaked: number; betCount: number }>();
  const settledBySide = new Map<
    PredictionSide,
    { side: PredictionSide; totalStaked: number; totalPayout: number; betCount: number; statuses: Set<string> }
  >();
  for (const bet of myBets) {
    const side = bet.side as PredictionSide;
    if (bet.status === 'ACTIVE') {
      const current = activeBySide.get(side) ?? { side, totalStaked: 0, betCount: 0 };
      current.totalStaked += bet.amount;
      current.betCount += 1;
      activeBySide.set(side, current);
    } else {
      const current = settledBySide.get(side) ?? {
        side,
        totalStaked: 0,
        totalPayout: 0,
        betCount: 0,
        statuses: new Set<string>(),
      };
      current.totalStaked += bet.amount;
      current.totalPayout += bet.payout;
      current.betCount += 1;
      current.statuses.add(bet.status);
      settledBySide.set(side, current);
    }
  }

  const yesPool = core.pools.yes;
  const noPool = core.pools.no;
  const distributable = core.breakdown.distributablePool;
  const positions = [...activeBySide.values()].map((position) => {
    const sidePool = position.side === 'YES' ? yesPool : noPool;
    const potentialPayout =
      sidePool > 0 ? Math.floor((distributable * position.totalStaked) / sidePool) : position.totalStaked;
    return {
      side: position.side,
      totalStaked: position.totalStaked,
      betCount: position.betCount,
      potentialPayout,
    };
  });
  const settledPositions = [...settledBySide.values()].map((position) => ({
    side: position.side,
    totalStaked: position.totalStaked,
    totalPayout: position.totalPayout,
    betCount: position.betCount,
    status: position.statuses.size === 1 ? [...position.statuses][0] : 'MIXED',
  }));

  const totalActiveStake = [...activeBySide.values()].reduce((sum, position) => sum + position.totalStaked, 0);
  const remainingPerUser =
    event.maxTotalStakePerUser !== null ? Math.max(0, event.maxTotalStakePerUser - totalActiveStake) : null;
  const remainingPool =
    event.maxTotalPool !== null ? Math.max(0, event.maxTotalPool - core.pools.total) : null;

  return {
    event: core,
    balance: balance?.balance ?? 0,
    positions,
    settledPositions,
    bets: myBets.map(serializeBet),
    limits: {
      minBet: core.minBet,
      maxBet: core.maxBet,
      maxTotalStakePerUser: event.maxTotalStakePerUser,
      maxTotalPool: event.maxTotalPool,
      remainingPerUser,
      remainingPool,
      userActiveStake: totalActiveStake,
    },
    config: {
      isEnabled: effective.isEnabled,
      commissionRate: effective.commissionRate,
      categories: effective.categories,
      defaultMinBet: effective.defaultMinBet,
      defaultMaxBet: effective.defaultMaxBet,
    },
  };
}

export interface PlaceBetResult {
  duplicate: boolean;
  bet: PredictionBet;
  balance: number;
  pools: { yes: number; no: number; total: number };
  estimate: ReturnType<typeof estimateStakePayout> | null;
}

export async function placeBet(input: {
  eventId: string;
  userId: string;
  side: PredictionSide;
  amount: number;
  idempotencyKey: string;
}): Promise<PlaceBetResult> {
  if (input.side !== 'YES' && input.side !== 'NO') {
    throw new PredictionError('Choose YES or NO.', 400, 'invalid_side');
  }
  if (!Number.isSafeInteger(input.amount) || input.amount <= 0) {
    throw new PredictionError('Stake must be a positive whole number of gold.', 400, 'invalid_amount');
  }
  const idempotencyKey = input.idempotencyKey.trim();
  if (!idempotencyKey || idempotencyKey.length > 100) {
    throw new PredictionError('A valid idempotency key is required.', 400, 'invalid_idempotency_key');
  }
  const betKey = `prediction:bet:${idempotencyKey}`;

  return prisma.$transaction(async (tx) => {
    // Serialize all bets, edits and settlements for this event.
    const event = await lockEvent(tx, input.eventId);

    const existing = await tx.predictionBet.findUnique({ where: { idempotencyKey: betKey } });
    if (existing) {
      if (
        existing.userId !== input.userId ||
        existing.eventId !== input.eventId ||
        existing.side !== input.side ||
        existing.amount !== input.amount
      ) {
        throw new PredictionError('This request key was already used for a different bet.', 409, 'idempotency_conflict');
      }
      const balance = await tx.creditBalance.findUnique({ where: { userId: input.userId }, select: { balance: true } });
      const pools = await tx.predictionPool.findMany({ where: { eventId: input.eventId } });
      const summary = serializePools(pools);
      return {
        duplicate: true,
        bet: existing,
        balance: balance?.balance ?? 0,
        pools: { yes: summary.yes, no: summary.no, total: summary.total },
        estimate: null,
      };
    }

    const configRow = await tx.gameConfig.findUnique({
      where: { gameSlug: 'prediction' },
      select: { customConfig: true, minBet: true, maxBet: true, isEnabled: true },
    });
    if (!configRow?.isEnabled) {
      throw new PredictionError('Prediction is currently disabled.', 403, 'game_disabled');
    }
    const { globalMinBet, globalMaxBet } = readConfig(configRow);
    if (!isValidCommissionRate(event.commissionRate)) {
      throw new PredictionError('Event commission configuration is invalid.', 500, 'invalid_commission');
    }
    const effectiveMin = event.minBet ?? globalMinBet;
    const effectiveMax = event.maxBet ?? globalMaxBet;
    if (input.amount < effectiveMin) {
      throw new PredictionError(`Minimum bet for this event is ${effectiveMin} gold.`, 400, 'bet_too_small');
    }
    if (input.amount > effectiveMax) {
      throw new PredictionError(`Maximum bet for this event is ${effectiveMax} gold.`, 400, 'bet_too_large');
    }

    const now = new Date();
    if (event.status === 'DRAFT') {
      throw new PredictionError('Event not found.', 404, 'event_not_found');
    }
    if (event.status === 'PAUSED') {
      throw new PredictionError('This event is paused and not accepting bets.', 409, 'event_paused');
    }
    if (event.status !== 'OPEN') {
      throw new PredictionError('This event is not accepting bets.', 409, 'event_closed');
    }
    if (now < event.opensAt) {
      throw new PredictionError('Betting has not opened for this event yet.', 409, 'event_not_open');
    }
    if (now >= event.closesAt) {
      throw new PredictionError('Betting has closed for this event.', 409, 'event_closed');
    }

    // Ensure both pool rows exist, then lock them through the event lock above.
    await tx.predictionPool.upsert({
      where: { eventId_side: { eventId: input.eventId, side: 'YES' } },
      create: { eventId: input.eventId, side: 'YES' },
      update: {},
    });
    await tx.predictionPool.upsert({
      where: { eventId_side: { eventId: input.eventId, side: 'NO' } },
      create: { eventId: input.eventId, side: 'NO' },
      update: {},
    });
    const poolsBefore = await tx.predictionPool.findMany({ where: { eventId: input.eventId } });
    const yesPoolBefore = poolAmount(poolsBefore, 'YES');
    const noPoolBefore = poolAmount(poolsBefore, 'NO');
    const totalPoolBefore = yesPoolBefore + noPoolBefore;

    if (event.maxTotalPool !== null && totalPoolBefore + input.amount > event.maxTotalPool) {
      throw new PredictionError('This event has reached its maximum total pool.', 400, 'event_pool_full');
    }
    if (event.maxTotalStakePerUser !== null) {
      const userStake = await tx.predictionBet.aggregate({
        where: { eventId: input.eventId, userId: input.userId, status: 'ACTIVE' },
        _sum: { amount: true },
      });
      const alreadyStaked = userStake._sum.amount ?? 0;
      if (alreadyStaked + input.amount > event.maxTotalStakePerUser) {
        throw new PredictionError(
          `Per-player limit for this event is ${event.maxTotalStakePerUser} gold.`,
          400,
          'per_user_limit',
        );
      }
    }

    const debit = await CreditService.adjustInTransaction(tx, {
      userId: input.userId,
      amount: -input.amount,
      type: 'BET',
      reason: `prediction:${input.eventId}:${input.side}`,
      idempotencyKey: betKey,
    });
    if (debit.duplicate) {
      throw new PredictionError('This bet request was already processed.', 409, 'duplicate_request');
    }

    const bet = await tx.predictionBet.create({
      data: {
        eventId: input.eventId,
        userId: input.userId,
        side: input.side,
        amount: input.amount,
        status: 'ACTIVE',
        payout: 0,
        idempotencyKey: betKey,
      },
    });
    const updatedPool = await tx.predictionPool.update({
      where: { eventId_side: { eventId: input.eventId, side: input.side } },
      data: { totalStaked: { increment: input.amount }, betCount: { increment: 1 } },
    });
    if (!event.firstBetAt) {
      await tx.predictionEvent.update({
        where: { id: input.eventId },
        data: { firstBetAt: now },
      });
    }

    const yesPoolAfter = input.side === 'YES' ? updatedPool.totalStaked : yesPoolBefore;
    const noPoolAfter = input.side === 'NO' ? updatedPool.totalStaked : noPoolBefore;
    const estimate = estimateStakePayout(
      {
        stake: input.amount,
        sidePool: input.side === 'YES' ? yesPoolBefore : noPoolBefore,
        otherPool: input.side === 'YES' ? noPoolBefore : yesPoolBefore,
        commissionRate: event.commissionRate,
      },
      input.side,
    );

    return {
      duplicate: false,
      bet,
      balance: debit.newBalance,
      pools: { yes: yesPoolAfter, no: noPoolAfter, total: yesPoolAfter + noPoolAfter },
      estimate,
    };
  });
}

export interface PlayerBetHistoryItem {
  id: string;
  eventId: string;
  side: string;
  amount: number;
  status: string;
  payout: number;
  createdAt: string;
  settledAt: string | null;
  eventTitle: string;
  eventCategory: string;
  eventStatus: string;
  winningSide: string | null;
}

export async function getPlayerBetHistory(userId: string): Promise<{
  balance: number;
  bets: PlayerBetHistoryItem[];
  summary: {
    activeStake: number;
    totalStaked: number;
    totalPayout: number;
    totalRefunded: number;
    settledCount: number;
    lostCount: number;
    activeCount: number;
  };
}> {
  await closeExpiredEvents();
  const [bets, balance] = await Promise.all([
    prisma.predictionBet.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 250,
      include: {
        event: { select: { title: true, category: true, status: true, winningSide: true } },
      },
    }),
    prisma.creditBalance.findUnique({ where: { userId }, select: { balance: true } }),
  ]);

  const items: PlayerBetHistoryItem[] = bets.map((bet) => ({
    ...serializeBet(bet),
    eventTitle: bet.event.title,
    eventCategory: bet.event.category,
    eventStatus: bet.event.status,
    winningSide: bet.event.winningSide,
  }));

  let activeStake = 0;
  let totalStaked = 0;
  let totalPayout = 0;
  let totalRefunded = 0;
  let settledCount = 0;
  let lostCount = 0;
  let activeCount = 0;
  for (const item of items) {
    totalStaked += item.amount;
    if (item.status === 'ACTIVE') {
      activeStake += item.amount;
      activeCount += 1;
      continue;
    }
    // Voided bets return the original stake; those refunds are tracked
    // separately from winnings so "total paid out" reflects profit only.
    if (item.status === 'VOID') totalRefunded += item.payout;
    else totalPayout += item.payout;
    if (item.status === 'LOST') lostCount += 1;
    else settledCount += 1;
  }

  return {
    balance: balance?.balance ?? 0,
    bets: items,
    summary: {
      activeStake,
      totalStaked,
      totalPayout,
      totalRefunded,
      settledCount,
      lostCount,
      activeCount,
    },
  };
}

// Re-export pool helper for tests/API consumers that need plain breakdowns.
export { computePoolBreakdown };
