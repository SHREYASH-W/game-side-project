import { randomBytes } from 'node:crypto';
import type { Prisma } from '@prisma/client';

import { CreditService } from '@/lib/credits';
import { getGameConfig, pokerConfigSchema } from '@/lib/games/config';
import { prisma } from '@/lib/prisma';
import { evaluateBetGate } from '@/lib/risk';

import {
  PokerTable,
  PokerError,
  type Action,
  type PlayerSnapshot,
  type PokerTableState,
  type ShowdownResult,
} from './engine';

type Db = Prisma.TransactionClient;

type TableRow = {
  id: string;
  createdByUserId: string;
  name: string;
  isPrivate: boolean;
  joinCode: string | null;
  maxSeats: number;
  smallBlind: number;
  bigBlind: number;
  rakePercent: number;
  rakeCap: number;
  state: Prisma.JsonValue;
  chat: Prisma.JsonValue;
  liabilityDeducted: number;
  liabilityRefunded: number;
};

export interface PokerChatMessage {
  userId: string;
  username: string;
  message: string;
  at: string;
}

export interface PersistentPokerSnapshot {
  tableState: PlayerSnapshot['tableState'];
  chat: PokerChatMessage[];
  canDelete: boolean;
}

function asJson(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

function stateFromRow(row: TableRow): PokerTable {
  return PokerTable.fromState(row.state as unknown as PokerTableState, {
    smallBlind: row.smallBlind,
    bigBlind: row.bigBlind,
  });
}

function chatFromJson(value: Prisma.JsonValue): PokerChatMessage[] {
  return Array.isArray(value) ? (value as unknown as PokerChatMessage[]) : [];
}

async function lockTable(tx: Db, tableId: string): Promise<TableRow> {
  const rows = await tx.$queryRaw<TableRow[]>`
    SELECT * FROM "PokerTable" WHERE "id" = ${tableId} FOR UPDATE
  `;
  if (!rows[0]) throw new PokerError('Table not found');
  return rows[0];
}

async function saveTableState(tx: Db, table: PokerTable): Promise<void> {
  await tx.pokerTable.update({
    where: { id: table.id },
    data: { state: asJson(table.toState()) },
  });
}

function predictActionContribution(
  table: PokerTable,
  userId: string,
  action: Action,
  amount: number,
): number {
  const seat = table.seatFor(userId);
  if (!seat) throw new PokerError('Not seated at this table');
  const contributed = table.streetContributions[userId] ?? 0;
  const callAmount = Math.max(0, table.currentBet - contributed);
  switch (action) {
    case 'fold':
    case 'check':
      return 0;
    case 'call':
      return Math.max(0, Math.min(callAmount, seat.stack));
    case 'bet':
      return Math.max(0, Math.min(amount, seat.stack));
    case 'raise':
      return Math.max(0, Math.min(amount - contributed, seat.stack));
  }
}

function predictedBlinds(table: PokerTable): Array<{ userId: string; amount: number; stack: number }> {
  return table.previewNextBlinds().map((post) => ({
    userId: post.userId,
    amount: post.amount,
    stack: post.stack,
  }));
}

async function upsertTableBet(
  tx: Db,
  table: PokerTable,
  userId: string,
  contribution: number,
): Promise<void> {
  if (!table.sessionId) return;
  const idempotencyKey = `poker:bet:${table.id}:${table.handNo}:${userId}`;
  const betData = asJson({
    handNo: table.handNo,
    tableId: table.id,
    contributions: contribution,
    potentialPayout: contribution,
  });
  const existing = await tx.bet.findUnique({ where: { idempotencyKey } });
  if (existing) {
    await tx.bet.update({
      where: { id: existing.id },
      data: { amount: contribution, betData },
    });
  } else {
    await tx.bet.create({
      data: {
        sessionId: table.sessionId,
        userId,
        amount: contribution,
        betData,
        idempotencyKey,
      },
    });
  }
}

async function startHandIfReady(
  tx: Db,
  table: PokerTable,
  fromShowdown = false,
): Promise<void> {
  if (
    (table.phase !== 'waiting' && !(fromShowdown && table.phase === 'showdown')) ||
    table.fundedSeats().length < 2
  ) {
    return;
  }

  const config = await getGameConfig('poker');
  const pokerConfig = pokerConfigSchema.parse(config.parsedConfig);
  const blinds = predictedBlinds(table);
  for (const blind of blinds) {
    const gate = evaluateBetGate({
      stake: blind.amount,
      maxBet: pokerConfig.maxBuyIn,
      balance: blind.stack,
      potentialPayout: blind.amount,
      openExposure: 0,
      maxPayoutExposure: pokerConfig.maxPayoutExposure,
    });
    if (!gate.allowed) throw new PokerError(gate.reason ?? 'Poker blind was rejected.');
  }

  table.startHand();
  await tx.gameSession.updateMany({
    where: {
      gameSlug: 'poker',
      endedAt: null,
      state: { path: ['tableId'], equals: table.id },
    },
    data: { endedAt: new Date() },
  });
  const firstPlayer = table.fundedSeats()[0] ?? table.activeSeats()[0];
  if (!firstPlayer) throw new PokerError('No active players at this table');
  const session = await tx.gameSession.create({
    data: {
      userId: firstPlayer.userId,
      gameSlug: 'poker',
      initialBalance: 0,
      state: { tableId: table.id, handNo: table.handNo },
    },
  });
  table.sessionId = session.id;

  if (table.phase === 'showdown') {
    // Everyone was all-in from the blinds, so startHand ran the board out.
    // Record the posted blinds and settle the hand immediately.
    for (const blind of blinds) {
      if (blind.amount > 0) await upsertTableBet(tx, table, blind.userId, blind.amount);
    }
    await persistShowdown(tx, table, {});
    return;
  }

  for (const [userId, amount] of Object.entries(table.potContributions)) {
    if (amount > 0) await upsertTableBet(tx, table, userId, amount);
  }
}

async function persistShowdown(
  tx: Db,
  table: PokerTable,
  previousPot: Record<string, number>,
): Promise<void> {
  if (!table.sessionId) return;

  let result: ShowdownResult;
  if (table.lastShowdownResult) {
    result = table.lastShowdownResult;
  } else {
    // This covers a fold-win path on older serialized table states. The engine
    // already moved the pot into the sole remaining stack and cleared it.
    const potTotal = Object.values(previousPot).reduce((sum, amount) => sum + amount, 0);
    const winner = table.activeSeats().find((seat) => !seat.folded);
    if (potTotal === 0 || !winner) return;
    result = {
      pots: [{ amount: potTotal, rake: table.handRake, winnerIds: [winner.userId], contribution: potTotal }],
      handRanks: {},
    };
  }

  for (const pot of result.pots) {
    const net = pot.amount - pot.rake;
    const share = Math.floor(net / pot.winnerIds.length);
    const remainder = net - share * pot.winnerIds.length;
    for (const [index, winnerId] of pot.winnerIds.entries()) {
      await tx.bet.updateMany({
        where: { sessionId: table.sessionId, userId: winnerId },
        data: { payout: { increment: share + (index === 0 ? remainder : 0) } },
      });
    }
  }

  await tx.gameSession.update({
    where: { id: table.sessionId },
    data: {
      endedAt: new Date(),
      outcome: JSON.stringify({
        handNo: table.handNo,
        rake: table.handRake,
        pots: result.pots,
        handRanks: result.handRanks,
        community: table.community,
      }),
      finalBalance: table.activeSeats().reduce((sum, seat) => sum + seat.stack, 0),
    },
  });
}

export async function createPersistentPokerTable(input: {
  id: string;
  createdByUserId: string;
  name: string;
  isPrivate: boolean;
  joinCode?: string;
  maxSeats: number;
  smallBlind: number;
  bigBlind: number;
  rakePercent: number;
  rakeCap: number;
}): Promise<PokerTable> {
  const table = new PokerTable(input);
  await prisma.pokerTable.create({
    data: {
      ...input,
      joinCode: input.joinCode ?? null,
      state: asJson(table.toState()),
      chat: [],
      liabilityDeducted: 0,
      liabilityRefunded: 0,
    },
  });
  return table;
}

export async function listPersistentPublicTables(userId: string, isAdmin: boolean): Promise<{
  id: string;
  name: string;
  occupiedSeats: number;
  maxSeats: number;
  canDelete: boolean;
}[]> {
  const rows = await prisma.pokerTable.findMany({
    where: { isPrivate: false },
    orderBy: { createdAt: 'desc' },
    select: { id: true, name: true, maxSeats: true, state: true, createdByUserId: true },
  });
  return rows.map((row) => {
    const state = row.state as unknown as PokerTableState;
    return {
      id: row.id,
      name: row.name,
      maxSeats: row.maxSeats,
      occupiedSeats: state.seats.filter(Boolean).length,
      canDelete: isAdmin || row.createdByUserId === userId,
    };
  });
}

export async function joinPersistentPokerTable(input: {
  tableId: string;
  userId: string;
  username: string;
  buyIn: number;
  joinCode?: string;
  isAdmin: boolean;
}): Promise<PersistentPokerSnapshot> {
  return prisma.$transaction(async (tx) => {
    const row = await lockTable(tx, input.tableId);
    const table = stateFromRow(row);

    // A page refresh/reconnect must reuse the funded seat without checking the
    // player's now-reduced account balance or charging the buy-in again.
    if (!table.seatFor(input.userId)) {
      if (row.isPrivate && row.joinCode !== input.joinCode) throw new PokerError('Invalid join code');
      const pokerConfig = await loadPokerConfig();
      if (input.buyIn < pokerConfig.minBuyIn || input.buyIn > pokerConfig.maxBuyIn) {
        throw new PokerError(`Buy-in must be between ${pokerConfig.minBuyIn} and ${pokerConfig.maxBuyIn}.`);
      }
      const balanceRow = await tx.creditBalance.findUnique({
        where: { userId: input.userId },
        select: { balance: true },
      });
      const buyInGate = evaluateBetGate({
        stake: input.buyIn,
        maxBet: pokerConfig.maxBuyIn,
        balance: balanceRow?.balance ?? 0,
        potentialPayout: input.buyIn,
        openExposure: 0,
        maxPayoutExposure: pokerConfig.maxPayoutExposure,
      });
      if (!buyInGate.allowed) throw new PokerError(buyInGate.reason ?? 'Poker buy-in was rejected.');
      table.join(input.userId, input.username, input.buyIn);
      const debit = await CreditService.adjustInTransaction(tx, {
        userId: input.userId,
        amount: -input.buyIn,
        type: 'DEDUCTION',
        reason: `poker buy-in`,
        idempotencyKey: `poker:buyin:${table.id}:${input.userId}:${randomBytes(8).toString('hex')}`,
      });
      if (debit.duplicate) throw new PokerError('Duplicate poker buy-in. Please retry.');
      row.liabilityDeducted += input.buyIn;
    }

    await startHandIfReady(tx, table);
    await tx.pokerTable.update({
      where: { id: row.id },
      data: {
        state: asJson(table.toState()),
        liabilityDeducted: row.liabilityDeducted,
      },
    });

    return {
      tableState: table.snapshot(input.userId).tableState,
      chat: chatFromJson(row.chat),
      canDelete: input.isAdmin || row.createdByUserId === input.userId,
    };
  }, { isolationLevel: 'Serializable' });
}

async function loadPokerConfig() {
  const config = await getGameConfig('poker');
  return pokerConfigSchema.parse(config.parsedConfig);
}

export async function getPersistentPokerSnapshot(
  tableId: string,
  userId: string,
  isAdmin: boolean,
): Promise<PersistentPokerSnapshot> {
  const row = await prisma.pokerTable.findUnique({ where: { id: tableId } });
  if (!row) throw new PokerError('Table not found');
  const table = stateFromRow(row as unknown as TableRow);
  if (!table.seatFor(userId)) throw new PokerError('Not seated at this table');
  return {
    tableState: table.snapshot(userId).tableState,
    chat: chatFromJson(row.chat),
    canDelete: isAdmin || row.createdByUserId === userId,
  };
}

export async function actPersistentPokerTable(input: {
  tableId: string;
  userId: string;
  action: Action;
  amount: number;
  isAdmin: boolean;
}): Promise<PersistentPokerSnapshot> {
  const pokerConfig = await loadPokerConfig();
  return prisma.$transaction(async (tx) => {
    const row = await lockTable(tx, input.tableId);
    const table = stateFromRow(row);
    const seat = table.seatFor(input.userId);
    if (!seat) throw new PokerError('Not seated at this table');

    const previousPot = { ...table.potContributions };
    const previousContribution = table.potContributions[input.userId] ?? 0;
    const predicted = predictActionContribution(table, input.userId, input.action, input.amount);
    if (predicted > 0) {
      const gate = evaluateBetGate({
        stake: predicted,
        maxBet: pokerConfig.maxBuyIn,
        balance: seat.stack,
        potentialPayout: predicted,
        openExposure: 0,
        maxPayoutExposure: pokerConfig.maxPayoutExposure,
      });
      if (!gate.allowed) throw new PokerError(gate.reason ?? 'Poker action rejected.');
    }

    table.act(input.userId, input.action, input.amount);
    const updatedContribution = table.potContributions[input.userId] ?? 0;
    if (updatedContribution > previousContribution) {
      await upsertTableBet(tx, table, input.userId, updatedContribution);
    }
    if (table.phase === 'showdown') await persistShowdown(tx, table, previousPot);
    await saveTableState(tx, table);

    return {
      tableState: table.snapshot(input.userId).tableState,
      chat: chatFromJson(row.chat),
      canDelete: input.isAdmin || row.createdByUserId === input.userId,
    };
  }, { isolationLevel: 'Serializable' });
}

export async function startNextPersistentPokerHand(
  tableId: string,
  userId: string,
  isAdmin: boolean,
): Promise<PersistentPokerSnapshot> {
  return prisma.$transaction(async (tx) => {
    const row = await lockTable(tx, tableId);
    const table = stateFromRow(row);
    if (!table.seatFor(userId)) throw new PokerError('Not seated at this table');
    if (table.phase !== 'showdown') throw new PokerError('The current hand is not finished yet');
    if (table.fundedSeats().length < 2) {
      throw new PokerError('Need at least 2 players with chips to start the next hand.');
    }

    await startHandIfReady(tx, table, true);
    await saveTableState(tx, table);
    return {
      tableState: table.snapshot(userId).tableState,
      chat: chatFromJson(row.chat),
      canDelete: isAdmin || row.createdByUserId === userId,
    };
  }, { isolationLevel: 'Serializable' });
}

export async function leavePersistentPokerTable(tableId: string, userId: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const row = await lockTable(tx, tableId);
    const table = stateFromRow(row);
    const seat = table.seatFor(userId);
    if (!seat) return;
    if (table.phase !== 'waiting' && table.phase !== 'showdown' && seat.allIn) {
      throw new PokerError('You are all-in; wait for the hand to finish before leaving.');
    }

    const wasHandInProgress = table.phase !== 'waiting' && table.phase !== 'showdown';
    const previousPot = { ...table.potContributions };
    table.forceFold(userId);
    if (wasHandInProgress && table.phase === 'showdown') {
      await persistShowdown(tx, table, previousPot);
    }

    const refundable = Math.max(0, row.liabilityDeducted - row.liabilityRefunded);
    const refund = Math.min(seat.stack, refundable);
    if (refund > 0) {
      const result = await CreditService.adjustInTransaction(tx, {
        userId,
        amount: refund,
        type: 'WIN',
        reason: 'poker stack refund',
        idempotencyKey: `poker:refund:${tableId}:${userId}:${row.liabilityRefunded}`,
      });
      if (!result.duplicate) row.liabilityRefunded += refund;
    }

    table.leave(userId);
    await tx.pokerTable.update({
      where: { id: row.id },
      data: {
        state: asJson(table.toState()),
        liabilityRefunded: row.liabilityRefunded,
      },
    });
  }, { isolationLevel: 'Serializable' });
}

