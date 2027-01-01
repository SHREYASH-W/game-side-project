import { beforeEach, describe, expect, it, vi } from 'vitest';

// ---------------------------------------------------------------------------
// In-memory Prisma + CreditService fake
//
// The prediction store relies on transactions, row locks and idempotent credit
// adjustments. This fake serialises transactions (mirroring the event-row lock)
// and snapshots/restores state when a transaction throws, so tests can verify
// lifecycle, payouts, rollback and concurrent-bet protection without a database.
// ---------------------------------------------------------------------------

const mocks = vi.hoisted(() => {
  const makeInitialState = () => ({
    config: {
      gameSlug: 'prediction',
      isEnabled: true,
      minBet: 1,
      maxBet: 1000,
      customConfig: {
        commissionRate: 0.04,
        categories: ['POLITICS', 'MILITARY', 'ECONOMY', 'WORLD EVENTS', 'COMMUNITY'],
      },
    } as Record<string, any> | null,
    balances: {
      'player-1': 1000,
      'player-2': 1000,
      'player-3': 1000,
      'player-4': 1000,
      'admin-owner': 0,
      'admin-2': 0,
    } as Record<string, number>,
    usernames: {
      'admin-owner': 'owner',
      'admin-2': 'moderator',
      'player-1': 'alice',
      'player-2': 'bob',
      'player-3': 'carol',
      'player-4': 'dave',
    } as Record<string, string>,
    events: {} as Record<string, any>,
    pools: {} as Record<string, any>,
    bets: {} as Record<string, any>,
    settlements: {} as Record<string, any>,
    predictionActions: [] as any[],
    adminActions: [] as any[],
    transactions: {} as Record<string, any>,
    seq: { event: 0, pool: 0, bet: 0, settlement: 0, action: 0, adminAction: 0, tx: 0 },
  });

  let state = makeInitialState();
  let queue: Promise<void> = Promise.resolve();

  const clone = <T,>(value: T): T => structuredClone(value);

  const nextId = (kind: keyof typeof state.seq, prefix: string): string => {
    state.seq[kind] += 1;
    return `${prefix}-${state.seq[kind]}`;
  };

  const pick = (row: Record<string, any>, select: Record<string, any>) => {
    const out: Record<string, any> = {};
    for (const [key, enabled] of Object.entries(select)) {
      if (enabled) out[key] = row[key];
    }
    return out;
  };

  const sortRows = <T extends Record<string, any>>(rows: T[], orderBy: any): T[] => {
    if (!orderBy) return rows;
    const specs = Array.isArray(orderBy) ? orderBy : [orderBy];
    return [...rows].sort((a, b) => {
      for (const spec of specs) {
        const [key, direction] = Object.entries(spec)[0] as [string, 'asc' | 'desc'];
        const av = a[key];
        const bv = b[key];
        let cmp: number;
        if (av instanceof Date && bv instanceof Date) cmp = av.getTime() - bv.getTime();
        else if (typeof av === 'number' && typeof bv === 'number') cmp = av - bv;
        else cmp = String(av).localeCompare(String(bv));
        if (cmp !== 0) return direction === 'desc' ? -cmp : cmp;
      }
      return 0;
    });
  };

  const matchEvent = (event: Record<string, any>, where: Record<string, any> = {}) => {
    if (where.id !== undefined && event.id !== where.id) return false;
    if (where.status !== undefined) {
      if (typeof where.status === 'string' && event.status !== where.status) return false;
      if (where.status?.in && !where.status.in.includes(event.status)) return false;
    }
    if (where.closesAt?.lte && !(event.closesAt.getTime() <= where.closesAt.lte.getTime())) return false;
    return true;
  };

  const matchBet = (bet: Record<string, any>, where: Record<string, any> = {}) => {
    if (where.id !== undefined && bet.id !== where.id) return false;
    if (where.idempotencyKey !== undefined && bet.idempotencyKey !== where.idempotencyKey) return false;
    if (where.eventId !== undefined && bet.eventId !== where.eventId) return false;
    if (where.userId !== undefined && bet.userId !== where.userId) return false;
    if (where.status !== undefined && bet.status !== where.status) return false;
    return true;
  };

  const hydrateEvent = (event: Record<string, any>, include: any) => {
    const out = clone(event);
    if (!include) return out;
    if (include.pools) {
      out.pools = clone(Object.values(state.pools).filter((pool) => pool.eventId === event.id));
    }
    if (include.settlements) {
      out.settlements = clone(
        Object.values(state.settlements).filter((settlement) => settlement.eventId === event.id),
      );
    }
    if (include.bets) {
      const betSpec = typeof include.bets === 'object' ? include.bets : {};
      let rows = Object.values(state.bets).filter((bet) => bet.eventId === event.id);
      if (betSpec.orderBy) rows = sortRows(rows, betSpec.orderBy);
      out.bets = rows.map((bet) => {
        const copy = clone(bet);
        if (betSpec.include?.user) {
          copy.user = { username: state.usernames[bet.userId] ?? bet.userId };
        }
        return copy;
      });
    }
    if (include.adminActions) {
      const actionSpec = typeof include.adminActions === 'object' ? include.adminActions : {};
      let rows = state.predictionActions.filter((action) => action.eventId === event.id);
      if (actionSpec.orderBy) rows = sortRows(rows, actionSpec.orderBy);
      if (actionSpec.take) rows = rows.slice(0, actionSpec.take);
      out.adminActions = rows.map((action) => {
        const copy = clone(action);
        if (actionSpec.include?.admin) {
          copy.admin = action.adminId
            ? { username: state.usernames[action.adminId] ?? action.adminId }
            : null;
        }
        return copy;
      });
    }
    return out;
  };

  const hydrateBet = (bet: Record<string, any>, include: any) => {
    const out = clone(bet);
    if (!include) return out;
    if (include.user) {
      out.user = { username: state.usernames[bet.userId] ?? bet.userId };
    }
    if (include.event) {
      const event = state.events[bet.eventId];
      if (!event) out.event = null;
      else if (include.event.select) out.event = clone(pick(event, include.event.select));
      else out.event = clone(event);
    }
    return out;
  };

  const applyScalarData = (row: Record<string, any>, data: Record<string, any>) => {
    for (const [key, value] of Object.entries(data)) {
      if (value === undefined) continue;
      row[key] = value;
    }
  };

  const runExclusive = async <T,>(fn: () => Promise<T>): Promise<T> => {
    let release!: () => void;
    const turn = new Promise<void>((resolve) => {
      release = resolve;
    });
    const previous = queue;
    queue = previous.then(() => turn);
    await previous;
    const snapshot = structuredClone(state);
    try {
      return await fn();
    } catch (error) {
      state = snapshot;
      throw error;
    } finally {
      release();
    }
  };

  const CreditService = {
    adjustInTransaction: vi.fn(async (_tx: any, opts: Record<string, any>) => {
      const key = opts.idempotencyKey as string | undefined;
      if (key && state.transactions[key]) {
        return {
          duplicate: true,
          transactionId: state.transactions[key].id,
          previousBalance: state.balances[opts.userId] ?? 0,
          newBalance: state.balances[opts.userId] ?? 0,
        };
      }
      const previous = state.balances[opts.userId] ?? 0;
      const next = previous + opts.amount;
      if (next < 0) {
        const error: any = new Error('Insufficient balance');
        error.status = 400;
        throw error;
      }
      state.balances[opts.userId] = next;
      const id = nextId('tx', 'tx');
      const row = {
        id,
        ...opts,
        previousBalance: previous,
        newBalance: next,
        createdAt: new Date(),
      };
      if (key) state.transactions[key] = row;
      return { duplicate: false, transactionId: id, previousBalance: previous, newBalance: next };
    }),
  };

  const prisma: Record<string, any> = {
    $queryRaw: vi.fn(async () => []),
    $transaction: vi.fn((arg: any) => {
      if (typeof arg === 'function') {
        return runExclusive(() => arg(prisma));
      }
      return runExclusive(() => Promise.all(arg));
    }),
    gameConfig: {
      findUnique: vi.fn(async ({ where }: any) => {
        if (!state.config || where.gameSlug !== 'prediction') return null;
        return clone(state.config);
      }),
    },
    predictionEvent: {
      create: vi.fn(async ({ data, include }: any) => {
        const id = nextId('event', 'evt');
        const now = new Date();
        const row = {
          id,
          title: data.title,
          description: data.description,
          category: data.category,
          status: data.status ?? 'DRAFT',
          yesCriteria: data.yesCriteria,
          noCriteria: data.noCriteria,
          resolutionSource: data.resolutionSource,
          opensAt: data.opensAt,
          closesAt: data.closesAt,
          resolutionDeadline: data.resolutionDeadline,
          commissionRate: data.commissionRate,
          minBet: data.minBet ?? null,
          maxBet: data.maxBet ?? null,
          maxTotalStakePerUser: data.maxTotalStakePerUser ?? null,
          maxTotalPool: data.maxTotalPool ?? null,
          winningSide: null,
          resolutionNotes: null,
          voidReason: null,
          createdById: data.createdById,
          resolvedById: null,
          publishedAt: null,
          closedAt: null,
          resolvedAt: null,
          settledAt: null,
          firstBetAt: null,
          createdAt: now,
          updatedAt: now,
        };
        state.events[id] = row;
        for (const pool of data.pools?.create ?? []) {
          const key = `${id}:${pool.side}`;
          state.pools[key] = {
            id: nextId('pool', 'pool'),
            eventId: id,
            side: pool.side,
            totalStaked: pool.totalStaked ?? 0,
            betCount: pool.betCount ?? 0,
            updatedAt: now,
          };
        }
        return hydrateEvent(row, include);
      }),
      findUnique: vi.fn(async ({ where, include }: any) => {
        const row = state.events[where.id];
        return row ? hydrateEvent(row, include) : null;
      }),
      findMany: vi.fn(async ({ where, orderBy, include }: any = {}) => {
        let rows = Object.values(state.events).filter((event) => matchEvent(event, where));
        if (orderBy) rows = sortRows(rows, orderBy);
        return rows.map((row) => hydrateEvent(row, include));
      }),
      update: vi.fn(async ({ where, data, include }: any) => {
        const row = state.events[where.id];
        if (!row) throw new Error('Event not found');
        applyScalarData(row, data);
        row.updatedAt = new Date();
        return hydrateEvent(row, include);
      }),
      updateMany: vi.fn(async ({ where, data }: any) => {
        let count = 0;
        for (const row of Object.values(state.events)) {
          if (!matchEvent(row, where)) continue;
          applyScalarData(row, data);
          row.updatedAt = new Date();
          count += 1;
        }
        return { count };
      }),
    },
    predictionPool: {
      upsert: vi.fn(async ({ where, create }: any) => {
        const { eventId, side } = where.eventId_side;
        const key = `${eventId}:${side}`;
        if (!state.pools[key]) {
          state.pools[key] = {
            id: nextId('pool', 'pool'),
            eventId,
            side,
            totalStaked: create?.totalStaked ?? 0,
            betCount: create?.betCount ?? 0,
            updatedAt: new Date(),
          };
        }
        return clone(state.pools[key]);
      }),
      findMany: vi.fn(async ({ where }: any = {}) => {
        return clone(
          Object.values(state.pools).filter(
            (pool) => where?.eventId === undefined || pool.eventId === where.eventId,
          ),
        );
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const { eventId, side } = where.eventId_side;
        const key = `${eventId}:${side}`;
        const row = state.pools[key];
        if (!row) throw new Error('Pool not found');
        for (const [field, value] of Object.entries(data)) {
          if (value && typeof value === 'object' && 'increment' in (value as any)) {
            row[field] += (value as any).increment;
          } else if (value !== undefined) {
            row[field] = value;
          }
        }
        row.updatedAt = new Date();
        return clone(row);
      }),
    },
    predictionBet: {
      findUnique: vi.fn(async ({ where }: any) => {
        const row = Object.values(state.bets).find((bet) => matchBet(bet, where));
        return row ? clone(row) : null;
      }),
      findMany: vi.fn(async ({ where, orderBy, include, take }: any = {}) => {
        let rows = Object.values(state.bets).filter((bet) => matchBet(bet, where));
        if (orderBy) rows = sortRows(rows, orderBy);
        if (take) rows = rows.slice(0, take);
        return rows.map((row) => hydrateBet(row, include));
      }),
      aggregate: vi.fn(async ({ where, _sum }: any) => {
        const rows = Object.values(state.bets).filter((bet) => matchBet(bet, where));
        if (_sum?.amount) {
          return { _sum: { amount: rows.reduce((sum, bet) => sum + bet.amount, 0) } };
        }
        return { _sum: { amount: rows.length ? 0 : null } };
      }),
      create: vi.fn(async ({ data }: any) => {
        const id = nextId('bet', 'bet');
        const row = {
          id,
          eventId: data.eventId,
          userId: data.userId,
          side: data.side,
          amount: data.amount,
          status: data.status ?? 'ACTIVE',
          payout: data.payout ?? 0,
          idempotencyKey: data.idempotencyKey,
          settledAt: data.settledAt ?? null,
          createdAt: new Date(),
        };
        state.bets[id] = row;
        return clone(row);
      }),
      update: vi.fn(async ({ where, data }: any) => {
        const row = state.bets[where.id];
        if (!row) throw new Error('Bet not found');
        applyScalarData(row, data);
        return clone(row);
      }),
    },
    predictionSettlement: {
      findUnique: vi.fn(async ({ where }: any) => {
        const row = Object.values(state.settlements).find(
          (settlement) => settlement.eventId === where.eventId,
        );
        return row ? clone(row) : null;
      }),
      create: vi.fn(async ({ data }: any) => {
        const row = {
          id: nextId('settlement', 'settlement'),
          ...data,
          createdAt: new Date(),
        };
        state.settlements[data.eventId] = row;
        return clone(row);
      }),
    },
    predictionAdminAction: {
      create: vi.fn(async ({ data }: any) => {
        const row = {
          id: nextId('action', 'paction'),
          ...data,
          createdAt: new Date(),
        };
        state.predictionActions.push(row);
        return clone(row);
      }),
    },
    adminAction: {
      create: vi.fn(async ({ data }: any) => {
        const row = {
          id: nextId('adminAction', 'action'),
          ...data,
          createdAt: new Date(),
        };
        state.adminActions.push(row);
        return clone(row);
      }),
    },
    creditBalance: {
      findUnique: vi.fn(async ({ where }: any) => {
        if (!(where.userId in state.balances)) return null;
        return { userId: where.userId, balance: state.balances[where.userId] };
      }),
    },
  };

  const db = {
    prisma,
    CreditService,
    reset() {
      state = makeInitialState();
    },
    setConfig(patch: Record<string, any> | null) {
      if (patch === null) {
        state.config = null;
        return;
      }
      if (!state.config) {
        state.config = {
          gameSlug: 'prediction',
          isEnabled: true,
          minBet: 1,
          maxBet: 1000,
          customConfig: {},
        };
      }
      state.config = { ...state.config, ...patch };
    },
    setBalance(userId: string, balance: number) {
      state.balances[userId] = balance;
    },
    getBalance(userId: string) {
      return state.balances[userId] ?? 0;
    },
    patchEvent(id: string, patch: Record<string, any>) {
      Object.assign(state.events[id], patch);
    },
    getEvent(id: string) {
      return state.events[id] ? clone(state.events[id]) : undefined;
    },
    getPoolsForEvent(eventId: string) {
      return clone(Object.values(state.pools).filter((pool) => pool.eventId === eventId));
    },
    getBets() {
      return clone(Object.values(state.bets));
    },
    getBetsForEvent(eventId: string) {
      return clone(Object.values(state.bets).filter((bet) => bet.eventId === eventId));
    },
    getSettlement(eventId: string) {
      return state.settlements[eventId] ? clone(state.settlements[eventId]) : null;
    },
    getTransactions() {
      return clone(state.transactions);
    },
    getPredictionActions() {
      return clone(state.predictionActions);
    },
    getAdminActions() {
      return clone(state.adminActions);
    },
    seedProcessedCreditKey(key: string) {
      state.transactions[key] = {
        id: `seeded-${key}`,
        idempotencyKey: key,
        userId: 'seeded',
        amount: 0,
        type: 'WIN',
        reason: 'seeded',
        createdAt: new Date(),
      };
    },
    deleteCreditKey(key: string) {
      delete state.transactions[key];
    },
  };

  return { db };
});

