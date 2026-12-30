import { beforeEach, describe, expect, it, vi } from 'vitest';

import { applyJackpotPool, computeJackpotContribution } from '../src/lib/games/slots';
import { computeBlackjackPotentialPayout } from '../src/lib/games/blackjack';
import { RiskEngine } from '../src/lib/risk';

// ---------------------------------------------------------------------------
// Shared mock state (hoisted so vi.mock factories can reference it)
// ---------------------------------------------------------------------------

const mocks = vi.hoisted(() => {
  const state = {
    deductCalls: [] as Array<Record<string, unknown>>,
    adjustCalls: [] as Array<Record<string, unknown>>,
    /** When set, the stack-wager gate rejects stakes matching this predicate. */
    rejectStackWager: null as null | ((stake: number) => boolean),
    ledgerRows: [] as Array<{ userId: string; _sum: { amount: number | null } }>,
  };

  const prisma = {
    creditBalance: { findUnique: vi.fn(async () => ({ balance: 5000 })) },
    bet: {
      findMany: vi.fn(async () => [] as Array<{ amount: number; betData: unknown }>),
      findUnique: vi.fn(async () => null),
      create: vi.fn(async () => ({ id: 'bet-1' })),
      update: vi.fn(async () => ({})),
      updateMany: vi.fn(async () => ({ count: 0 })),
    },
    gameSession: {
      updateMany: vi.fn(async () => ({ count: 0 })),
      create: vi.fn(async () => ({ id: 'sess-1' })),
      update: vi.fn(async () => ({})),
    },
    creditTransaction: {
      groupBy: vi.fn(async () => state.ledgerRows),
    },
    platformSetting: { findUnique: vi.fn(async () => null) },
    gameConfig: {
      findUnique: vi.fn(async () => null),
      update: vi.fn(async () => ({})),
    },
    $transaction: vi.fn(),
  };

  return { state, prisma };
});

vi.mock('@/lib/prisma', () => ({ prisma: mocks.prisma }));

vi.mock('@/lib/credits', () => ({
  CreditService: {
    deduct: vi.fn(async (opts: Record<string, unknown>) => {
      mocks.state.deductCalls.push(opts);
      return { transactionId: 'tx-1', previousBalance: 0, newBalance: 0, duplicate: false };
    }),
    adjust: vi.fn(async (opts: Record<string, unknown>) => {
      mocks.state.adjustCalls.push(opts);
      return { transactionId: 'tx-2', previousBalance: 0, newBalance: 0 };
    }),
  },
}));

vi.mock('@/lib/games/config', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/lib/games/config')>();
  const parsed = actual.pokerConfigSchema.parse({});
  return {
    ...actual,
    getGameConfig: vi.fn(async () => ({
      id: 'cfg-1',
      gameSlug: 'poker',
      name: 'Poker',
      isEnabled: true,
      entryFee: 0,
      minBet: 1,
      maxBet: 100,
      payoutMultiplier: 1,
      customConfig: parsed,
      parsedConfig: parsed,
    })),
  };
});

vi.mock('@/lib/risk', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/lib/risk')>();
  return {
    ...actual,
    // The stack-wager gate is the seam the poker store calls directly; keep
    // the real RiskEngine so the buy-in gate still runs its real DB path.
    evaluateBetGate: vi.fn((inputs: {
      stake: number;
      maxBet: number;
      balance: number;
      potentialPayout: number;
      openExposure: number;
      maxPayoutExposure: number;
    }) => {
      if (mocks.state.rejectStackWager?.(inputs.stake)) {
        return { allowed: false, code: 'bet_too_large' as const, reason: 'rejected by test' };
      }
      return { allowed: true };
    }),
  };
});

// Imports under test (after the mocks are registered).
import {
  createTable,
  getTable,
  joinTable,
  leaveTable,
  actAndSettle,
  startHandWithSession,
  deleteTable,
  sweepOrphanedPokerLiability,
} from '../src/lib/games/poker/store';
import type { PokerTable } from '../src/lib/games/poker/engine';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

let tableCounter = 0;

function freshTable(maxSeats = 2): PokerTable {
  tableCounter += 1;
  return createTable({
    id: `seam-table-${tableCounter}`,
    name: 'Seam',
    isPrivate: false,
    maxSeats,
    smallBlind: 5,
    bigBlind: 10,
    shuffleFn: <T>(arr: T[]) => arr.slice(),
  });
}

function currentPlayerId(table: PokerTable): string {
  const seat = table.activeSeats().find((s) => s.seatIndex === table.currentPlayerIndex);
  if (!seat) throw new Error('no current player seat');
  return seat.userId;
}

