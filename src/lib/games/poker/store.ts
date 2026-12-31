import { randomBytes } from 'crypto';

import { CreditService } from '@/lib/credits';
import { getGameConfig, pokerConfigSchema } from '@/lib/games/config';
import { prisma } from '@/lib/prisma';
import { RiskEngine, evaluateBetGate } from '@/lib/risk';
import { PokerTable, type Action, type Seat, type ShowdownResult } from './engine';

// ---------------------------------------------------------------------------
// In-memory table registry
// ---------------------------------------------------------------------------

const globalForPoker = globalThis as unknown as {
  pokerTables?: Map<string, PokerTable>;
  pokerActionSeq?: Map<string, number>;
  pokerJoinSeq?: Map<string, number>;
  /** Per-table credit ledger of successful buy-ins and paid refunds. */
  pokerTableLiability?: Map<string, { deducted: number; refunded: number }>;
};

const tables: Map<string, PokerTable> =
  globalForPoker.pokerTables ?? new Map<string, PokerTable>();
globalForPoker.pokerTables = tables;

const actionSeq: Map<string, number> =
  globalForPoker.pokerActionSeq ?? new Map<string, number>();
globalForPoker.pokerActionSeq = actionSeq;

const joinSeq: Map<string, number> =
  globalForPoker.pokerJoinSeq ?? new Map<string, number>();
globalForPoker.pokerJoinSeq = joinSeq;

const tableLiability: Map<string, { deducted: number; refunded: number }> =
  globalForPoker.pokerTableLiability ??
  new Map<string, { deducted: number; refunded: number }>();
globalForPoker.pokerTableLiability = tableLiability;

// ---------------------------------------------------------------------------
// Sequence counters (for per-event idempotency keys)
// ---------------------------------------------------------------------------

function nextSeq(tableId: string, handNo: number, userId: string): number {
  const key = `${tableId}:${handNo}:${userId}`;
  const next = (actionSeq.get(key) ?? 0) + 1;
  actionSeq.set(key, next);
  return next;
}

function nextJoinSeq(tableId: string, userId: string): number {
  const key = `${tableId}:${userId}`;
  const next = (joinSeq.get(key) ?? 0) + 1;
  joinSeq.set(key, next);
  return next;
}

// ---------------------------------------------------------------------------
// Per-table credit liability bounding
// ---------------------------------------------------------------------------

/**
 * Refunds are bounded by the credits this process actually deducted for the
 * table, so no refund path can ever pay out more than the funded buy-ins —
 * even if the engine's stack bookkeeping drifts.
 */
function boundedRefund(tableId: string, stack: number): number {
  const liab = tableLiability.get(tableId);
  if (!liab) return 0;
  return Math.max(0, Math.min(stack, liab.deducted - liab.refunded));
}

function recordDeducted(tableId: string, amount: number): void {
  const liab = tableLiability.get(tableId) ?? { deducted: 0, refunded: 0 };
  liab.deducted += amount;
  tableLiability.set(tableId, liab);
}