vi.mock('@/lib/prisma', () => ({ prisma: mocks.db.prisma }));
vi.mock('@/lib/credits', () => ({ CreditService: mocks.db.CreditService }));

import { PREDICTION_CATEGORIES } from '../src/lib/games/config';
import {
  closeEvent,
  closeExpiredEvents,
  createEvent,
  editEvent,
  getAdminEvent,
  getEffectivePredictionConfig,
  getPlayerBetHistory,
  getPublicEvent,
  listAdminEvents,
  listPublicEvents,
  pauseEvent,
  placeBet,
  PredictionError,
  publishEvent,
  resolveEvent,
  resumeEvent,
  settleEvent,
  voidEvent,
} from '../src/lib/games/prediction/store';

// ---------------------------------------------------------------------------
// Test helpers
// ---------------------------------------------------------------------------

const OWNER = 'admin-owner';
const future = (minutes: number) => new Date(Date.now() + minutes * 60_000);

function eventInput(overrides: Record<string, any> = {}) {
  return {
    adminId: OWNER,
    title: 'Will the council pass the annual budget?',
    description: 'Resolves YES if the council passes the budget before the deadline.',
    category: 'POLITICS',
    yesCriteria: 'The council passes the budget before the resolution deadline.',
    noCriteria: 'The budget is rejected, withdrawn or not passed by the deadline.',
    resolutionSource: 'Official council gazette',
    opensAt: future(-10),
    closesAt: future(60),
    resolutionDeadline: future(120),
    ...overrides,
  };
}