export async function deletePersistentPokerTable(tableId: string, userId: string, isAdmin: boolean): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const row = await lockTable(tx, tableId);
    if (!isAdmin && row.createdByUserId !== userId) throw new PokerError('Only the table host can delete it.');

    const table = stateFromRow(row);
    if (table.phase !== 'waiting' && table.phase !== 'showdown') {
      throw new PokerError('Finish the current hand before deleting this table.');
    }

    // At a safe table boundary, return every remaining funded stack before
    // deleting the live table. Bet/session history and the immutable credit
    // ledger remain available for audit.
    let remainingLiability = Math.max(0, row.liabilityDeducted - row.liabilityRefunded);
    for (const seat of table.activeSeats()) {
      const refund = Math.min(seat.stack, remainingLiability);
      if (refund <= 0) continue;

      const result = await CreditService.adjustInTransaction(tx, {
        userId: seat.userId,
        amount: refund,
        type: 'WIN',
        reason: 'poker table closure refund',
        idempotencyKey: `poker:close-refund:${tableId}:${seat.userId}:${row.liabilityRefunded}`,
      });
      if (!result.duplicate) {
        remainingLiability -= refund;
        row.liabilityRefunded += refund;
      }
    }

    await tx.pokerTable.delete({ where: { id: tableId } });
  }, { isolationLevel: 'Serializable' });
}

export async function sendPersistentPokerChat(input: {
  tableId: string;
  userId: string;
  username: string;
  message: string;
  isAdmin: boolean;
}): Promise<PersistentPokerSnapshot> {
  const message = input.message.replace(/[<>]/g, '').trim().slice(0, 200);
  if (!message) throw new PokerError('Message is empty');

  return prisma.$transaction(async (tx) => {
    const row = await lockTable(tx, input.tableId);
    const table = stateFromRow(row);
    if (!table.seatFor(input.userId)) throw new PokerError('Not seated at this table');
    const chat = chatFromJson(row.chat);
    chat.push({
      userId: input.userId,
      username: input.username,
      message,
      at: new Date().toISOString(),
    });
    const boundedChat = chat.slice(-100);
    await tx.pokerTable.update({
      where: { id: row.id },
      data: { chat: asJson(boundedChat) },
    });
    return {
      tableState: table.snapshot(input.userId).tableState,
      chat: boundedChat,
      canDelete: input.isAdmin || row.createdByUserId === input.userId,
    };
  }, { isolationLevel: 'Serializable' });
}