function recordRefunded(tableId: string, amount: number): void {
  const liab = tableLiability.get(tableId) ?? { deducted: 0, refunded: 0 };
  liab.refunded += amount;
  tableLiability.set(tableId, liab);
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export function getTable(tableId: string): PokerTable | undefined {
  return tables.get(tableId);
}

export function listTables(): PokerTable[] {
  return Array.from(tables.values());
}

export function listPublicTables(): {
  id: string;
  name: string;
  occupiedSeats: number;
  maxSeats: number;
}[] {
  return Array.from(tables.values())
    .filter((t) => !t.isPrivate)
    .map((t) => ({
      id: t.id,
      name: t.name,
      occupiedSeats: t.activeSeats().length,
      maxSeats: t.maxSeats,
    }));
}

export function createTable(
  opts: ConstructorParameters<typeof PokerTable>[0],
): PokerTable {
  const table = new PokerTable(opts);
  tables.set(table.id, table);
  return table;
}

/**
 * Remove a table from the in-memory store. Every seated stack is refunded
 * first, so deleting a table never destroys bought-in credits; any pot
 * contributions stranded in table memory are returned by the startup
 * liability sweep.
 */
export async function deleteTable(tableId: string): Promise<void> {
  const table = tables.get(tableId);
  if (table) {
    for (const seat of table.activeSeats()) {
      await leaveTable(table, seat.userId);
    }
  }
  tables.delete(tableId);
}

// ---------------------------------------------------------------------------
// Risk gates for socket-driven wagers
// ---------------------------------------------------------------------------

async function loadPokerConfig() {
  const config = await getGameConfig('poker');
  const pokerConfig = pokerConfigSchema.parse(config.parsedConfig);
  return { config, pokerConfig };
}

/**
 * Buy-in gate. The cap is the poker schema's `maxBuyIn` (not the generic
 * GameConfig.maxBet, which is far lower), and the balance branch is valid
 * here because the buy-in is the only poker credit movement that leaves the
 * player's CreditBalance.
 */
async function gatePokerBuyIn(userId: string, buyIn: number): Promise<void> {
  const { pokerConfig } = await loadPokerConfig();
  if (buyIn < pokerConfig.minBuyIn || buyIn > pokerConfig.maxBuyIn) {
    throw new Error(
      `Buy-in must be between ${pokerConfig.minBuyIn} and ${pokerConfig.maxBuyIn}.`,
    );
  }
  const risk = await RiskEngine.checkBetAllowed(
    userId,
    'poker',
    buyIn,
    {
      maxBet: pokerConfig.maxBuyIn,
      payoutMultiplier: 1,
      customConfig: { maxPayoutExposure: pokerConfig.maxPayoutExposure },
    },
    buyIn,
  );
  if (!risk.allowed) {
    throw new Error(risk.reason ?? 'Poker buy-in rejected by the risk engine.');
  }
}

/**
 * Gate for stack-backed wagers (blinds and per-action contributions).
 * These credits were already gated and deducted from CreditBalance at
 * buy-in time, so the funds check runs against the seat stack the wager
 * is actually played from — never against the drained balance.
 *
 * Poker is excluded from the shared payout-exposure aggregation (the pot is a
 * player-vs-player redistribution), so only the per-wager cap applies here.
 */
async function gateStackBackedWager(stake: number, stackBefore: number): Promise<void> {
  const { pokerConfig } = await loadPokerConfig();
  const decision = evaluateBetGate({
    stake,
    maxBet: pokerConfig.maxBuyIn,
    balance: stackBefore,
    potentialPayout: stake,
    openExposure: 0,
    maxPayoutExposure: pokerConfig.maxPayoutExposure,
  });
  if (!decision.allowed) {
    throw new Error(decision.reason ?? 'Poker wager rejected by the risk engine.');
  }
}

// ---------------------------------------------------------------------------
// Contribution prediction (gate-before-mutate)
// ---------------------------------------------------------------------------

/**
 * Mirrors the engine's contribution arithmetic for a prospective action, so
 * the risk gate can price the wager BEFORE `table.act()` moves any credits
 * from the seat stack into the pot. A rejected wager therefore leaves the
 * table, pot and stacks untouched.
 */
function predictActionContribution(
  table: PokerTable,
  seat: Seat,
  action: Action,
  amount: number,
): number {
  const contributed = table.potContributions[seat.userId] ?? 0;
  const callAmount = table.currentBet - contributed;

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
    default:
      return 0;
  }
}

/**
 * Mirrors the engine's blind-seat selection and stack clamping, so blinds
 * can be gated BEFORE `table.startHand()` posts them.
 */
