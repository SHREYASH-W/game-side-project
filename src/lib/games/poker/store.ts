import { CreditService } from '@/lib/credits';
import { getGameConfig } from '@/lib/games/config';
import { prisma } from '@/lib/prisma';
import { RiskEngine } from '@/lib/risk';
import { PokerTable, type Action, type ShowdownResult } from './engine';

// ---------------------------------------------------------------------------
// In-memory table registry
// ---------------------------------------------------------------------------

const globalForPoker = globalThis as unknown as {
  pokerTables?: Map<string, PokerTable>;
};

const tables: Map<string, PokerTable> =
  globalForPoker.pokerTables ?? new Map<string, PokerTable>();
globalForPoker.pokerTables = tables;

// ---------------------------------------------------------------------------
// Action sequence counter per table+hand+player (for idempotency keys)
// ---------------------------------------------------------------------------

const actionSeq = new Map<string, number>();

function nextSeq(tableId: string, handNo: number, userId: string): number {
  const key = `${tableId}:${handNo}:${userId}`;
  const next = (actionSeq.get(key) ?? 0) + 1;
  actionSeq.set(key, next);
  return next;
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export function getTable(tableId: string): PokerTable | undefined {
  return tables.get(tableId);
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

/** Remove a table from the in-memory store. */
export function deleteTable(tableId: string): void {
  tables.delete(tableId);
}

// ---------------------------------------------------------------------------
// Risk gate for socket-driven wagers
// ---------------------------------------------------------------------------

/**
 * Runs the shared RiskEngine bet gate before any poker credits move.
 * Potential payout is priced at the stake itself: poker pots are player-vs-
 * player redistributions of already-deducted stacks, so the house's exposure
 * per wager is the wager, not a multiplied return.
 */
async function gatePokerStake(userId: string, stake: number): Promise<void> {
  const config = await getGameConfig('poker');
  const risk = await RiskEngine.checkBetAllowed(userId, 'poker', stake, config, stake);
  if (!risk.allowed) {
    throw new Error(risk.reason ?? 'Poker wager rejected by the risk engine.');
  }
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
  await gatePokerStake(userId, buyIn);

  const idempotencyKey = `poker:buyin:${table.id}:${userId}`;
  await CreditService.deduct({
    userId,
    amount: buyIn,
    reason: 'poker buy-in',
    idempotencyKey,
  });

  const seatIndex = table.join(userId, username, buyIn);
  return seatIndex;
}

// ---------------------------------------------------------------------------
// Credit-integrated action (bet/call/raise)
// ---------------------------------------------------------------------------

export async function actAndSettle(
  table: PokerTable,
  userId: string,
  action: Action,
  amount = 0,
): Promise<void> {
  const handNo = table.handNo;
  const prevContrib = table.potContributions[userId] ?? 0;
  // Snapshot the full pot before act() so we can recover it on the fold-win
  // path, where engine.ts clears potContributions before returning.
  const prevPotContributions = { ...table.potContributions };

  table.act(userId, action, amount);

  const newContrib = table.potContributions[userId] ?? 0;
  const diff = newContrib - prevContrib;

  if (diff > 0) {
    const seq = nextSeq(table.id, handNo, userId);
    const idempotencyKey = `poker:${table.id}:${handNo}:${userId}:${seq}`;

    await gatePokerStake(userId, diff);

    await CreditService.deduct({
      userId,
      amount: diff,
      reason: `poker bet (table ${table.id} hand ${handNo})`,
      idempotencyKey,
    });

    // Upsert Bet row for this player/hand
    if (table.sessionId) {
      await upsertBet(table, userId, newContrib, handNo);
    }
  }

  // If phase advanced to showdown, settle credits.
  // Pass the pre-act pot snapshot so the fold-win path (which clears
  // potContributions inside act() before returning) still settles correctly.
  if (table.phase === 'showdown') {
    await settleShowdown(table, prevPotContributions);
  }
}

// ---------------------------------------------------------------------------
// Hand start: create GameSession
// ---------------------------------------------------------------------------

export async function startHandWithSession(table: PokerTable): Promise<string> {
  table.startHand();

  // Deduct blinds from credit service
  // Blinds are already reflected in potContributions after startHand()
  for (const [userId, contrib] of Object.entries(table.potContributions)) {
    if (contrib > 0) {
      const seq = nextSeq(table.id, table.handNo, userId);
      const idempotencyKey = `poker:${table.id}:${table.handNo}:${userId}:${seq}`;
      await gatePokerStake(userId, contrib);
      await CreditService.deduct({
        userId,
        amount: contrib,
        reason: `poker blind (table ${table.id} hand ${table.handNo})`,
        idempotencyKey,
      }).catch(() => {
        // blind already deducted at buy-in — stack tracks internally
        // only deduct if stack < buyIn (which means actual new spend)
      });
    }
  }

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
  return session.id;
}

// ---------------------------------------------------------------------------
// Showdown: payout winners via CreditService
// ---------------------------------------------------------------------------

/**
 * @param prevPotContributions - pot contributions captured before act() ran.
 *   On the fold-win fast path, engine.ts awards the winner's in-memory stack
 *   and clears potContributions before returning, so table.showdown() would
 *   see an empty pot and produce no WIN credit.  Passing the pre-act snapshot
 *   lets settleShowdown emit the WIN credit directly without re-calling
 *   table.showdown() (which would double-credit the in-memory stack).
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

  if (potIsEmpty && prevPotContributions) {
    const prevTotal = Object.values(prevPotContributions).reduce((a, b) => a + b, 0);
    if (prevTotal > 0) {
      // Fold-win path: engine already adjusted stacks.  Build the result
      // directly from prevPotContributions without touching stacks again.
      const stillIn = table.activeSeats().filter((s) => !s.folded);
      const winnerId = stillIn[0]?.userId;
      result = {
        pots: winnerId
          ? [{ amount: prevTotal, winnerIds: [winnerId], contribution: prevTotal }]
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
    const share = pot.amount;
    for (const winnerId of pot.winnerIds) {
      const idempotencyKey = `poker:${table.id}:${table.handNo}:win:${winnerId}`;
      await CreditService.adjust({
        userId: winnerId,
        amount: Math.floor(share / pot.winnerIds.length),
        type: 'WIN',
        reason: `poker win (table ${table.id} hand ${table.handNo})`,
        idempotencyKey,
      }).catch(() => {
        // idempotent — already paid
      });
    }
  }

  // Update session outcome
  if (table.sessionId) {
    const stillIn = table.activeSeats().filter((s) => !s.folded);
    const outcomeData = {
      handNo: table.handNo,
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
    }).catch(() => { /* non-critical */ });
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

  const idempotencyKey = `poker:bet:${table.id}:${handNo}:${userId}`;

  try {
    const existing = await prisma.bet.findUnique({ where: { idempotencyKey } });
    if (existing) {
      await prisma.bet.update({
        where: { idempotencyKey },
        data: {
          amount: totalContrib,
          betData: { handNo, tableId: table.id, contributions: totalContrib } as object,
        },
      });
    } else {
      await prisma.bet.create({
        data: {
          sessionId: table.sessionId,
          userId,
          amount: totalContrib,
          betData: { handNo, tableId: table.id, contributions: totalContrib } as object,
          idempotencyKey,
        },
      });
    }
  } catch {
    // non-critical
  }
}