beforeEach(() => {
  mocks.state.deductCalls = [];
  mocks.state.adjustCalls = [];
  mocks.state.rejectStackWager = null;
  mocks.state.ledgerRows = [];
  vi.clearAllMocks();
  mocks.prisma.creditBalance.findUnique.mockResolvedValue({ balance: 5000 });
});

// ---------------------------------------------------------------------------
// Poker join / leave / refund lifecycle
// ---------------------------------------------------------------------------

describe('poker join/leave credit lifecycle', () => {
  it('charges every join and refunds every leave, so the cycle cannot mint credits', async () => {
    const table = freshTable();

    await joinTable(table, 'alice', 'Alice', 100);
    expect(mocks.state.deductCalls).toHaveLength(1);

    await leaveTable(table, 'alice');
    expect(mocks.state.adjustCalls).toHaveLength(1);
    expect(mocks.state.adjustCalls[0]).toMatchObject({
      userId: 'alice',
      amount: 100,
      type: 'WIN',
      reason: 'poker stack refund',
    });

    await joinTable(table, 'alice', 'Alice', 100);
    expect(mocks.state.deductCalls).toHaveLength(2);
    expect(mocks.state.deductCalls[1].idempotencyKey).not.toBe(
      mocks.state.deductCalls[0].idempotencyKey,
    );

    await leaveTable(table, 'alice');
    expect(mocks.state.adjustCalls).toHaveLength(2);

    const deducted = mocks.state.deductCalls.reduce((sum, c) => sum + Number(c.amount), 0);
    const refunded = mocks.state.adjustCalls.reduce((sum, c) => sum + Number(c.amount), 0);
    expect(refunded).toBe(deducted);
    expect(table.activeSeats()).toHaveLength(0);
  });

  it('never refunds more than the buy-ins the table actually deducted', async () => {
    const table = freshTable();
    await joinTable(table, 'alice', 'Alice', 100);

    // Simulate engine stack drift: an inflated stack must not pay out.
    const seat = table.seatFor('alice');
    expect(seat).not.toBeNull();
    seat!.stack += 9900;

    await leaveTable(table, 'alice');
    expect(mocks.state.adjustCalls).toHaveLength(1);
    expect(mocks.state.adjustCalls[0]).toMatchObject({ amount: 100 });
  });

  it('seats before deducting, so a failed join burns no buy-in', async () => {
    const table = freshTable(1);
    table.join('bob', 'Bob', 100); // fill the only seat directly

    await expect(joinTable(table, 'alice', 'Alice', 100)).rejects.toThrow();
    expect(mocks.state.deductCalls).toHaveLength(0);
    expect(table.seatFor('alice')).toBeNull();
  });

  it('rejects a buy-in the balance cannot cover without deducting or seating', async () => {
    const table = freshTable();
    mocks.prisma.creditBalance.findUnique.mockResolvedValue({ balance: 40 });

    await expect(joinTable(table, 'alice', 'Alice', 100)).rejects.toThrow();
    expect(mocks.state.deductCalls).toHaveLength(0);
    expect(table.seatFor('alice')).toBeNull();
  });

  it('refunds seated stacks when a table is deleted', async () => {
    const table = freshTable();
    await joinTable(table, 'alice', 'Alice', 100);

    await deleteTable(table.id);
    expect(mocks.state.adjustCalls).toHaveLength(1);
    expect(getTable(table.id)).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// Gate placement relative to engine mutation
// ---------------------------------------------------------------------------

describe('poker wager gating runs before engine mutation', () => {
  it('rejects a blind before startHand posts it, leaving the table untouched', async () => {
    const table = freshTable();
    await joinTable(table, 'alice', 'Alice', 100);
    await joinTable(table, 'bob', 'Bob', 100);

    mocks.state.rejectStackWager = (stake) => stake === 10; // the big blind

    await expect(startHandWithSession(table)).rejects.toThrow();
    expect(table.phase).toBe('waiting');
    expect(table.potContributions).toEqual({});
    for (const seat of table.activeSeats()) {
      expect(seat.stack).toBe(100);
    }
  });

  it('records gated blinds and per-action contributions as Bet rows', async () => {
    const table = freshTable();
    await joinTable(table, 'alice', 'Alice', 100);
    await joinTable(table, 'bob', 'Bob', 100);

    await startHandWithSession(table);
    expect(table.phase).toBe('preflop');
    expect(mocks.prisma.gameSession.create).toHaveBeenCalled();

    const blindBetRows = mocks.prisma.bet.create.mock.calls.filter(
      ([arg]) =>
        (arg as { data?: { betData?: { potentialPayout?: number } } }).data?.betData
          ?.potentialPayout,
    );
    expect(blindBetRows.length).toBeGreaterThanOrEqual(2);

    const actor = currentPlayerId(table);
    await actAndSettle(table, actor, 'call');
    expect(mocks.prisma.bet.create).toHaveBeenCalled();
  });

  it('rejects a raise before act() moves the wager into the pot', async () => {
    const table = freshTable();
    await joinTable(table, 'alice', 'Alice', 100);
    await joinTable(table, 'bob', 'Bob', 100);
    await startHandWithSession(table);

    const stacksBefore = table.activeSeats().map((s) => s.stack);
    const potBefore = { ...table.potContributions };
    const createCallsBefore = mocks.prisma.bet.create.mock.calls.length;

    mocks.state.rejectStackWager = (stake) => stake >= 50; // the raise's stack wager

    const actor = currentPlayerId(table);
    await expect(actAndSettle(table, actor, 'raise', 250)).rejects.toThrow();
    expect(table.activeSeats().map((s) => s.stack)).toEqual(stacksBefore);
    expect(table.potContributions).toEqual(potBefore);
    expect(mocks.prisma.bet.create.mock.calls.length).toBe(createCallsBefore);
  });
});

// ---------------------------------------------------------------------------
// Startup liability sweep
// ---------------------------------------------------------------------------

describe('sweepOrphanedPokerLiability', () => {
  it('refunds each player their residual poker liability as a positive WIN row', async () => {
    mocks.state.ledgerRows = [
      { userId: 'alice', _sum: { amount: -100 } },
      { userId: 'bob', _sum: { amount: 0 } },
    ];

    await sweepOrphanedPokerLiability();

    expect(mocks.state.adjustCalls).toHaveLength(1);
    expect(mocks.state.adjustCalls[0]).toMatchObject({
      userId: 'alice',
      amount: 100,
      type: 'WIN',
      reason: 'poker stack refund',
    });
  });

  it('refunds nothing once buy-ins and refunds net to zero', async () => {
    mocks.state.ledgerRows = [{ userId: 'alice', _sum: { amount: 0 } }];

    await sweepOrphanedPokerLiability();
    expect(mocks.state.adjustCalls).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// Poker scoped out of the shared payout-exposure cap
// ---------------------------------------------------------------------------

describe('RiskEngine exposure scoping', () => {
  it('does not aggregate open poker exposure, but does for house-liability games', async () => {
    const pokerDecision = await RiskEngine.checkBetAllowed('alice', 'poker', 100, {
      maxBet: 10000,
      payoutMultiplier: 1,
    });
    expect(pokerDecision.allowed).toBe(true);
    expect(mocks.prisma.bet.findMany).not.toHaveBeenCalled();

    const slotsDecision = await RiskEngine.checkBetAllowed('alice', 'coinflip', 100, {
      maxBet: 10000,
      payoutMultiplier: 1.96,
    });
    expect(slotsDecision.allowed).toBe(true);
    expect(mocks.prisma.bet.findMany).toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Pure pricing seams shared with the routes
// ---------------------------------------------------------------------------

describe('applyJackpotPool', () => {
  it('accumulates contributions without paying on a non-hit spin', () => {
    const update = applyJackpotPool({ current: 1000, seed: 500, contribution: 10, hit: false });
    expect(update).toEqual({ poolPaid: 0, newCurrent: 1010 });
  });

  it('pays the funded pool and resets to the seed on a hit', () => {
    const update = applyJackpotPool({ current: 1000, seed: 500, contribution: 10, hit: true });
    expect(update).toEqual({ poolPaid: 1010, newCurrent: 500 });
  });

  it('keeps the contribution math used by the spin route consistent', () => {
    expect(computeJackpotContribution(250, 0.01)).toBe(2);
  });
});

describe('computeBlackjackPotentialPayout', () => {
  it('prices a single stake at stake × (1 + blackjack payout), rounded up', () => {
    expect(computeBlackjackPotentialPayout(100, 1.5)).toBe(250);
    expect(computeBlackjackPotentialPayout(101, 1.5)).toBe(253); // ceil(252.5)
  });

  it('reprices doubled and split total stakes with the same rule', () => {
    expect(computeBlackjackPotentialPayout(200, 1.5)).toBe(500);
    expect(computeBlackjackPotentialPayout(100, 2)).toBe(300);
  });
});