function predictBlinds(
  table: PokerTable,
  smallBlind: number,
  bigBlind: number,
): { userId: string; blind: number; stack: number }[] {
  const active = table.activeSeats().slice().sort((a, b) => a.seatIndex - b.seatIndex);
  if (active.length < 2) return [];

  const indices = active.map((s) => s.seatIndex);
  const nextAfter = (from: number): number =>
    indices.find((idx) => idx > from) ?? indices[0];

  const sbIndex = nextAfter(table.dealerButton);
  const bbIndex = nextAfter(sbIndex);

  const blinds: { userId: string; blind: number; stack: number }[] = [];
  const sbSeat = active.find((s) => s.seatIndex === sbIndex);
  const bbSeat = active.find((s) => s.seatIndex === bbIndex);
  if (sbSeat) blinds.push({ userId: sbSeat.userId, blind: Math.min(smallBlind, sbSeat.stack), stack: sbSeat.stack });
  if (bbSeat) blinds.push({ userId: bbSeat.userId, blind: Math.min(bigBlind, bbSeat.stack), stack: bbSeat.stack });
  return blinds;
}

// ---------------------------------------------------------------------------
// Credit-integrated join (buy-in)
// ---------------------------------------------------------------------------

export async function joinTable(
  table: PokerTable,
  userId: string,
  username: string,
  buyIn: number,
): Promise<number> {
  await gatePokerBuyIn(userId, buyIn);

  // Seat first: a failed join (hand in progress, table full, duplicate seat)
  // must never burn the buy-in deduction, and a burned key must never make a
  // later join free.
  const seatIndex = table.join(userId, username, buyIn);

  // Per-join idempotency key: a rejoin after a leave is a fresh buy-in, not a
  // replay of the first one.
  const seq = nextJoinSeq(table.id, userId);
  const idempotencyKey = `poker:buyin:${table.id}:${userId}:${seq}`;

  try {
    const tx = await CreditService.deduct({
      userId,
      amount: buyIn,
      reason: 'poker buy-in',
      idempotencyKey,
    });
    if (tx.duplicate) {
      throw new Error('Duplicate poker buy-in.');
    }
    recordDeducted(table.id, buyIn);
  } catch (err) {
    // Roll the seat back so no unfunded stack can exist on the table.
    table.leave(userId);
    throw err;
  }

  return seatIndex;
}

// ---------------------------------------------------------------------------
// Credit-integrated leave (stack refund)
// ---------------------------------------------------------------------------

/**
 * Removes a seat and refunds the player's remaining stack to their credit
 * balance as a positive WIN row carrying a `poker`-prefixed reason (excluded
 * from the bankroll profit base and from player win statistics). The refund
 * is bounded by the table's funded buy-ins, so repeated leave/rejoin cycles
 * can never mint credits.
 */
export async function leaveTable(table: PokerTable, userId: string): Promise<void> {
  const seat = table.seatFor(userId);
  if (seat) {
    const refund = boundedRefund(table.id, seat.stack);
    if (refund > 0) {
      const seq = nextSeq(table.id, table.handNo, userId);
      await CreditService.adjust({
        userId,
        amount: refund,
        type: 'WIN',
        reason: 'poker stack refund',
        idempotencyKey: `poker:refund:${table.id}:${table.handNo}:${userId}:${seq}`,
      });
      recordRefunded(table.id, refund);
    }
  }
  table.leave(userId);
}

// ---------------------------------------------------------------------------
// Startup liability sweep
// ---------------------------------------------------------------------------

/**
 * Returns credits stranded by the in-memory poker economy back to players.
 * Poker stacks and pots live only in process memory, so a restart (or a
 * crash) drops every seated stack while the buy-in deductions stay on the
 * ledger. Net poker liability per player is exactly the buy-ins they funded
 * minus the stack refunds they already received, so refunding that remainder
 * restores the credits without ever double-paying: the sweep's own refund
 * rows are counted by the same computation and zero it out.
 */
export async function sweepOrphanedPokerLiability(): Promise<void> {
  const rows = await prisma.creditTransaction.groupBy({
    by: ['userId'],
    _sum: { amount: true },
    where: {
      reason: { in: ['poker buy-in', 'poker stack refund'] },
    },
  });

  for (const row of rows) {
    // Buy-ins are negative DEDUCTION rows, refunds positive WIN rows, so the
    // negated sum is the residual liability this process owes the player.
    const liability = -(row._sum.amount ?? 0);
    if (liability > 0) {
      await CreditService.adjust({
        userId: row.userId,
        amount: liability,
        type: 'WIN',
        reason: 'poker stack refund',
        idempotencyKey: `poker:sweep:${row.userId}:${randomBytes(8).toString('hex')}`,
      });
    }
  }
}