async function createOpenEvent(overrides: Record<string, any> = {}) {
  const created = await createEvent(eventInput(overrides));
  await publishEvent(created.id, OWNER);
  return created.id as string;
}

async function rejectsWith(promise: Promise<unknown>, status: number, code?: string) {
  let caught: any;
  try {
    await promise;
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(PredictionError);
  expect(caught.status).toBe(status);
  if (code) expect(caught.code).toBe(code);
  return caught;
}

async function place(
  eventId: string,
  userId: string,
  side: 'YES' | 'NO',
  amount: number,
  idempotencyKey: string,
) {
  return placeBet({ eventId, userId, side, amount, idempotencyKey });
}

beforeEach(() => {
  mocks.db.reset();
  vi.clearAllMocks();
});

// ---------------------------------------------------------------------------
// Full lifecycle
// ---------------------------------------------------------------------------

describe('prediction event lifecycle', () => {
  it('runs DRAFT → OPEN → CLOSED → RESOLVING → SETTLED with pari-mutuel payouts and audits', async () => {
    const created = await createEvent(eventInput());
    expect(created.status).toBe('DRAFT');
    expect(created.commissionRate).toBe(0.04);
    expect(created.category).toBe('POLITICS');

    const edited = await editEvent({
      eventId: created.id,
      adminId: OWNER,
      title: 'Will the council pass the annual budget by June 30?',
    });
    expect(edited.title).toBe('Will the council pass the annual budget by June 30?');

    await publishEvent(created.id, OWNER);
    expect(mocks.db.getEvent(created.id).status).toBe('OPEN');
    expect(mocks.db.getEvent(created.id).publishedAt).toBeInstanceOf(Date);

    const bet1 = await place(created.id, 'player-1', 'YES', 100, 'bet-key-1');
    expect(bet1.duplicate).toBe(false);
    expect(bet1.balance).toBe(900);
    expect(bet1.pools).toEqual({ yes: 100, no: 0, total: 100 });
    expect(bet1.estimate).toMatchObject({
      stake: 100,
      totalPool: 100,
      houseFee: 4,
      distributablePool: 96,
      sidePoolAfter: 100,
      estimatedPayout: 96,
    });
    expect(mocks.db.getEvent(created.id).firstBetAt).toBeInstanceOf(Date);

    // Replaying the same idempotency key returns the original bet without
    // charging the player or increasing the pool again.
    const duplicate = await place(created.id, 'player-1', 'YES', 100, 'bet-key-1');
    expect(duplicate.duplicate).toBe(true);
    expect(duplicate.bet.id).toBe(bet1.bet.id);
    expect(duplicate.balance).toBe(900);
    expect(duplicate.pools).toEqual({ yes: 100, no: 0, total: 100 });
    expect(duplicate.estimate).toBeNull();
    expect(mocks.db.getBetsForEvent(created.id)).toHaveLength(1);

    await rejectsWith(place(created.id, 'player-1', 'NO', 100, 'bet-key-1'), 409, 'idempotency_conflict');
    await rejectsWith(place(created.id, 'player-2', 'YES', 100, 'bet-key-1'), 409, 'idempotency_conflict');

    const bet2 = await place(created.id, 'player-2', 'NO', 100, 'bet-key-2');
    expect(bet2.balance).toBe(900);
    const bet3 = await place(created.id, 'player-1', 'YES', 50, 'bet-key-3');
    expect(bet3.balance).toBe(850);

    expect(mocks.db.getBetsForEvent(created.id)).toHaveLength(3);
    expect(mocks.db.getBalance('player-1')).toBe(850);
    expect(mocks.db.getBalance('player-2')).toBe(900);

    // One aggregated active position per player and side.
    const playerView = await getPublicEvent(created.id, 'player-1');
    expect(playerView.event.pools).toEqual({ yes: 150, no: 100, total: 250, betCount: 3 });
    expect(playerView.event.breakdown).toMatchObject({
      totalPool: 250,
      houseFee: 10,
      distributablePool: 240,
      commissionRate: 0.04,
    });
    expect(playerView.event.multipliers.yes).toBeCloseTo(240 / 150, 10);
    expect(playerView.event.multipliers.no).toBeCloseTo(240 / 100, 10);
    expect(playerView.positions).toEqual([
      { side: 'YES', totalStaked: 150, betCount: 2, potentialPayout: 240 },
    ]);
    expect(playerView.bets).toHaveLength(2);
    expect(playerView.bets.reduce((sum, item) => sum + item.amount, 0)).toBe(150);
    expect(playerView.balance).toBe(850);
    expect(playerView.limits.userActiveStake).toBe(150);
    expect(playerView.limits.remainingPerUser).toBeNull();
    expect(playerView.limits.remainingPool).toBeNull();

    // Event details are locked once the first bet is accepted.
    await rejectsWith(
      editEvent({ eventId: created.id, adminId: OWNER, title: 'Changed after betting' }),
      409,
      'event_locked',
    );

    await pauseEvent(created.id, OWNER);
    await rejectsWith(place(created.id, 'player-3', 'YES', 10, 'bet-key-4'), 409, 'event_paused');
    await resumeEvent(created.id, OWNER);
    await closeEvent(created.id, OWNER);
    await rejectsWith(place(created.id, 'player-3', 'YES', 10, 'bet-key-5'), 409, 'event_closed');

    const resolved = await resolveEvent({
      eventId: created.id,
      adminId: OWNER,
      winningSide: 'YES',
      notes: 'The official gazette confirms the budget passed on June 20.',
    });
    expect(resolved.status).toBe('RESOLVING');
    expect(resolved.winningSide).toBe('YES');

    const settled = await settleEvent({ eventId: created.id, adminId: OWNER });
    expect(settled.event.status).toBe('SETTLED');
    expect(settled.paidUsers).toBe(1);
    expect(settled.settlement).toMatchObject({
      eventId: created.id,
      outcome: 'YES',
      refunded: false,
      totalPool: 250,
      houseFee: 10,
      distributablePool: 240,
      totalWinningStake: 150,
      paidOutTotal: 240,
      refundedTotal: 0,
      commissionRate: 0.04,
      settledById: OWNER,
    });

    // Player 1's two winning bets (100 + 50) share the 240 pool proportionally:
    // 160 + 80. Player 2 loses the 100 NO stake.
    const finalBets = mocks.db.getBetsForEvent(created.id);
    const p1Bets = finalBets.filter((bet) => bet.userId === 'player-1');
    const p2Bets = finalBets.filter((bet) => bet.userId === 'player-2');
    expect(p1Bets.every((bet) => bet.status === 'WON' && bet.settledAt instanceof Date)).toBe(true);
    expect(p1Bets.reduce((sum, bet) => sum + bet.payout, 0)).toBe(240);
    expect(p1Bets.find((bet) => bet.id === bet1.bet.id)?.payout).toBe(160);
    expect(p1Bets.find((bet) => bet.id === bet3.bet.id)?.payout).toBe(80);
    expect(p2Bets).toHaveLength(1);
    expect(p2Bets[0]).toMatchObject({ status: 'LOST', payout: 0 });
    expect(p2Bets[0].settledAt).toBeInstanceOf(Date);

    expect(mocks.db.getBalance('player-1')).toBe(1090);
    expect(mocks.db.getBalance('player-2')).toBe(900);

    const transactions = mocks.db.getTransactions();
    expect(transactions['prediction:bet:bet-key-1']).toMatchObject({
      userId: 'player-1',
      amount: -100,
      type: 'BET',
    });
    expect(transactions[`prediction:settlement:${created.id}:${bet1.bet.id}`]).toMatchObject({
      userId: 'player-1',
      amount: 160,
      type: 'WIN',
      bypassMaximum: true,
      reason: `prediction:${created.id}:settlement`,
    });
    expect(transactions[`prediction:settlement:${created.id}:${bet3.bet.id}`]).toMatchObject({
      amount: 80,
    });
    expect(transactions[`prediction:settlement:${created.id}:${bet2.bet.id}`]).toBeUndefined();

    // Settling twice is rejected and never pays a second time.
    await rejectsWith(settleEvent({ eventId: created.id, adminId: OWNER }), 409, 'invalid_status');
    expect(mocks.db.getBalance('player-1')).toBe(1090);
    expect(
      Object.keys(mocks.db.getTransactions()).filter((key) =>
        key.startsWith(`prediction:settlement:${created.id}:`),
      ),
    ).toHaveLength(2);

    // Player history reflects settled/lost/active views.
    const p1History = await getPlayerBetHistory('player-1');
    expect(p1History.summary).toEqual({
      activeStake: 0,
      totalStaked: 150,
      totalPayout: 240,
      totalRefunded: 0,
      settledCount: 2,
      lostCount: 0,
      activeCount: 0,
    });
    expect(p1History.bets.every((bet) => bet.eventTitle === edited.title)).toBe(true);
    expect(p1History.bets.every((bet) => bet.eventStatus === 'SETTLED')).toBe(true);
    expect(p1History.bets.every((bet) => bet.winningSide === 'YES')).toBe(true);
    const p2History = await getPlayerBetHistory('player-2');
    expect(p2History.summary).toEqual({
      activeStake: 0,
      totalStaked: 100,
      totalPayout: 0,
      totalRefunded: 0,
      settledCount: 0,
      lostCount: 1,
      activeCount: 0,
    });

    // Admin listing/detail surfaces pools, participation and audit metadata.
    const adminList = await listAdminEvents();
    const listed = adminList.find((event) => event.id === created.id);
    expect(listed).toMatchObject({ betCount: 3, participantCount: 2, status: 'SETTLED' });
    expect(listed?.settlement?.paidOutTotal).toBe(240);

    const adminDetail = await getAdminEvent(created.id);
    expect(adminDetail.betCount).toBe(3);
    expect(adminDetail.participantCount).toBe(2);
    expect(adminDetail.betTotals).toEqual({ yes: 150, no: 100, activeCount: 0 });
    expect(adminDetail.bets).toHaveLength(3);
    expect(adminDetail.bets.find((bet) => bet.userId === 'player-1')?.username).toBe('alice');

    const auditActions = mocks.db.getPredictionActions();
    expect(auditActions.map((action) => action.action)).toEqual([
      'CREATE',
      'EDIT',
      'PUBLISH',
      'PAUSE',
      'RESUME',
      'CLOSE',
      'RESOLVE',
      'SETTLE',
    ]);
    expect(auditActions.every((action) => action.adminId === OWNER)).toBe(true);
    expect(auditActions.find((action) => action.action === 'EDIT')?.details.changedFields).toEqual([
      'title',
    ]);
    expect(auditActions.find((action) => action.action === 'SETTLE')?.details).toMatchObject({
      outcome: 'YES',
      totalPool: 250,
      houseFee: 10,
      distributablePool: 240,
      paidOutTotal: 240,
      refundedTotal: 0,
    });

    const globalActions = mocks.db.getAdminActions();
    expect(globalActions.map((action) => action.action)).toEqual([
      'PREDICTION_EVENT_CREATE',
      'PREDICTION_EVENT_EDIT',
      'PREDICTION_EVENT_PUBLISH',
      'PREDICTION_EVENT_PAUSE',
      'PREDICTION_EVENT_RESUME',
      'PREDICTION_EVENT_CLOSE',
      'PREDICTION_EVENT_RESOLVE',
      'PREDICTION_EVENT_SETTLE',
    ]);
    expect(globalActions.every((action) => action.adminId === OWNER)).toBe(true);

    const adminActionTypes = adminDetail.adminActions.map((action) => action.action);
    expect(adminActionTypes).toEqual(
      expect.arrayContaining(['CREATE', 'EDIT', 'PUBLISH', 'PAUSE', 'RESUME', 'CLOSE', 'RESOLVE', 'SETTLE']),
    );
    expect(adminDetail.adminActions.every((action) => action.adminUsername === 'owner')).toBe(true);
  });

  it('pays the NO side and retains commission from the total pool', async () => {
    const id = await createOpenEvent({ commissionRate: 0.05 });
    await place(id, 'player-1', 'YES', 100, 'no-win-1');
    await place(id, 'player-2', 'NO', 300, 'no-win-2');
    await closeEvent(id, OWNER);
    await resolveEvent({
      eventId: id,
      adminId: OWNER,
      winningSide: 'NO',
      notes: 'The council rejected the budget unanimously.',
    });
    const settled = await settleEvent({ eventId: id, adminId: OWNER });
    // Total 400, fee floor(20) = 20, distributable 380 to the sole NO bettor.
    expect(settled.settlement).toMatchObject({
      outcome: 'NO',
      refunded: false,
      totalPool: 400,
      houseFee: 20,
      distributablePool: 380,
      totalWinningStake: 300,
      paidOutTotal: 380,
      refundedTotal: 0,
      commissionRate: 0.05,
    });
    expect(mocks.db.getBalance('player-2')).toBe(1080);
    expect(mocks.db.getBalance('player-1')).toBe(900);
    const bets = mocks.db.getBetsForEvent(id);
    expect(bets.find((bet) => bet.userId === 'player-1')).toMatchObject({ status: 'LOST', payout: 0 });
    expect(bets.find((bet) => bet.userId === 'player-2')).toMatchObject({
      status: 'WON',
      payout: 380,
    });
  });

  it('allocates integer rounding leftovers deterministically in settlement', async () => {
    const id = await createOpenEvent();
    await place(id, 'player-1', 'YES', 1, 'round-1');
    await place(id, 'player-2', 'YES', 1, 'round-2');
    await place(id, 'player-3', 'NO', 1, 'round-3');
    await closeEvent(id, OWNER);
    await resolveEvent({
      eventId: id,
      adminId: OWNER,
      winningSide: 'YES',
      notes: 'Resolved YES by official source.',
    });
    await settleEvent({ eventId: id, adminId: OWNER });
    const yesBets = mocks.db
      .getBetsForEvent(id)
      .filter((bet) => bet.side === 'YES')
      .sort((a, b) => a.id.localeCompare(b.id) || Number(a.id.split('-')[1]) - Number(b.id.split('-')[1]));
    // Total 3, fee floor(0.12) = 0, distributable 3 split across two equal
    // winners: first bet gets the largest-remainder gold (2 + 1 = 3).
    expect(yesBets.reduce((sum, bet) => sum + bet.payout, 0)).toBe(3);
    expect(yesBets.map((bet) => bet.payout).sort()).toEqual([1, 2]);
    expect(mocks.db.getBalance('player-3')).toBe(999);
  });

  it('refunds every stake with zero commission when the winning side has no bets', async () => {
    const id = await createOpenEvent({ commissionRate: 0.08 });
    await place(id, 'player-1', 'NO', 100, 'refund-1');
    await place(id, 'player-2', 'NO', 50, 'refund-2');
    await closeEvent(id, OWNER);
    await resolveEvent({
      eventId: id,
      adminId: OWNER,
      winningSide: 'YES',
      notes: 'Resolution source confirms YES but nobody backed it.',
    });
    const settled = await settleEvent({ eventId: id, adminId: OWNER });
    expect(settled.settlement).toMatchObject({
      outcome: 'YES',
      refunded: true,
      totalPool: 150,
      houseFee: 0,
      distributablePool: 150,
      totalWinningStake: 0,
      paidOutTotal: 0,
      refundedTotal: 150,
      commissionRate: 0.08,
    });
    expect(settled.event.status).toBe('SETTLED');
    const bets = mocks.db.getBetsForEvent(id);
    expect(bets.every((bet) => bet.status === 'VOID')).toBe(true);
    expect(bets.find((bet) => bet.userId === 'player-1')?.payout).toBe(100);
    expect(bets.find((bet) => bet.userId === 'player-2')?.payout).toBe(50);
    expect(mocks.db.getBalance('player-1')).toBe(1000);
    expect(mocks.db.getBalance('player-2')).toBe(1000);
  });

  it('settles an event with no bets as a zero-value refund', async () => {
    const id = await createOpenEvent();
    await closeEvent(id, OWNER);
    await resolveEvent({
      eventId: id,
      adminId: OWNER,
      winningSide: 'NO',
      notes: 'Resolved NO with no stakes placed.',
    });
    const settled = await settleEvent({ eventId: id, adminId: OWNER });
    expect(settled.paidUsers).toBe(0);
    expect(settled.settlement).toMatchObject({
      outcome: 'NO',
      refunded: true,
      totalPool: 0,
      houseFee: 0,
      paidOutTotal: 0,
      refundedTotal: 0,
    });
  });
});

// ---------------------------------------------------------------------------
// Voiding
// ---------------------------------------------------------------------------

describe('prediction event voiding', () => {
  it('voids an event, refunds all stakes with zero fee and blocks repeat voids', async () => {
    const id = await createOpenEvent({ commissionRate: 0.06 });
    const b1 = await place(id, 'player-1', 'YES', 120, 'void-1');
    const b2 = await place(id, 'player-2', 'NO', 80, 'void-2');
    expect(mocks.db.getBalance('player-1')).toBe(880);
    expect(mocks.db.getBalance('player-2')).toBe(920);

    const voided = await voidEvent({
      eventId: id,
      adminId: OWNER,
      reason: 'The official source cancelled the vote.',
    });
    expect(voided.refundedBets).toBe(2);
    expect(voided.event.status).toBe('VOID');
    expect(voided.event.voidReason).toBe('The official source cancelled the vote.');
    expect(voided.event.settledAt).toBeInstanceOf(Date);
    expect(voided.settlement).toMatchObject({
      outcome: 'VOID',
      refunded: true,
      totalPool: 200,
      houseFee: 0,
      distributablePool: 200,
      totalWinningStake: 0,
      paidOutTotal: 0,
      refundedTotal: 200,
      commissionRate: 0.06,
    });

    expect(mocks.db.getBalance('player-1')).toBe(1000);
    expect(mocks.db.getBalance('player-2')).toBe(1000);
    const bets = mocks.db.getBetsForEvent(id);
    expect(bets.every((bet) => bet.status === 'VOID' && bet.settledAt instanceof Date)).toBe(true);
    expect(bets.find((bet) => bet.id === b1.bet.id)?.payout).toBe(120);
    expect(bets.find((bet) => bet.id === b2.bet.id)?.payout).toBe(80);

    const transactions = mocks.db.getTransactions();
    expect(transactions[`prediction:void:${id}:${b1.bet.id}`]).toMatchObject({
      userId: 'player-1',
      amount: 120,
      type: 'WIN',
      bypassMaximum: true,
      reason: `prediction:${id}:void-refund`,
    });
    expect(transactions[`prediction:void:${id}:${b2.bet.id}`]).toMatchObject({ amount: 80 });

    await rejectsWith(
      voidEvent({ eventId: id, adminId: OWNER, reason: 'Trying to void a second time.' }),
      409,
      'invalid_status',
    );
    expect(mocks.db.getBalance('player-1')).toBe(1000);

    // Void refunds are reported separately from winnings in player history.
    const voidHistory = await getPlayerBetHistory('player-1');
    expect(voidHistory.summary).toEqual({
      activeStake: 0,
      totalStaked: 120,
      totalPayout: 0,
      totalRefunded: 120,
      settledCount: 1,
      lostCount: 0,
      activeCount: 0,
    });
    expect(voidHistory.bets[0]).toMatchObject({
      status: 'VOID',
      payout: 120,
      eventStatus: 'VOID',
    });

    const voidAudit = mocks.db.getPredictionActions().find((action) => action.action === 'VOID');
    expect(voidAudit?.details).toMatchObject({
      reason: 'The official source cancelled the vote.',
      totalPool: 200,
      refundedTotal: 200,
      refundedBets: 2,
    });
  });

  it('can void an event that is already resolving', async () => {
    const id = await createOpenEvent();
    await place(id, 'player-1', 'YES', 100, 'void-resolving-1');
    await closeEvent(id, OWNER);
    await resolveEvent({
      eventId: id,
      adminId: OWNER,
      winningSide: 'YES',
      notes: 'Initial resolution before evidence was challenged.',
    });
    const voided = await voidEvent({
      eventId: id,
      adminId: OWNER,
      reason: 'Resolution evidence was invalidated on appeal.',
    });
    expect(voided.event.status).toBe('VOID');
    expect(voided.settlement.refunded).toBe(true);
    expect(voided.settlement.refundedTotal).toBe(100);
    expect(mocks.db.getBalance('player-1')).toBe(1000);
  });

  it('rejects voiding a settled event and rejects short reasons', async () => {
    const id = await createOpenEvent();
    await place(id, 'player-1', 'YES', 100, 'void-settled-1');
    await rejectsWith(voidEvent({ eventId: id, adminId: OWNER, reason: 'x' }), 400);
    await closeEvent(id, OWNER);
    await resolveEvent({
      eventId: id,
      adminId: OWNER,
      winningSide: 'YES',
      notes: 'Confirmed YES by official source.',
    });
    await settleEvent({ eventId: id, adminId: OWNER });
    await rejectsWith(
      voidEvent({ eventId: id, adminId: OWNER, reason: 'Too late to void this event.' }),
      409,
      'invalid_status',
    );
    expect(mocks.db.getSettlement(id)?.outcome).toBe('YES');
    // Total pool 100, 4% fee = 4, sole YES winner receives 96.
    expect(mocks.db.getBalance('player-1')).toBe(996);
  });
});

// ---------------------------------------------------------------------------
// Concurrency, idempotency and atomicity
// ---------------------------------------------------------------------------

describe('prediction concurrency and idempotency protection', () => {
  it('accepts simultaneous bets from several players and aggregates both pools', async () => {
    const id = await createOpenEvent();
    const results = await Promise.all([
      place(id, 'player-1', 'YES', 100, 'conc-1'),
      place(id, 'player-2', 'NO', 100, 'conc-2'),
      place(id, 'player-3', 'YES', 50, 'conc-3'),
    ]);
    expect(results.every((result) => !result.duplicate)).toBe(true);
    const pools = mocks.db.getPoolsForEvent(id);
    expect(pools.find((pool) => pool.side === 'YES')).toMatchObject({
      totalStaked: 150,
      betCount: 2,
    });
    expect(pools.find((pool) => pool.side === 'NO')).toMatchObject({
      totalStaked: 100,
      betCount: 1,
    });
    expect(mocks.db.getBetsForEvent(id)).toHaveLength(3);
    expect(mocks.db.getBalance('player-1')).toBe(900);
    expect(mocks.db.getBalance('player-2')).toBe(900);
    expect(mocks.db.getBalance('player-3')).toBe(950);
  });

  it('processes a simultaneous duplicate request key exactly once', async () => {
    const id = await createOpenEvent();
    const [first, second] = await Promise.all([
      place(id, 'player-1', 'YES', 100, 'same-key'),
      place(id, 'player-1', 'YES', 100, 'same-key'),
    ]);
    expect([first.duplicate, second.duplicate].sort()).toEqual([false, true]);
    expect(first.bet.id).toBe(second.bet.id);
    expect(mocks.db.getBetsForEvent(id)).toHaveLength(1);
    expect(mocks.db.getBalance('player-1')).toBe(900);
    const pools = mocks.db.getPoolsForEvent(id);
    expect(pools.find((pool) => pool.side === 'YES')?.totalStaked).toBe(100);
  });

  it('prevents two simultaneous bets from breaching the maximum total pool', async () => {
    const id = await createOpenEvent({ maxTotalPool: 100 });
    const results = await Promise.allSettled([
      place(id, 'player-1', 'YES', 60, 'pool-race-1'),
      place(id, 'player-2', 'NO', 60, 'pool-race-2'),
    ]);
    const fulfilled = results.filter((result) => result.status === 'fulfilled');
    const rejected = results.filter((result) => result.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    const reason = (rejected[0] as PromiseRejectedResult).reason;
    expect(reason).toBeInstanceOf(PredictionError);
    expect(reason.status).toBe(400);
    expect(reason.code).toBe('event_pool_full');
    expect(mocks.db.getBetsForEvent(id)).toHaveLength(1);
    const pools = mocks.db.getPoolsForEvent(id);
    expect(pools.reduce((sum, pool) => sum + pool.totalStaked, 0)).toBe(60);
  });

  it('prevents two simultaneous bets from breaching the per-player stake limit', async () => {
    const id = await createOpenEvent({ maxTotalStakePerUser: 100 });
    const results = await Promise.allSettled([
      place(id, 'player-1', 'YES', 60, 'user-race-1'),
      place(id, 'player-1', 'NO', 60, 'user-race-2'),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.filter((result) => result.status === 'rejected') as PromiseRejectedResult[];
    expect(rejected).toHaveLength(1);
    expect(rejected[0].reason).toMatchObject({ status: 400, code: 'per_user_limit' });
    expect(mocks.db.getBetsForEvent(id)).toHaveLength(1);
    expect(mocks.db.getBalance('player-1')).toBe(940);
  });

  it('protects against duplicate settlement payouts during simultaneous settle calls', async () => {
    const id = await createOpenEvent();
    await place(id, 'player-1', 'YES', 100, 'settle-race-1');
    await place(id, 'player-2', 'NO', 100, 'settle-race-2');
    await closeEvent(id, OWNER);
    await resolveEvent({
      eventId: id,
      adminId: OWNER,
      winningSide: 'YES',
      notes: 'Confirmed YES by the official source.',
    });
    const results = await Promise.allSettled([
      settleEvent({ eventId: id, adminId: OWNER }),
      settleEvent({ eventId: id, adminId: OWNER }),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.filter((result) => result.status === 'rejected') as PromiseRejectedResult[];
    expect(rejected).toHaveLength(1);
    expect(rejected[0].reason).toMatchObject({ status: 409, code: 'invalid_status' });
    // Total 200, fee 8, distributable 192 -> paid exactly once.
    expect(mocks.db.getBalance('player-1')).toBe(1092);
    expect(mocks.db.getSettlement(id)).toMatchObject({ paidOutTotal: 192, houseFee: 8 });
    const settlementCredits = Object.keys(mocks.db.getTransactions()).filter((key) =>
      key.startsWith(`prediction:settlement:${id}:`),
    );
    expect(settlementCredits).toHaveLength(1);
  });

  it('rolls the whole settlement back if a payout idempotency key was already used', async () => {
    const id = await createOpenEvent();
    const bet1 = await place(id, 'player-1', 'YES', 100, 'dup-payout-1');
    await place(id, 'player-2', 'NO', 100, 'dup-payout-2');
    await closeEvent(id, OWNER);
    await resolveEvent({
      eventId: id,
      adminId: OWNER,
      winningSide: 'YES',
      notes: 'Confirmed YES by the official source.',
    });
    mocks.db.seedProcessedCreditKey(`prediction:settlement:${id}:${bet1.bet.id}`);

    await rejectsWith(settleEvent({ eventId: id, adminId: OWNER }), 409, 'duplicate_settlement');

    // Nothing partially committed: event stays RESOLVING, bets stay ACTIVE,
    // no settlement row and no balance change.
    expect(mocks.db.getEvent(id).status).toBe('RESOLVING');
    expect(mocks.db.getBetsForEvent(id).every((bet) => bet.status === 'ACTIVE')).toBe(true);
    expect(mocks.db.getSettlement(id)).toBeNull();
    expect(mocks.db.getBalance('player-1')).toBe(900);
    expect(mocks.db.getBalance('player-2')).toBe(900);

    // Once the stale key is removed the event can settle normally.
    mocks.db.deleteCreditKey(`prediction:settlement:${id}:${bet1.bet.id}`);
    const settled = await settleEvent({ eventId: id, adminId: OWNER });
    expect(settled.settlement.paidOutTotal).toBe(192);
    expect(mocks.db.getBalance('player-1')).toBe(1092);
  });

  it('rolls back pool creation and first-bet timestamp if the debit fails', async () => {
    const id = await createOpenEvent();
    mocks.db.setBalance('player-1', 10);
    await expect(place(id, 'player-1', 'YES', 50, 'poor-player')).rejects.toThrow(
      'Insufficient balance',
    );
    expect(mocks.db.getBetsForEvent(id)).toHaveLength(0);
    expect(mocks.db.getEvent(id).firstBetAt).toBeNull();
    expect(mocks.db.getPoolsForEvent(id).reduce((sum, pool) => sum + pool.totalStaked, 0)).toBe(0);
    expect(mocks.db.getBalance('player-1')).toBe(10);
  });
});

// ---------------------------------------------------------------------------
// Validation, limits and lifecycle guards
// ---------------------------------------------------------------------------

describe('prediction validation and lifecycle guards', () => {
  it('validates create inputs, commission range, dates and limits', async () => {
    await rejectsWith(createEvent(eventInput({ opensAt: future(120), closesAt: future(60) })), 400);
    await rejectsWith(createEvent(eventInput({ closesAt: future(-1) })), 400);
    await rejectsWith(createEvent(eventInput({ resolutionDeadline: future(30) })), 400);
    await rejectsWith(createEvent(eventInput({ commissionRate: 0.01 })), 400);
    await rejectsWith(createEvent(eventInput({ commissionRate: 0.09 })), 400);
    await rejectsWith(createEvent(eventInput({ minBet: 0 })), 400);
    await rejectsWith(createEvent(eventInput({ maxBet: 1.5 })), 400);
    await rejectsWith(createEvent(eventInput({ minBet: 100, maxBet: 50 })), 400);
    await rejectsWith(
      createEvent(eventInput({ maxTotalStakePerUser: 500, maxTotalPool: 100 })),
      400,
    );

    const accepted = await createEvent(
      eventInput({ commissionRate: 0.08, minBet: 10, maxBet: 500, category: '  custom category  ' }),
    );
    expect(accepted.commissionRate).toBe(0.08);
    expect(accepted.category).toBe('CUSTOM CATEGORY');
    expect(accepted.minBet).toBe(10);
    expect(accepted.maxBet).toBe(500);
  });

  it('validates edit inputs and rejects no-op edits', async () => {
    const event = await createEvent(eventInput());
    await rejectsWith(editEvent({ eventId: event.id, adminId: OWNER }), 400, 'no_changes');
    await rejectsWith(
      editEvent({ eventId: event.id, adminId: OWNER, commissionRate: 0.09 }),
      400,
    );
    await rejectsWith(
      editEvent({ eventId: event.id, adminId: OWNER, commissionRate: 0.01 }),
      400,
    );
    await rejectsWith(
      editEvent({ eventId: event.id, adminId: OWNER, opensAt: future(90) }),
      400,
    );
    await rejectsWith(
      editEvent({
        eventId: event.id,
        adminId: OWNER,
        minBet: 100,
        maxBet: 50,
      }),
      400,
    );
    const updated = await editEvent({
      eventId: event.id,
      adminId: OWNER,
      category: 'ECONOMY',
      commissionRate: 0.03,
      minBet: 5,
    });
    expect(updated.category).toBe('ECONOMY');
    expect(updated.commissionRate).toBe(0.03);
    expect(updated.minBet).toBe(5);
  });

  it('rejects invalid bet inputs and enforces event betting limits', async () => {
    const id = await createOpenEvent({ minBet: 10, maxBet: 50, maxTotalStakePerUser: 80 });
    await rejectsWith(place(id, 'player-1', 'MAYBE' as any, 10, 'v-side'), 400, 'invalid_side');
    await rejectsWith(place(id, 'player-1', 'YES', 0, 'v-zero'), 400, 'invalid_amount');
    await rejectsWith(place(id, 'player-1', 'YES', -5, 'v-neg'), 400, 'invalid_amount');
    await rejectsWith(place(id, 'player-1', 'YES', 10.5, 'v-frac'), 400, 'invalid_amount');
    await rejectsWith(place(id, 'player-1', 'YES', 10, '   '), 400, 'invalid_idempotency_key');
    await rejectsWith(place(id, 'player-1', 'YES', 10, 'k'.repeat(101)), 400, 'invalid_idempotency_key');
    await rejectsWith(place(id, 'player-1', 'YES', 5, 'v-small'), 400, 'bet_too_small');
    await rejectsWith(place(id, 'player-1', 'YES', 51, 'v-large'), 400, 'bet_too_large');

    const first = await place(id, 'player-1', 'YES', 50, 'v-ok-1');
    expect(first.estimate).toMatchObject({
      stake: 50,
      totalPool: 50,
      houseFee: 2,
      distributablePool: 48,
      estimatedPayout: 48,
    });
    await place(id, 'player-1', 'NO', 30, 'v-ok-2');
    await rejectsWith(place(id, 'player-1', 'YES', 10, 'v-user-limit'), 400, 'per_user_limit');

    // Maximum total pool applies across all players.
    const cappedId = await createOpenEvent({ maxTotalPool: 100 });
    await place(cappedId, 'player-1', 'YES', 100, 'cap-1');
    await rejectsWith(place(cappedId, 'player-2', 'NO', 1, 'cap-2'), 400, 'event_pool_full');
    await rejectsWith(place(cappedId, 'player-3', 'YES', 1, 'cap-3'), 400, 'event_pool_full');
  });

  it('blocks bets when disabled, before opening, after closing or in non-open statuses', async () => {
    // Disabled game configuration.
    const openId = await createOpenEvent();
    mocks.db.setConfig({ isEnabled: false });
    await rejectsWith(place(openId, 'player-1', 'YES', 10, 'g-off'), 403, 'game_disabled');
    mocks.db.setConfig({ isEnabled: true });

    // Draft is hidden.
    const draft = await createEvent(eventInput());
    await rejectsWith(place(draft.id, 'player-1', 'YES', 10, 'g-draft'), 404, 'event_not_found');

    // Published before opening time.
    const notYetOpen = await createEvent(
      eventInput({ opensAt: future(30), closesAt: future(60), resolutionDeadline: future(120) }),
    );
    await publishEvent(notYetOpen.id, OWNER);
    await rejectsWith(place(notYetOpen.id, 'player-1', 'YES', 10, 'g-early'), 409, 'event_not_open');

    // Clock passed closing time while still OPEN.
    const expired = await createOpenEvent();
    mocks.db.patchEvent(expired, { closesAt: new Date(Date.now() - 1000) });
    await rejectsWith(place(expired, 'player-1', 'YES', 10, 'g-late'), 409, 'event_closed');

    // Paused and closed.
    const paused = await createOpenEvent();
    await pauseEvent(paused, OWNER);
    await rejectsWith(place(paused, 'player-1', 'YES', 10, 'g-paused'), 409, 'event_paused');
    await resumeEvent(paused, OWNER);
    await closeEvent(paused, OWNER);
    await rejectsWith(place(paused, 'player-1', 'YES', 10, 'g-closed'), 409, 'event_closed');

    // Corrupted commission configuration on an event.
    const badCommission = await createOpenEvent();
    mocks.db.patchEvent(badCommission, { commissionRate: 0.5 });
    await rejectsWith(place(badCommission, 'player-1', 'YES', 10, 'g-bad-rate'), 500, 'invalid_commission');

    // Idempotency keys cannot be reused across events or players.
    const firstEvent = await createOpenEvent();
    await place(firstEvent, 'player-1', 'YES', 10, 'shared-key');
    const secondEvent = await createOpenEvent();
    await rejectsWith(place(secondEvent, 'player-1', 'YES', 10, 'shared-key'), 409, 'idempotency_conflict');
    await rejectsWith(place(secondEvent, 'player-2', 'YES', 10, 'shared-key'), 409, 'idempotency_conflict');
  });

  it('enforces lifecycle transitions, closing deadlines and resolution deadlines', async () => {
    const draft = await createEvent(eventInput());
    await rejectsWith(closeEvent(draft.id, OWNER), 409, 'invalid_status');
    await rejectsWith(pauseEvent(draft.id, OWNER), 409, 'invalid_status');
    await rejectsWith(resumeEvent(draft.id, OWNER), 409, 'invalid_status');
    await rejectsWith(
      resolveEvent({ eventId: draft.id, adminId: OWNER, winningSide: 'YES', notes: 'Notes here' }),
      409,
      'invalid_status',
    );
    await rejectsWith(settleEvent({ eventId: draft.id, adminId: OWNER }), 409, 'invalid_status');

    await publishEvent(draft.id, OWNER);
    await rejectsWith(publishEvent(draft.id, OWNER), 409, 'invalid_status');
    await rejectsWith(resumeEvent(draft.id, OWNER), 409, 'invalid_status');
    await rejectsWith(
      resolveEvent({ eventId: draft.id, adminId: OWNER, winningSide: 'YES', notes: 'Notes here' }),
      409,
      'invalid_status',
    );
    await pauseEvent(draft.id, OWNER);
    await rejectsWith(pauseEvent(draft.id, OWNER), 409, 'invalid_status');
    await resumeEvent(draft.id, OWNER);
    await closeEvent(draft.id, OWNER);
    await rejectsWith(closeEvent(draft.id, OWNER), 409, 'invalid_status');
    await rejectsWith(
      editEvent({ eventId: draft.id, adminId: OWNER, title: 'Edit after close' }),
      409,
      'invalid_status',
    );
    await rejectsWith(settleEvent({ eventId: draft.id, adminId: OWNER }), 409, 'invalid_status');

    // Publishing requires a future closing deadline.
    const closingPassed = await createEvent(eventInput());
    mocks.db.patchEvent(closingPassed.id, { closesAt: new Date(Date.now() - 1000) });
    await rejectsWith(publishEvent(closingPassed.id, OWNER), 409, 'closing_passed');

    // Resuming requires the closing deadline to still be in the future.
    const pausedExpired = await createOpenEvent();
    await pauseEvent(pausedExpired, OWNER);
    mocks.db.patchEvent(pausedExpired, { closesAt: new Date(Date.now() - 1000) });
    await rejectsWith(resumeEvent(pausedExpired, OWNER), 409, 'closing_passed');

    // Resolution is blocked after the resolution deadline; voiding still works.
    const overdue = await createOpenEvent();
    await place(overdue, 'player-1', 'YES', 25, 'overdue-1');
    await closeEvent(overdue, OWNER);
    mocks.db.patchEvent(overdue, { resolutionDeadline: new Date(Date.now() - 1000) });
    await rejectsWith(
      resolveEvent({
        eventId: overdue,
        adminId: OWNER,
        winningSide: 'YES',
        notes: 'Attempting a late resolution.',
      }),
      409,
      'resolution_overdue',
    );
    const voided = await voidEvent({
      eventId: overdue,
      adminId: OWNER,
      reason: 'Resolution deadline passed without evidence.',
    });
    expect(voided.event.status).toBe('VOID');
    expect(mocks.db.getBalance('player-1')).toBe(1000);
  });
});

// ---------------------------------------------------------------------------
// Config resolution, auto-close and public/player views
// ---------------------------------------------------------------------------

describe('prediction configuration and public views', () => {
  it('resolves configuration defaults, custom categories and invalid config fallbacks', async () => {
    let config = await getEffectivePredictionConfig();
    expect(config).toEqual({
      isEnabled: true,
      commissionRate: 0.04,
      categories: [...PREDICTION_CATEGORIES],
      defaultMinBet: 1,
      defaultMaxBet: 1000,
    });

    mocks.db.setConfig({
      customConfig: { commissionRate: 0.065, categories: ['POLITICS', 'CUSTOM'] },
      minBet: 5,
      maxBet: 500,
    });
    config = await getEffectivePredictionConfig();
    expect(config).toEqual({
      isEnabled: true,
      commissionRate: 0.065,
      categories: ['POLITICS', 'CUSTOM'],
      defaultMinBet: 5,
      defaultMaxBet: 500,
    });

    const inherited = await createEvent(eventInput());
    expect(inherited.commissionRate).toBe(0.065);
    const overridden = await createEvent(
      eventInput({ commissionRate: 0.02, category: 'CUSTOM' }),
    );
    expect(overridden.commissionRate).toBe(0.02);
    expect(overridden.category).toBe('CUSTOM');

    // Invalid custom config and non-positive bet bounds fall back safely.
    mocks.db.setConfig({
      customConfig: { commissionRate: 0.5, categories: [] },
      minBet: 0,
      maxBet: 0,
    });
    config = await getEffectivePredictionConfig();
    expect(config).toEqual({
      isEnabled: true,
      commissionRate: 0.04,
      categories: [...PREDICTION_CATEGORIES],
      defaultMinBet: 1,
      defaultMaxBet: 10_000,
    });

    mocks.db.setConfig(null);
    config = await getEffectivePredictionConfig();
    expect(config.isEnabled).toBe(false);
    expect(config.commissionRate).toBe(0.04);
  });

  it('auto-closes expired OPEN events with an un-attributed audit entry', async () => {
    const id = await createOpenEvent();
    await place(id, 'player-1', 'YES', 10, 'auto-close-1');
    mocks.db.patchEvent(id, { closesAt: new Date(Date.now() - 5000) });
    const draft = await createEvent(eventInput());
    const globalActionsBefore = mocks.db.getAdminActions().length;

    expect(await closeExpiredEvents()).toBe(1);
    const closed = mocks.db.getEvent(id);
    expect(closed.status).toBe('CLOSED');
    expect(closed.closedAt).toBeInstanceOf(Date);
    expect(mocks.db.getEvent(draft.id).status).toBe('DRAFT');

    const autoClose = mocks.db
      .getPredictionActions()
      .filter((action) => action.action === 'AUTO_CLOSE');
    expect(autoClose).toHaveLength(1);
    expect(autoClose[0]).toMatchObject({ eventId: id, adminId: null });
    // Auto-close is not attributed to an administrator in the global audit log.
    expect(mocks.db.getAdminActions()).toHaveLength(globalActionsBefore);
    expect(await closeExpiredEvents()).toBe(0);

    // Player-facing listing also triggers auto-close.
    const second = await createOpenEvent();
    mocks.db.patchEvent(second, { closesAt: new Date(Date.now() - 1000) });
    await listPublicEvents();
    expect(mocks.db.getEvent(second).status).toBe('CLOSED');
  });

  it('lists public events, hides drafts, and exposes player positions and limits', async () => {
    const draft = await createEvent(eventInput({ title: 'Hidden draft event' }));
    const id = await createOpenEvent({
      minBet: 10,
      maxBet: 100,
      maxTotalStakePerUser: 200,
      maxTotalPool: 1000,
    });
    await place(id, 'player-1', 'YES', 50, 'view-1');
    await place(id, 'player-1', 'NO', 25, 'view-2');
    await place(id, 'player-2', 'YES', 75, 'view-3');

    const publicList = await listPublicEvents();
    expect(publicList.config).toEqual({
      isEnabled: true,
      commissionRate: 0.04,
      categories: [...PREDICTION_CATEGORIES],
      minBet: 1,
      maxBet: 1000,
    });
    expect(publicList.events.some((event) => event.id === draft.id)).toBe(false);
    const listed = publicList.events.find((event) => event.id === id);
    expect(listed).toMatchObject({ status: 'OPEN', pools: { yes: 125, no: 25, total: 150, betCount: 3 } });
    expect(listed?.breakdown).toMatchObject({ totalPool: 150, houseFee: 6, distributablePool: 144 });

    const view = await getPublicEvent(id, 'player-1');
    expect(view.limits).toEqual({
      minBet: 10,
      maxBet: 100,
      maxTotalStakePerUser: 200,
      maxTotalPool: 1000,
      remainingPerUser: 125,
      remainingPool: 850,
      userActiveStake: 75,
    });
    const yesPosition = view.positions.find((position) => position.side === 'YES');
    const noPosition = view.positions.find((position) => position.side === 'NO');
    expect(yesPosition).toEqual({ side: 'YES', totalStaked: 50, betCount: 1, potentialPayout: 57 });
    expect(noPosition).toEqual({ side: 'NO', totalStaked: 25, betCount: 1, potentialPayout: 144 });
    expect(view.settledPositions).toEqual([]);

    const activeHistory = await getPlayerBetHistory('player-1');
    expect(activeHistory.summary).toEqual({
      activeStake: 75,
      totalStaked: 75,
      totalPayout: 0,
      totalRefunded: 0,
      settledCount: 0,
      lostCount: 0,
      activeCount: 2,
    });
    expect(activeHistory.bets.every((bet) => bet.eventTitle && bet.eventCategory === 'POLITICS')).toBe(
      true,
    );

    await rejectsWith(getPublicEvent(draft.id, 'player-1'), 404, 'event_not_found');
    await rejectsWith(getPublicEvent('missing-event', 'player-1'), 404, 'event_not_found');

    // Settle YES: player 1's 50 YES stake receives the 58-gold rounded share,
    // while the 25 NO stake is lost. Aggregated settled positions summarise it.
    await closeEvent(id, OWNER);
    await resolveEvent({
      eventId: id,
      adminId: OWNER,
      winningSide: 'YES',
      notes: 'Official gazette confirms YES.',
    });
    await settleEvent({ eventId: id, adminId: OWNER });
    const settledView = await getPublicEvent(id, 'player-1');
    expect(settledView.positions).toEqual([]);
    expect(settledView.event.status).toBe('SETTLED');
    expect(settledView.settledPositions).toEqual(
      expect.arrayContaining([
        { side: 'YES', totalStaked: 50, totalPayout: 58, betCount: 1, status: 'WON' },
        { side: 'NO', totalStaked: 25, totalPayout: 0, betCount: 1, status: 'LOST' },
      ]),
    );
    expect(settledView.settledPositions).toHaveLength(2);
    expect(settledView.limits.remainingPerUser).toBe(200);
    expect(settledView.balance).toBe(1000 - 75 + 58);
  });
});