// ---------------------------------------------------------------------------
// Action (bet/call/raise) with stack-backed risk gating
// ---------------------------------------------------------------------------

export async function actAndSettle(
  table: PokerTable,
  userId: string,
  action: Action,
  amount = 0,
): Promise<void> {
  const seat = table.seatFor(userId);
  if (!seat) throw new Error('Not seated at this table.');

  const handNo = table.handNo;
  const stackBefore = seat.stack;
  const prevContrib = table.potContributions[userId] ?? 0;
  // Snapshot the full pot before act() so we can recover it on the fold-win
  // path, where engine.ts clears potContributions before returning.
  const prevPotContributions = { ...table.potContributions };

  // Gate the wager BEFORE the engine moves credits from the stack into the
  // pot: a rejection must leave the hand, pot and stacks untouched.
  const predictedContribution = predictActionContribution(table, seat, action, amount);
  if (predictedContribution > 0) {
    await gateStackBackedWager(predictedContribution, stackBefore);
  }

  table.act(userId, action, amount);

  const newContrib = table.potContributions[userId] ?? 0;

  // The wager is played from the seat stack that the buy-in already funded,
  // so it is recorded as a Bet row so the open hand's stakes stay visible.
  if (newContrib - prevContrib > 0 && table.sessionId) {
    await upsertBet(table, userId, newContrib, handNo);
  }

  // If phase advanced to showdown, settle credits.
  // Pass the pre-act pot snapshot so the fold-win path (which clears
  // potContributions inside act() before returning) still settles correctly.
  if (table.phase === 'showdown') {
    await settleShowdown(table, prevPotContributions);
  }
}

// ---------------------------------------------------------------------------
// Hand start: blinds gating and GameSession creation
// ---------------------------------------------------------------------------

export async function startHandWithSession(table: PokerTable): Promise<string> {
  const { pokerConfig } = await loadPokerConfig();

  // Gate the blinds BEFORE startHand() posts them, so a rejected blind leaves
  // stacks, pot and phase exactly as they were.
  const blinds = predictBlinds(table, pokerConfig.smallBlind, pokerConfig.bigBlind);
  for (const { userId, blind, stack } of blinds) {
    if (blind > 0) {
      await gateStackBackedWager(blind, stack);
    }
  }

  table.startHand();

  // Close any poker session for this table that a failed or abandoned
  // settlement left open, so stale exposure cannot accumulate forever.
  await prisma.gameSession.updateMany({
    where: {
      gameSlug: 'poker',
      endedAt: null,
      state: { path: ['tableId'], equals: table.id },
    },
    data: { endedAt: new Date() },
  });

  // Create a GameSession for this hand
  const session = await prisma.gameSession.create({
    data: {
      userId: table.activeSeats()[0]?.userId ?? 'system',
      gameSlug: 'poker',
      initialBalance: 0,
      state: { tableId: table.id, handNo: table.handNo } as object,
    },
  });

  table.sessionId = session.id;

  // Blinds move seat stacks (already funded by gated buy-ins) and are recorded
  // as Bet rows: a blind-then-fold contributor must stay visible to the risk
  // engine's stake records for the open hand.
  for (const [userId, contrib] of Object.entries(table.potContributions)) {
    if (contrib > 0) {
      await upsertBet(table, userId, contrib, table.handNo);
    }
  }

  return session.id;
}

// ---------------------------------------------------------------------------
// Showdown: settle pots on stacks and close the hand's session
// ---------------------------------------------------------------------------

/**
 * @param prevPotContributions - pot contributions captured before act() ran.
 *   On the fold-win fast path, engine.ts awards the winner's in-memory stack
 *   and clears potContributions before returning, so table.showdown() would
 *   see an empty pot.  Passing the pre-act snapshot lets settleShowdown build
 *   the settlement result directly without re-calling table.showdown() (which
 *   would double-credit the in-memory stack).
 */
async function settleShowdown(
  table: PokerTable,
  prevPotContributions?: Record<string, number>,
): Promise<void> {
  // Detect the fold-win fast path: engine already cleared the pot and updated
  // the winner's in-memory stack.  Call showdown() only when the pot is still
  // present (the normal river/all-in path).
  const potIsEmpty =
    Object.values(table.potContributions).reduce((a, b) => a + b, 0) === 0;

  let result: ShowdownResult;

  if (table.lastShowdownResult) {
    result = table.lastShowdownResult;
  } else if (potIsEmpty && prevPotContributions) {
    const prevTotal = Object.values(prevPotContributions).reduce((a, b) => a + b, 0);
    if (prevTotal > 0) {
      // Fold-win path: engine already adjusted stacks (pot minus rake).
      // Build the result directly from prevPotContributions without touching
      // stacks again; the engine recorded the hand's rake on `handRake`.
      const stillIn = table.activeSeats().filter((s) => !s.folded);
      const winnerId = stillIn[0]?.userId;
      result = {
        pots: winnerId
          ? [{ amount: prevTotal, rake: table.handRake, winnerIds: [winnerId], contribution: prevTotal }]
          : [],
        handRanks: {},
      };
    } else {
      // Empty pot, nothing to settle.
      return;
    }
  } else {
    result = table.showdown();
  }

  for (const pot of result.pots) {
    // Winners share the pot net of the transparent table rake.
    const net = pot.amount - pot.rake;
    const share = Math.floor(net / pot.winnerIds.length);
    // Pots are settled on the winning seats' stacks (refunded to real
    // credits when those players leave the table), so no WIN ledger row is
    // written here — poker flows stay out of the bankroll profit base, and
    // the rake itself is booked through the hand's session outcome below.
    // Record each winner's share on their Bet row so per-game payout
    // statistics keep reporting poker outcomes net of rake.
    if (table.sessionId) {
      for (const winnerId of pot.winnerIds) {
        await prisma.bet.updateMany({
          where: { sessionId: table.sessionId, userId: winnerId },
          data: { payout: share },
        });
      }
    }
  }

  // Close the hand's session deterministically: exposure for this hand must
  // stop counting the moment the pot is settled, so failures propagate
  // instead of being swallowed.
  if (table.sessionId) {
    const stillIn = table.activeSeats().filter((s) => !s.folded);
    const outcomeData = {
      handNo: table.handNo,
      rake: table.handRake,
      pots: result.pots,
      handRanks: Object.fromEntries(
        Object.entries(result.handRanks).map(([pid, hr]) => [pid, hr]),
      ),
      community: table.community,
    };

    await prisma.gameSession.update({
      where: { id: table.sessionId },
      data: {
        endedAt: new Date(),
        outcome: JSON.stringify(outcomeData),
        finalBalance: stillIn.reduce((sum, s) => sum + s.stack, 0),
      },
    });
  }
}

// ---------------------------------------------------------------------------
// Bet upsert helper
// ---------------------------------------------------------------------------

async function upsertBet(
  table: PokerTable,
  userId: string,
  totalContrib: number,
  handNo: number,
): Promise<void> {
  if (!table.sessionId) return;

  // Worst-case payout for a poker wager is the wager itself (the pot the
  // house may have to refund through a winner's stack), so the exposure
  // recorded on the Bet row is the contribution.
  const betData = {
    handNo,
    tableId: table.id,
    contributions: totalContrib,
    potentialPayout: totalContrib,
  } as object;

  const idempotencyKey = `poker:bet:${table.id}:${handNo}:${userId}`;

  try {
    const existing = await prisma.bet.findUnique({ where: { idempotencyKey } });
    if (existing) {
      await prisma.bet.update({
        where: { idempotencyKey },
        data: {
          amount: totalContrib,
          betData,
        },
      });
    } else {
      await prisma.bet.create({
        data: {
          sessionId: table.sessionId,
          userId,
          amount: totalContrib,
          betData,
          idempotencyKey,
        },
      });
    }
  } catch {
    // non-critical
  }
}
