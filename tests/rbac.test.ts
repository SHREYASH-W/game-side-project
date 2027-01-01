import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

// ---------------------------------------------------------------------------
// Shared hoisted test state: in-memory users, admin actions, notifications and
// mocked prediction store + auth. Separate OWNER, ADMIN and PLAYER accounts are
// used throughout to exercise role permissions and direct API bypass attempts.
// ---------------------------------------------------------------------------

const mocks = vi.hoisted(() => {
  class MockPredictionError extends Error {
    constructor(
      message: string,
      public readonly status = 400,
      public readonly code = 'prediction_error',
    ) {
      super(message);
      this.name = 'PredictionError';
    }
  }

  const clone = <T,>(value: T): T => structuredClone(value);

  const makeUsers = () => ({
    'user-owner': {
      id: 'user-owner',
      username: 'owner',
      email: 'owner@parlamentum.test',
      role: 'OWNER',
      status: 'APPROVED',
      passwordHash: 'hash-owner',
      createdAt: new Date('2026-01-01T00:00:00.000Z'),
      promotedAt: null as Date | null,
      promotedById: null as string | null,
      lastLoginAt: new Date('2026-01-10T10:00:00.000Z'),
    },
    'user-admin': {
      id: 'user-admin',
      username: 'admin',
      email: 'admin@parlamentum.test',
      role: 'ADMIN',
      status: 'APPROVED',
      passwordHash: 'hash-admin',
      createdAt: new Date('2026-01-02T00:00:00.000Z'),
      promotedAt: new Date('2026-01-02T12:00:00.000Z') as Date | null,
      promotedById: 'user-owner' as string | null,
      lastLoginAt: new Date('2026-01-11T10:00:00.000Z'),
    },
    'user-admin2': {
      id: 'user-admin2',
      username: 'admin2',
      email: 'admin2@parlamentum.test',
      role: 'ADMIN',
      status: 'APPROVED',
      passwordHash: 'hash-admin2',
      createdAt: new Date('2026-01-02T01:00:00.000Z'),
      promotedAt: new Date('2026-01-02T13:00:00.000Z') as Date | null,
      promotedById: 'user-owner' as string | null,
      lastLoginAt: null as Date | null,
    },
    'user-player': {
      id: 'user-player',
      username: 'player',
      email: 'player@parlamentum.test',
      role: 'PLAYER',
      status: 'APPROVED',
      passwordHash: 'hash-player',
      createdAt: new Date('2026-01-03T00:00:00.000Z'),
      promotedAt: null as Date | null,
      promotedById: null as string | null,
      lastLoginAt: null as Date | null,
    },
    'user-player2': {
      id: 'user-player2',
      username: 'player2',
      email: 'player2@parlamentum.test',
      role: 'PLAYER',
      status: 'APPROVED',
      passwordHash: 'hash-player2',
      createdAt: new Date('2026-01-03T01:00:00.000Z'),
      promotedAt: null as Date | null,
      promotedById: null as string | null,
      lastLoginAt: null as Date | null,
    },
    'user-pending': {
      id: 'user-pending',
      username: 'pending',
      email: 'pending@parlamentum.test',
      role: 'PLAYER',
      status: 'PENDING',
      passwordHash: 'hash-pending',
      createdAt: new Date('2026-01-04T00:00:00.000Z'),
      promotedAt: null as Date | null,
      promotedById: null as string | null,
      lastLoginAt: null as Date | null,
    },
    'user-suspended': {
      id: 'user-suspended',
      username: 'suspended',
      email: 'suspended@parlamentum.test',
      role: 'PLAYER',
      status: 'SUSPENDED',
      passwordHash: 'hash-suspended',
      createdAt: new Date('2026-01-05T00:00:00.000Z'),
      promotedAt: null as Date | null,
      promotedById: null as string | null,
      lastLoginAt: null as Date | null,
    },
    'user-banned': {
      id: 'user-banned',
      username: 'banned',
      email: 'banned@parlamentum.test',
      role: 'PLAYER',
      status: 'BANNED',
      passwordHash: 'hash-banned',
      createdAt: new Date('2026-01-06T00:00:00.000Z'),
      promotedAt: null as Date | null,
      promotedById: null as string | null,
      lastLoginAt: null as Date | null,
    },
  });

  const makeInitialState = () => ({
    users: makeUsers() as Record<string, any>,
    balances: {
      'user-owner': 0,
      'user-admin': 0,
      'user-admin2': 0,
      'user-player': 250,
      'user-player2': 500,
    } as Record<string, number>,
    adminActions: [] as any[],
    notifications: [] as any[],
    platformSettings: {} as Record<string, any>,
    seq: { action: 0, notification: 0 },
  });

  let state = makeInitialState();
  let queue: Promise<void> = Promise.resolve();
  let failure: { model: string; method: string } | null = null;

  const maybeFail = (model: string, method: string) => {
    if (failure && failure.model === model && failure.method === method) {
      failure = null;
      throw new Error(`injected ${model}.${method} failure`);
    }
  };

  const pickUser = (user: Record<string, any>, select: Record<string, any>) => {
    const out: Record<string, any> = {};
    for (const [key, include] of Object.entries(select)) {
      if (!include) continue;
      if (key === 'balance') {
        out.balance = { balance: state.balances[user.id] ?? 0 };
      } else {
        out[key] = clone(user[key]);
      }
    }
    return out;
  };

  const projectUser = (user: Record<string, any>, select?: Record<string, any> | null) => {
    if (select) return pickUser(user, select);
    return { ...clone(user), balance: { balance: state.balances[user.id] ?? 0 } };
  };

  const matchUser = (user: Record<string, any>, where: Record<string, any> = {}) => {
    if (where.id !== undefined) {
      if (typeof where.id === 'string' && user.id !== where.id) return false;
      if (typeof where.id === 'object' && where.id.in && !where.id.in.includes(user.id)) return false;
    }
    if (where.role !== undefined) {
      if (typeof where.role === 'string' && user.role !== where.role) return false;
      if (typeof where.role === 'object' && where.role.in && !where.role.in.includes(user.role)) {
        return false;
      }
    }
    if (where.username?.contains !== undefined) {
      const needle = String(where.username.contains).toLowerCase();
      if (!String(user.username).toLowerCase().includes(needle)) return false;
    }
    if (where.status !== undefined && user.status !== where.status) return false;
    return true;
  };

  const sortUsers = (rows: Record<string, any>[], orderBy: any) => {
    if (!orderBy) return rows;
    const specs = Array.isArray(orderBy) ? orderBy : [orderBy];
    return [...rows].sort((a, b) => {
      for (const spec of specs) {
        const [key, direction] = Object.entries(spec)[0] as [string, 'asc' | 'desc'];
        const av = a[key];
        const bv = b[key];
        let cmp = 0;
        if (av == null && bv == null) cmp = 0;
        else if (av == null) cmp = -1;
        else if (bv == null) cmp = 1;
        else if (av instanceof Date && bv instanceof Date) cmp = av.getTime() - bv.getTime();
        else cmp = String(av).localeCompare(String(bv));
        if (cmp !== 0) return direction === 'desc' ? -cmp : cmp;
      }
      return 0;
    });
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

  const prisma: Record<string, any> = {
    $queryRaw: vi.fn(async () => []),
    $transaction: vi.fn((arg: any) => {
      if (typeof arg === 'function') return runExclusive(() => arg(prisma));
      return runExclusive(() => Promise.all(arg));
    }),
    user: {
      findUnique: vi.fn(async ({ where, select }: any) => {
        const user = state.users[where.id];
        return user ? projectUser(user, select) : null;
      }),
      findMany: vi.fn(async ({ where = {}, orderBy, take, select }: any = {}) => {
        let rows = Object.values(state.users).filter((user) => matchUser(user, where));
        if (orderBy) rows = sortUsers(rows, orderBy);
        if (take) rows = rows.slice(0, take);
        return rows.map((user) => projectUser(user, select));
      }),
      update: vi.fn(async ({ where, data, select }: any) => {
        maybeFail('user', 'update');
        const user = state.users[where.id];
        if (!user) throw new Error('User not found');
        for (const [key, value] of Object.entries(data)) {
          if (value !== undefined) user[key] = value;
        }
        return projectUser(user, select);
      }),
    },
    adminAction: {
      create: vi.fn(async ({ data }: any) => {
        maybeFail('adminAction', 'create');
        const row = {
          id: `action-${++state.seq.action}`,
          ...data,
          createdAt: data.createdAt ?? new Date(),
        };
        state.adminActions.push(row);
        return clone(row);
      }),
      findMany: vi.fn(async ({ where = {} }: any = {}) =>
        clone(
          state.adminActions.filter(
            (action) => where.adminId === undefined || action.adminId === where.adminId,
          ),
        ),
      ),
      groupBy: vi.fn(async ({ by, where = {}, _count, _max }: any) => {
        const groups = new Map<string, any[]>();
        for (const row of state.adminActions) {
          if (where?.createdAt?.gte && row.createdAt.getTime() < where.createdAt.gte.getTime()) {
            continue;
          }
          const key = row[by[0]];
          if (!groups.has(key)) groups.set(key, []);
          groups.get(key)!.push(row);
        }
        return [...groups.entries()].map(([adminId, rows]) => {
          const result: Record<string, any> = { adminId };
          if (_count?._all) result._count = { _all: rows.length };
          if (_max?.createdAt) {
            result._max = {
              createdAt: new Date(Math.max(...rows.map((row) => row.createdAt.getTime()))),
            };
          }
          return result;
        });
      }),
    },
    notification: {
      create: vi.fn(async ({ data }: any) => {
        maybeFail('notification', 'create');
        const row = {
          id: `notification-${++state.seq.notification}`,
          ...data,
          read: false,
          createdAt: new Date(),
        };
        state.notifications.push(row);
        return clone(row);
      }),
    },
    platformSetting: {
      findUnique: vi.fn(async ({ where }: any) => {
        if (!(where.key in state.platformSettings)) return null;
        return { key: where.key, value: clone(state.platformSettings[where.key]) };
      }),
    },
  };

  const db = {
    prisma,
    reset() {
      state = makeInitialState();
      failure = null;
    },
    failOnce(model: string, method: string) {
      failure = { model, method };
    },
    getUser(id: string) {
      return state.users[id] ? projectUser(state.users[id]) : null;
    },
    patchUser(id: string, patch: Record<string, any>) {
      Object.assign(state.users[id], patch);
    },
    getAdminActions() {
      return clone(state.adminActions);
    },
    getNotifications() {
      return clone(state.notifications);
    },
    seedAdminAction(input: Record<string, any>) {
      const row = {
        id: `action-${++state.seq.action}`,
        adminId: input.adminId,
        targetUserId: input.targetUserId ?? null,
        action: input.action ?? 'test.action',
        details: input.details ?? {},
        createdAt: input.createdAt ?? new Date(),
      };
      state.adminActions.push(row);
      return clone(row);
    },
    setPlatformSetting(key: string, value: any) {
      state.platformSettings[key] = value;
    },
  };

  const session = {
    value: null as null | { user?: { id?: string; role?: string; status?: string } },
  };

  const store = {
    PredictionError: MockPredictionError,
    listAdminEvents: vi.fn(),
    getEffectivePredictionConfig: vi.fn(),
    createEvent: vi.fn(),
    getAdminEvent: vi.fn(),
    editEvent: vi.fn(),
    publishEvent: vi.fn(),
    pauseEvent: vi.fn(),
    resumeEvent: vi.fn(),
    closeEvent: vi.fn(),
    resolveEvent: vi.fn(),
    settleEvent: vi.fn(),
    voidEvent: vi.fn(),
    listPublicEvents: vi.fn(),
    getPublicEvent: vi.fn(),
    placeBet: vi.fn(),
    getPlayerBetHistory: vi.fn(),
  };

  return {
    db,
    prisma,
    session,
    store,
    MockPredictionError,
  };
});

vi.mock('@/lib/prisma', () => ({ prisma: mocks.prisma }));
vi.mock('@/lib/auth', () => ({ auth: vi.fn(async () => mocks.session.value) }));
vi.mock('@/lib/credits', () => ({
  CreditService: {
    adjust: vi.fn(async () => ({ transactionId: 'tx-bonus' })),
    adjustInTransaction: vi.fn(async () => ({ duplicate: false })),
  },
}));
vi.mock('bcryptjs', () => ({
  default: {
    hash: vi.fn(async (password: string) => `hashed:${password}`),
    compare: vi.fn(async () => true),
  },
  hash: vi.fn(async (password: string) => `hashed:${password}`),
  compare: vi.fn(async () => true),
}));
vi.mock('@/lib/games/prediction/store', () => mocks.store);

import {
  AdministratorError,
  listAdministrators,
  promotePlayer,
  revokeAdministrator,
  searchPromotablePlayers,
} from '../src/lib/administrators';
import {
  isAdminRole,
  isOwnerRole,
  isPrimaryOwner,
  requireAdmin,
  requireOwner,
  requirePlayer,
} from '../src/lib/session-guards';
import { GET as adminAdministratorsGET } from '../src/app/api/admin/administrators/route';
import { GET as adminCandidatesGET } from '../src/app/api/admin/administrators/candidates/route';
import { POST as adminPromotePOST } from '../src/app/api/admin/administrators/promote/route';
import { POST as adminRevokePOST } from '../src/app/api/admin/administrators/revoke/route';
import { POST as adminUserStatusPOST } from '../src/app/api/admin/users/[id]/status/route';
import { POST as adminUserBulkPOST } from '../src/app/api/admin/users/bulk/route';
import { POST as adminUserPasswordPOST } from '../src/app/api/admin/users/[id]/password/route';
import { GET as adminPredictionEventsGET, POST as adminPredictionEventsPOST } from '../src/app/api/admin/prediction/events/route';
import { GET as adminPredictionEventGET, PATCH as adminPredictionEventPATCH } from '../src/app/api/admin/prediction/events/[eventId]/route';
import { POST as adminPredictionActionPOST } from '../src/app/api/admin/prediction/events/[eventId]/actions/route';
import { GET as publicPredictionEventsGET } from '../src/app/api/games/prediction/events/route';
import { GET as publicPredictionEventGET } from '../src/app/api/games/prediction/events/[eventId]/route';
import { POST as publicPredictionBetPOST } from '../src/app/api/games/prediction/events/[eventId]/bets/route';
import { GET as publicPredictionBetsGET } from '../src/app/api/games/prediction/bets/route';

// ---------------------------------------------------------------------------
// Test helpers
// ---------------------------------------------------------------------------

function actAs(userId: string | null, overrides?: { role?: string; status?: string }) {
  if (!userId) {
    mocks.session.value = null;
    return;
  }
  const user = mocks.db.getUser(userId);
  if (!user) {
    mocks.session.value = { user: { id: userId } };
    return;
  }
  mocks.session.value = {
    user: {
      id: user.id,
      role: overrides?.role ?? user.role,
      status: overrides?.status ?? user.status,
    },
  };
}

function jsonRequest(
  method: string,
  url: string,
  body?: unknown,
  headers?: Record<string, string>,
) {
  const finalHeaders: Record<string, string> = { ...(headers ?? {}) };
  if (body !== undefined) finalHeaders['content-type'] = 'application/json';
  return new NextRequest(url, {
    method,
    headers: finalHeaders,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

function params<T extends Record<string, string>>(value: T) {
  return { params: Promise.resolve(value) };
}

async function expectGuardFailure(
  promise: Promise<{ response?: Response; user?: unknown }>,
  status: number,
  error: string,
) {
  const result = await promise;
  expect(result.user).toBeUndefined();
  expect(result.response).toBeDefined();
  expect(result.response!.status).toBe(status);
  await expect(result.response!.json()).resolves.toEqual({ error });
}

async function expectAdministratorError(
  promise: Promise<unknown>,
  code: string,
  status: number,
) {
  let caught: unknown;
  try {
    await promise;
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(AdministratorError);
  expect(caught).toMatchObject({ code, status });
}

function setDefaultStoreMocks() {
  for (const [name, fn] of Object.entries(mocks.store)) {
    if (name === 'PredictionError') continue;
    (fn as ReturnType<typeof vi.fn>).mockReset();
  }
  const config = {
    isEnabled: true,
    commissionRate: 0.04,
    categories: ['POLITICS', 'MILITARY', 'ECONOMY', 'WORLD EVENTS', 'COMMUNITY'],
    defaultMinBet: 1,
    defaultMaxBet: 1000,
  };
  mocks.store.listAdminEvents.mockResolvedValue([]);
  mocks.store.getEffectivePredictionConfig.mockResolvedValue(config);
  mocks.store.createEvent.mockResolvedValue({ id: 'evt-created' });
  mocks.store.getAdminEvent.mockImplementation(async (eventId: string) => ({
    id: eventId,
    title: 'Mock event',
    status: 'DRAFT',
  }));
  mocks.store.editEvent.mockResolvedValue({ id: 'evt-1' });
  mocks.store.publishEvent.mockResolvedValue({ id: 'evt-1', status: 'OPEN' });
  mocks.store.pauseEvent.mockResolvedValue({ id: 'evt-1', status: 'PAUSED' });
  mocks.store.resumeEvent.mockResolvedValue({ id: 'evt-1', status: 'OPEN' });
  mocks.store.closeEvent.mockResolvedValue({ id: 'evt-1', status: 'CLOSED' });
  mocks.store.resolveEvent.mockResolvedValue({ id: 'evt-1', status: 'RESOLVING' });
  mocks.store.settleEvent.mockResolvedValue({
    event: { id: 'evt-1', status: 'SETTLED' },
    settlement: { refunded: false, paidOutTotal: 192, houseFee: 8, refundedTotal: 0 },
  });
  mocks.store.voidEvent.mockResolvedValue({
    event: { id: 'evt-1', status: 'VOID' },
    settlement: { refundedTotal: 200 },
  });
  mocks.store.listPublicEvents.mockResolvedValue({
    config: {
      isEnabled: true,
      commissionRate: 0.04,
      categories: config.categories,
      minBet: 1,
      maxBet: 1000,
    },
    events: [],
  });
  mocks.store.getPublicEvent.mockImplementation(async (eventId: string) => ({
    event: { id: eventId, status: 'OPEN' },
    balance: 250,
    positions: [],
    settledPositions: [],
    bets: [],
    limits: {},
    config: { commissionRate: 0.04 },
  }));
  mocks.store.placeBet.mockImplementation(async (input: Record<string, any>) => ({
    duplicate: false,
    bet: {
      id: 'bet-1',
      eventId: input.eventId,
      userId: input.userId,
      side: input.side,
      amount: input.amount,
      status: 'ACTIVE',
      payout: 0,
      createdAt: new Date('2026-01-12T00:00:00.000Z'),
    },
    balance: 900,
    pools: { yes: input.amount, no: 0, total: input.amount },
    estimate: null,
  }));
  mocks.store.getPlayerBetHistory.mockImplementation(async () => ({
    balance: 250,
    bets: [],
    summary: {
      activeStake: 0,
      totalStaked: 0,
      totalPayout: 0,
      totalRefunded: 0,
      settledCount: 0,
      lostCount: 0,
      activeCount: 0,
    },
  }));
}

beforeEach(() => {
  mocks.db.reset();
  mocks.session.value = null;
  vi.clearAllMocks();
  setDefaultStoreMocks();
});

// ---------------------------------------------------------------------------
// Session guards (live DB role re-check)
// ---------------------------------------------------------------------------

describe('session guards with separate OWNER, ADMIN and PLAYER accounts', () => {
  it('rejects unauthenticated and deleted sessions with 401', async () => {
    actAs(null);
    await expectGuardFailure(requireAdmin(), 401, 'unauthenticated');
    await expectGuardFailure(requireOwner(), 401, 'unauthenticated');
    await expectGuardFailure(requirePlayer(), 401, 'unauthenticated');

    actAs('user-ghost');
    await expectGuardFailure(requireAdmin(), 401, 'unauthenticated');
    await expectGuardFailure(requireOwner(), 401, 'unauthenticated');
    await expectGuardFailure(requirePlayer(), 401, 'unauthenticated');
  });

  it('gives OWNER all powers, ADMIN admin powers but not owner powers, and PLAYER only player access', async () => {
    actAs('user-owner');
    expect((await requireAdmin()).user).toMatchObject({ id: 'user-owner', role: 'OWNER' });
    expect((await requireOwner()).user).toMatchObject({ id: 'user-owner', role: 'OWNER' });
    expect((await requirePlayer()).user).toMatchObject({ id: 'user-owner', role: 'OWNER' });

    actAs('user-admin');
    expect((await requireAdmin()).user).toMatchObject({ id: 'user-admin', role: 'ADMIN' });
    await expectGuardFailure(requireOwner(), 403, 'owner_role_required');
    expect((await requirePlayer()).user).toMatchObject({ id: 'user-admin', role: 'ADMIN' });

    actAs('user-player');
    await expectGuardFailure(requireAdmin(), 403, 'admin_role_required');
    await expectGuardFailure(requireOwner(), 403, 'owner_role_required');
    expect((await requirePlayer()).user).toMatchObject({ id: 'user-player', role: 'PLAYER' });
  });

  it('blocks non-approved players from player endpoints but keeps role checks distinct', async () => {
    for (const userId of ['user-pending', 'user-suspended', 'user-banned']) {
      actAs(userId);
      await expectGuardFailure(requirePlayer(), 403, 'account_not_approved');
      await expectGuardFailure(requireAdmin(), 403, 'admin_role_required');
      await expectGuardFailure(requireOwner(), 403, 'owner_role_required');
    }
  });

  it('re-checks the live database role so stale or forged session roles are ignored', async () => {
    // A revoked admin still carrying ADMIN in their JWT is rejected.
    mocks.session.value = { user: { id: 'user-player', role: 'ADMIN', status: 'APPROVED' } };
    await expectGuardFailure(requireAdmin(), 403, 'admin_role_required');

    // A player with a forged OWNER token cannot pass owner-only checks.
    mocks.session.value = { user: { id: 'user-player', role: 'OWNER', status: 'APPROVED' } };
    await expectGuardFailure(requireOwner(), 403, 'owner_role_required');
    await expectGuardFailure(requireAdmin(), 403, 'admin_role_required');

    // A newly promoted admin with a stale PLAYER token gets access immediately.
    mocks.session.value = { user: { id: 'user-admin', role: 'PLAYER', status: 'APPROVED' } };
    expect((await requireAdmin()).user).toMatchObject({ id: 'user-admin', role: 'ADMIN' });
  });

  it('exposes consistent role helpers and protects the primary owner account', () => {
    expect(isAdminRole('OWNER')).toBe(true);
    expect(isAdminRole('ADMIN')).toBe(true);
    expect(isAdminRole('PLAYER')).toBe(false);
    expect(isAdminRole(null)).toBe(false);
    expect(isAdminRole(undefined)).toBe(false);

    expect(isOwnerRole('OWNER')).toBe(true);
    expect(isOwnerRole('ADMIN')).toBe(false);
    expect(isOwnerRole('PLAYER')).toBe(false);

    expect(isPrimaryOwner({ role: 'OWNER', username: 'anyone' } as any)).toBe(true);
    expect(isPrimaryOwner({ role: 'ADMIN', username: 'other' } as any)).toBe(false);
    vi.stubEnv('ADMIN_USERNAME', 'legacyadmin');
    try {
      expect(isPrimaryOwner({ role: 'ADMIN', username: 'legacyadmin' } as any)).toBe(true);
      expect(isPrimaryOwner({ role: 'PLAYER', username: 'legacyadmin' } as any)).toBe(false);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

// ---------------------------------------------------------------------------
// Administrator management library
// ---------------------------------------------------------------------------

describe('administrator management library', () => {
  it('lists OWNER and ADMIN accounts with activity metadata', async () => {
    const now = Date.now();
    mocks.db.seedAdminAction({ adminId: 'user-admin', action: 'user.approve', createdAt: new Date(now - 2 * 86_400_000) });
    mocks.db.seedAdminAction({ adminId: 'user-admin', action: 'user.suspend', createdAt: new Date(now - 60_000) });
    mocks.db.seedAdminAction({ adminId: 'user-admin2', action: 'game.edit', createdAt: new Date(now - 45 * 86_400_000) });

    const admins = await listAdministrators();
    // OWNER is listed first, then administrators ordered by promotion date
    // (most recently appointed first).
    expect(admins.map((admin) => admin.username)).toEqual(['owner', 'admin2', 'admin']);
    expect(admins.every((admin) => ['OWNER', 'ADMIN'].includes(admin.role))).toBe(true);
    const owner = admins.find((admin) => admin.username === 'owner')!;
    expect(owner).toMatchObject({
      role: 'OWNER',
      appointmentDate: '2026-01-01T00:00:00.000Z',
      promotedAt: null,
      promotedById: null,
      adminActionCount: 0,
      recentAdminActionCount: 0,
      lastAdminActionAt: null,
    });
    const admin = admins.find((admin) => admin.username === 'admin')!;
    expect(admin).toMatchObject({
      role: 'ADMIN',
      promotedById: 'user-owner',
      adminActionCount: 2,
      recentAdminActionCount: 2,
    });
    expect(admin.lastAdminActionAt).toBeTruthy();
    const admin2 = admins.find((admin) => admin.username === 'admin2')!;
    expect(admin2).toMatchObject({ adminActionCount: 1, recentAdminActionCount: 0 });
  });

  it('searches only PLAYER accounts case-insensitively and ignores blank searches', async () => {
    expect(await searchPromotablePlayers('   ')).toEqual([]);
    const players = await searchPromotablePlayers('PLAY');
    expect(players.map((player) => player.username)).toEqual(['player', 'player2']);
    expect(players.find((player) => player.username === 'player')).toMatchObject({
      id: 'user-player',
      balance: 250,
      status: 'APPROVED',
    });
    expect(players.find((player) => player.username === 'player2')?.balance).toBe(500);
    // OWNER and ADMIN accounts are never returned as promotion candidates.
    expect(await searchPromotablePlayers('admin')).toEqual([]);
    expect(await searchPromotablePlayers('owner')).toEqual([]);
  });

  it('promotes a PLAYER to ADMIN with an audit entry and notification', async () => {
    const promoted = await promotePlayer({ ownerId: 'user-owner', targetUserId: 'user-player' });
    expect(promoted).toMatchObject({
      id: 'user-player',
      username: 'player',
      role: 'ADMIN',
      status: 'APPROVED',
      promotedById: 'user-owner',
    });
    expect(promoted.promotedAt).toBeInstanceOf(Date);
    expect(mocks.db.getUser('user-player')).toMatchObject({
      role: 'ADMIN',
      promotedById: 'user-owner',
    });
    const actions = mocks.db.getAdminActions();
    expect(actions).toHaveLength(1);
    expect(actions[0]).toMatchObject({
      adminId: 'user-owner',
      targetUserId: 'user-player',
      action: 'admin.promote',
      details: { username: 'player', fromRole: 'PLAYER', toRole: 'ADMIN' },
    });
    const notifications = mocks.db.getNotifications();
    expect(notifications).toHaveLength(1);
    expect(notifications[0]).toMatchObject({ userId: 'user-player' });
    expect(notifications[0].message).toContain('promoted to ADMINISTRATOR');
  });

  it('revokes an ADMIN back to PLAYER with an audit entry and notification', async () => {
    const revoked = await revokeAdministrator({ ownerId: 'user-owner', targetUserId: 'user-admin' });
    expect(revoked).toMatchObject({ id: 'user-admin', username: 'admin', role: 'PLAYER' });
    expect(mocks.db.getUser('user-admin')).toMatchObject({
      role: 'PLAYER',
      promotedAt: null,
      promotedById: null,
      status: 'APPROVED',
    });
    const actions = mocks.db.getAdminActions();
    expect(actions).toHaveLength(1);
    expect(actions[0]).toMatchObject({
      adminId: 'user-owner',
      targetUserId: 'user-admin',
      action: 'admin.revoke',
      details: { username: 'admin', fromRole: 'ADMIN', toRole: 'PLAYER' },
    });
    const notifications = mocks.db.getNotifications();
    expect(notifications).toHaveLength(1);
    expect(notifications[0]).toMatchObject({ userId: 'user-admin' });
    expect(notifications[0].message).toContain('administrator access has been removed');
  });

  it('rejects non-owner actors, invalid targets and protection violations without side effects', async () => {
    // ADMIN actor calling the library directly cannot promote or revoke.
    await expectAdministratorError(
      promotePlayer({ ownerId: 'user-admin', targetUserId: 'user-player' }),
      'owner_role_required',
      403,
    );
    await expectAdministratorError(
      revokeAdministrator({ ownerId: 'user-admin', targetUserId: 'user-admin2' }),
      'owner_role_required',
      403,
    );
    // PLAYER actor cannot act either.
    await expectAdministratorError(
      promotePlayer({ ownerId: 'user-player', targetUserId: 'user-player2' }),
      'owner_role_required',
      403,
    );
    // Owner cannot be promoted, revoked or otherwise modified.
    await expectAdministratorError(
      promotePlayer({ ownerId: 'user-owner', targetUserId: 'user-owner' }),
      'owner_protected',
      403,
    );
    await expectAdministratorError(
      revokeAdministrator({ ownerId: 'user-owner', targetUserId: 'user-owner' }),
      'owner_protected',
      403,
    );
    // Role transition guards.
    await expectAdministratorError(
      promotePlayer({ ownerId: 'user-owner', targetUserId: 'user-admin' }),
      'already_admin',
      409,
    );
    await expectAdministratorError(
      revokeAdministrator({ ownerId: 'user-owner', targetUserId: 'user-player' }),
      'not_admin',
      409,
    );
    await expectAdministratorError(
      promotePlayer({ ownerId: 'user-owner', targetUserId: 'user-missing' }),
      'user_not_found',
      404,
    );
    await expectAdministratorError(
      revokeAdministrator({ ownerId: 'user-owner', targetUserId: 'user-missing' }),
      'user_not_found',
      404,
    );

    expect(mocks.db.getUser('user-owner').role).toBe('OWNER');
    expect(mocks.db.getUser('user-player').role).toBe('PLAYER');
    expect(mocks.db.getUser('user-admin').role).toBe('ADMIN');
    expect(mocks.db.getAdminActions()).toHaveLength(0);
    expect(mocks.db.getNotifications()).toHaveLength(0);
  });

  it('rolls back the role change and audit row if notification creation fails', async () => {
    mocks.db.failOnce('notification', 'create');
    await expect(
      promotePlayer({ ownerId: 'user-owner', targetUserId: 'user-player' }),
    ).rejects.toThrow('injected notification.create failure');
    expect(mocks.db.getUser('user-player')).toMatchObject({
      role: 'PLAYER',
      promotedAt: null,
      promotedById: null,
    });
    expect(mocks.db.getAdminActions()).toHaveLength(0);
    expect(mocks.db.getNotifications()).toHaveLength(0);

    // A failed revoke also leaves the admin untouched.
    mocks.db.failOnce('notification', 'create');
    await expect(
      revokeAdministrator({ ownerId: 'user-owner', targetUserId: 'user-admin' }),
    ).rejects.toThrow('injected notification.create failure');
    expect(mocks.db.getUser('user-admin')).toMatchObject({
      role: 'ADMIN',
      promotedById: 'user-owner',
    });
    expect(mocks.db.getAdminActions()).toHaveLength(0);
    expect(mocks.db.getNotifications()).toHaveLength(0);

    // The same operations succeed once the transient failure is gone.
    const promoted = await promotePlayer({ ownerId: 'user-owner', targetUserId: 'user-player' });
    expect(promoted.role).toBe('ADMIN');
    expect(mocks.db.getAdminActions()).toHaveLength(1);
    expect(mocks.db.getNotifications()).toHaveLength(1);
  });

  it('keeps concurrent role changes atomic so only one promotion succeeds', async () => {
    const results = await Promise.allSettled([
      promotePlayer({ ownerId: 'user-owner', targetUserId: 'user-player' }),
      promotePlayer({ ownerId: 'user-owner', targetUserId: 'user-player' }),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    const rejected = results.filter((result) => result.status === 'rejected') as PromiseRejectedResult[];
    expect(rejected).toHaveLength(1);
    expect(rejected[0].reason).toBeInstanceOf(AdministratorError);
    expect(rejected[0].reason).toMatchObject({ code: 'already_admin', status: 409 });
    expect(mocks.db.getUser('user-player').role).toBe('ADMIN');
    expect(mocks.db.getAdminActions()).toHaveLength(1);
    expect(mocks.db.getNotifications()).toHaveLength(1);

    const revokeResults = await Promise.allSettled([
      revokeAdministrator({ ownerId: 'user-owner', targetUserId: 'user-player' }),
      revokeAdministrator({ ownerId: 'user-owner', targetUserId: 'user-player' }),
    ]);
    expect(revokeResults.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    const revokeRejected = revokeResults.filter(
      (result) => result.status === 'rejected',
    ) as PromiseRejectedResult[];
    expect(revokeRejected).toHaveLength(1);
    expect(revokeRejected[0].reason).toMatchObject({ code: 'not_admin', status: 409 });
    expect(mocks.db.getUser('user-player').role).toBe('PLAYER');
    expect(mocks.db.getAdminActions()).toHaveLength(2);
    expect(mocks.db.getNotifications()).toHaveLength(2);
  });
});

// ---------------------------------------------------------------------------
// Owner-only administrator API routes
// ---------------------------------------------------------------------------

describe('owner-only administrator API routes', () => {
  it('GET /api/admin/administrators is owner-only and rejects ADMIN + PLAYER bypasses', async () => {
    actAs(null);
    expect((await adminAdministratorsGET()).status).toBe(401);

    actAs('user-player');
    const playerResponse = await adminAdministratorsGET();
    expect(playerResponse.status).toBe(403);
    await expect(playerResponse.json()).resolves.toEqual({ error: 'owner_role_required' });

    actAs('user-admin');
    const adminResponse = await adminAdministratorsGET();
    expect(adminResponse.status).toBe(403);
    await expect(adminResponse.json()).resolves.toEqual({ error: 'owner_role_required' });

    actAs('user-owner');
    const ownerResponse = await adminAdministratorsGET();
    expect(ownerResponse.status).toBe(200);
    expect(ownerResponse.headers.get('cache-control')).toContain('no-store');
    const body = await ownerResponse.json();
    expect(body.ownerId).toBe('user-owner');
    expect(body.administrators.map((admin: any) => admin.username)).toEqual([
      'owner',
      'admin2',
      'admin',
    ]);
  });

  it('GET /api/admin/administrators/candidates is owner-only', async () => {
    actAs('user-player');
    const playerResponse = await adminCandidatesGET(
      new NextRequest('http://localhost/api/admin/administrators/candidates?search=play'),
    );
    expect(playerResponse.status).toBe(403);

    actAs('user-admin');
    const adminResponse = await adminCandidatesGET(
      new NextRequest('http://localhost/api/admin/administrators/candidates?search=play'),
    );
    expect(adminResponse.status).toBe(403);

    actAs('user-owner');
    const ownerResponse = await adminCandidatesGET(
      new NextRequest('http://localhost/api/admin/administrators/candidates?search=play'),
    );
    expect(ownerResponse.status).toBe(200);
    const body = await ownerResponse.json();
    expect(body.players.map((player: any) => player.username)).toEqual(['player', 'player2']);
  });

  it('POST /api/admin/administrators/promote is owner-only: ADMIN and PLAYER bypasses return 403 with no changes', async () => {
    const body = { userId: 'user-player' };

    actAs('user-player');
    let response = await adminPromotePOST(
      jsonRequest('POST', 'http://localhost/api/admin/administrators/promote', body),
    );
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({ error: 'owner_role_required' });

    actAs('user-admin');
    response = await adminPromotePOST(
      jsonRequest('POST', 'http://localhost/api/admin/administrators/promote', body),
    );
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({ error: 'owner_role_required' });

    expect(mocks.db.getUser('user-player').role).toBe('PLAYER');
    expect(mocks.db.getAdminActions()).toHaveLength(0);
    expect(mocks.db.getNotifications()).toHaveLength(0);

    // A cross-origin CSRF attempt from the owner is also blocked before promotion.
    actAs('user-owner');
    response = await adminPromotePOST(
      jsonRequest('POST', 'http://localhost/api/admin/administrators/promote', body, {
        host: 'localhost',
        origin: 'https://evil.example',
      }),
    );
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({ error: 'csrf_origin_mismatch' });
    expect(mocks.db.getUser('user-player').role).toBe('PLAYER');

    // Invalid payload.
    response = await adminPromotePOST(
      jsonRequest('POST', 'http://localhost/api/admin/administrators/promote', {}),
    );
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: 'validation_failed' });

    // Owner promotes the player.
    response = await adminPromotePOST(
      jsonRequest('POST', 'http://localhost/api/admin/administrators/promote', body),
    );
    expect(response.status).toBe(201);
    const promotedBody = await response.json();
    expect(promotedBody.administrator).toMatchObject({
      id: 'user-player',
      role: 'ADMIN',
      promotedById: 'user-owner',
    });
    expect(mocks.db.getUser('user-player').role).toBe('ADMIN');
    expect(mocks.db.getAdminActions()).toHaveLength(1);
    expect(mocks.db.getNotifications()).toHaveLength(1);

    // The owner account itself cannot be promoted or modified.
    response = await adminPromotePOST(
      jsonRequest('POST', 'http://localhost/api/admin/administrators/promote', {
        userId: 'user-owner',
      }),
    );
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({ error: 'owner_protected' });

    // Already-admin and missing player errors.
    response = await adminPromotePOST(
      jsonRequest('POST', 'http://localhost/api/admin/administrators/promote', body),
    );
    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({ error: 'already_admin' });

    response = await adminPromotePOST(
      jsonRequest('POST', 'http://localhost/api/admin/administrators/promote', {
        userId: 'user-missing',
      }),
    );
    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toMatchObject({ error: 'user_not_found' });
  });

  it('POST /api/admin/administrators/revoke is owner-only and protects the owner account', async () => {
    const body = { userId: 'user-admin' };

    actAs('user-player');
    let response = await adminRevokePOST(
      jsonRequest('POST', 'http://localhost/api/admin/administrators/revoke', body),
    );
    expect(response.status).toBe(403);
    expect(mocks.db.getUser('user-admin').role).toBe('ADMIN');

    actAs('user-admin');
    response = await adminRevokePOST(
      jsonRequest('POST', 'http://localhost/api/admin/administrators/revoke', body),
    );
    expect(response.status).toBe(403);
    expect(mocks.db.getUser('user-admin').role).toBe('ADMIN');
    expect(mocks.db.getAdminActions()).toHaveLength(0);

    actAs('user-owner');
    // Owner cannot revoke themselves.
    response = await adminRevokePOST(
      jsonRequest('POST', 'http://localhost/api/admin/administrators/revoke', {
        userId: 'user-owner',
      }),
    );
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({ error: 'owner_protected' });
    expect(mocks.db.getUser('user-owner').role).toBe('OWNER');

    // Revoking a non-admin is rejected.
    response = await adminRevokePOST(
      jsonRequest('POST', 'http://localhost/api/admin/administrators/revoke', {
        userId: 'user-player',
      }),
    );
    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({ error: 'not_admin' });

    // Owner revokes the administrator.
    response = await adminRevokePOST(
      jsonRequest('POST', 'http://localhost/api/admin/administrators/revoke', body),
    );
    expect(response.status).toBe(200);
    const revokedBody = await response.json();
    expect(revokedBody.user).toMatchObject({ id: 'user-admin', role: 'PLAYER' });
    expect(mocks.db.getUser('user-admin')).toMatchObject({
      role: 'PLAYER',
      promotedAt: null,
      promotedById: null,
    });
    expect(mocks.db.getAdminActions()).toHaveLength(1);
    expect(mocks.db.getNotifications()).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
// Admin user-management routes: target role protections
// ---------------------------------------------------------------------------

describe('admin user status/bulk/password routes enforce target role protections', () => {
  it('POST /api/admin/users/[id]/status blocks players and non-owner edits of OWNER/ADMIN targets', async () => {
    const statusRequest = (body: unknown) =>
      jsonRequest('POST', 'http://localhost/api/admin/users/x/status', body);

    actAs('user-player');
    let response = await adminUserStatusPOST(
      statusRequest({ action: 'suspend' }),
      params({ id: 'user-player2' }),
    );
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({ error: 'admin_role_required' });
    expect(mocks.db.getUser('user-player2').status).toBe('APPROVED');

    // An ADMIN cannot suspend the OWNER.
    actAs('user-admin');
    response = await adminUserStatusPOST(
      statusRequest({ action: 'suspend' }),
      params({ id: 'user-owner' }),
    );
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({ error: 'primary owner cannot be modified' });
    expect(mocks.db.getUser('user-owner').status).toBe('APPROVED');

    // An ADMIN cannot suspend another ADMIN (nor themselves).
    for (const targetId of ['user-admin2', 'user-admin']) {
      response = await adminUserStatusPOST(
        statusRequest({ action: 'suspend' }),
        params({ id: targetId }),
      );
      expect(response.status).toBe(403);
      await expect(response.json()).resolves.toEqual({ error: 'owner_role_required' });
    }
    expect(mocks.db.getUser('user-admin2').status).toBe('APPROVED');
    expect(mocks.db.getUser('user-admin').status).toBe('APPROVED');

    // Even the OWNER cannot suspend/ban the protected owner account.
    actAs('user-owner');
    response = await adminUserStatusPOST(
      statusRequest({ action: 'ban' }),
      params({ id: 'user-owner' }),
    );
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({ error: 'primary owner cannot be modified' });
    expect(mocks.db.getUser('user-owner').status).toBe('APPROVED');

    // ADMIN can still manage PLAYER accounts.
    actAs('user-admin');
    response = await adminUserStatusPOST(
      statusRequest({ action: 'suspend' }),
      params({ id: 'user-player2' }),
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ id: 'user-player2', status: 'SUSPENDED' });
    expect(mocks.db.getUser('user-player2').status).toBe('SUSPENDED');
    expect(mocks.db.getAdminActions()).toHaveLength(1);
    expect(mocks.db.getAdminActions()[0]).toMatchObject({
      adminId: 'user-admin',
      targetUserId: 'user-player2',
      action: 'user.suspend',
      details: { from: 'APPROVED', to: 'SUSPENDED' },
    });
    expect(mocks.db.getNotifications()).toHaveLength(1);
    expect(mocks.db.getNotifications()[0]).toMatchObject({ userId: 'user-player2' });
    expect(mocks.db.getNotifications()[0].message).toContain('suspended');

    // Repeating the same action reports unchanged and skips duplicate audit rows.
    response = await adminUserStatusPOST(
      statusRequest({ action: 'suspend' }),
      params({ id: 'user-player2' }),
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ unchanged: true });
    expect(mocks.db.getAdminActions()).toHaveLength(1);
    expect(mocks.db.getNotifications()).toHaveLength(1);

    // OWNER can manage ADMIN accounts.
    actAs('user-owner');
    response = await adminUserStatusPOST(
      statusRequest({ action: 'suspend' }),
      params({ id: 'user-admin2' }),
    );
    expect(response.status).toBe(200);
    expect(mocks.db.getUser('user-admin2').status).toBe('SUSPENDED');
    expect(mocks.db.getAdminActions()).toHaveLength(2);

    // Error handling.
    response = await adminUserStatusPOST(
      statusRequest({ action: 'suspend' }),
      params({ id: 'user-missing' }),
    );
    expect(response.status).toBe(404);
    response = await adminUserStatusPOST(statusRequest({ action: 'explode' }), params({ id: 'user-player' }));
    expect(response.status).toBe(400);
  });

  it('approving a player grants configured initial credits once', async () => {
    mocks.db.setPlatformSetting('initialRegistrationCredits', 25);
    actAs('user-admin');
    const response = await adminUserStatusPOST(
      jsonRequest('POST', 'http://localhost/api/admin/users/x/status', { action: 'approve' }),
      params({ id: 'user-pending' }),
    );
    expect(response.status).toBe(200);
    expect(mocks.db.getUser('user-pending').status).toBe('APPROVED');
    const { CreditService } = await import('../src/lib/credits');
    expect(CreditService.adjust).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: 'user-pending',
        amount: 25,
        type: 'BONUS',
        adminId: 'user-admin',
      }),
    );
  });

  it('POST /api/admin/users/bulk filters protected targets and allows owner edits of ADMIN accounts', async () => {
    actAs('user-player');
    let response = await adminUserBulkPOST(
      jsonRequest('POST', 'http://localhost/api/admin/users/bulk', {
        userIds: ['user-player2'],
        action: 'suspend',
      }),
    );
    expect(response.status).toBe(403);
    expect(mocks.db.getUser('user-player2').status).toBe('APPROVED');

    // An ADMIN's bulk action skips OWNER and ADMIN targets.
    actAs('user-admin');
    response = await adminUserBulkPOST(
      jsonRequest('POST', 'http://localhost/api/admin/users/bulk', {
        userIds: ['user-owner', 'user-admin2', 'user-player'],
        action: 'suspend',
      }),
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ updated: 1, unchanged: 0, skipped: 2 });
    expect(mocks.db.getUser('user-owner').status).toBe('APPROVED');
    expect(mocks.db.getUser('user-admin2').status).toBe('APPROVED');
    expect(mocks.db.getUser('user-player').status).toBe('SUSPENDED');
    expect(mocks.db.getAdminActions()).toHaveLength(1);
    expect(mocks.db.getAdminActions()[0]).toMatchObject({
      adminId: 'user-admin',
      targetUserId: 'user-player',
      action: 'user.suspend',
      details: { bulk: true },
    });
    expect(mocks.db.getNotifications()).toHaveLength(1);

    // The OWNER can bulk-manage ADMIN accounts but the OWNER is still skipped.
    actAs('user-owner');
    response = await adminUserBulkPOST(
      jsonRequest('POST', 'http://localhost/api/admin/users/bulk', {
        userIds: ['user-owner', 'user-admin', 'user-player2'],
        action: 'ban',
      }),
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ updated: 2, unchanged: 0, skipped: 1 });
    expect(mocks.db.getUser('user-owner').status).toBe('APPROVED');
    expect(mocks.db.getUser('user-admin').status).toBe('BANNED');
    expect(mocks.db.getUser('user-player2').status).toBe('BANNED');
    expect(mocks.db.getAdminActions()).toHaveLength(3);
    expect(mocks.db.getNotifications()).toHaveLength(3);

    // Validation errors.
    response = await adminUserBulkPOST(
      jsonRequest('POST', 'http://localhost/api/admin/users/bulk', { userIds: [], action: 'ban' }),
    );
    expect(response.status).toBe(400);
  });

  it('POST /api/admin/users/[id]/password protects OWNER/ADMIN targets and logs resets', async () => {
    const passwordRequest = (newPassword: string) =>
      jsonRequest('POST', 'http://localhost/api/admin/users/x/password', { newPassword });

    actAs('user-player');
    let response = await adminUserPasswordPOST(passwordRequest('StrongPass99'), params({ id: 'user-player2' }));
    expect(response.status).toBe(403);
    expect(mocks.db.getUser('user-player2').passwordHash).toBe('hash-player2');

    actAs('user-admin');
    response = await adminUserPasswordPOST(passwordRequest('StrongPass99'), params({ id: 'user-owner' }));
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({ error: 'owner_role_required' });
    expect(mocks.db.getUser('user-owner').passwordHash).toBe('hash-owner');

    response = await adminUserPasswordPOST(passwordRequest('StrongPass99'), params({ id: 'user-admin2' }));
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({ error: 'owner_role_required' });
    expect(mocks.db.getUser('user-admin2').passwordHash).toBe('hash-admin2');

    // ADMIN can reset a PLAYER password.
    response = await adminUserPasswordPOST(passwordRequest('StrongPass99'), params({ id: 'user-player2' }));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ message: 'password_updated' });
    expect(mocks.db.getUser('user-player2').passwordHash).toBe('hashed:StrongPass99');
    expect(mocks.db.getAdminActions()).toHaveLength(1);
    expect(mocks.db.getAdminActions()[0]).toMatchObject({
      adminId: 'user-admin',
      targetUserId: 'user-player2',
      action: 'user.password_reset',
    });
    expect(mocks.db.getNotifications()).toHaveLength(1);

    // The OWNER can reset an ADMIN password.
    actAs('user-owner');
    response = await adminUserPasswordPOST(passwordRequest('NewAdminPass99'), params({ id: 'user-admin2' }));
    expect(response.status).toBe(200);
    expect(mocks.db.getUser('user-admin2').passwordHash).toBe('hashed:NewAdminPass99');
    expect(mocks.db.getAdminActions()).toHaveLength(2);

    // Weak passwords and unknown users.
    response = await adminUserPasswordPOST(passwordRequest('weak'), params({ id: 'user-player' }));
    expect(response.status).toBe(400);
    response = await adminUserPasswordPOST(passwordRequest('StrongPass99'), params({ id: 'user-missing' }));
    expect(response.status).toBe(404);
  });
});

// ---------------------------------------------------------------------------
// Prediction admin API permissions
// ---------------------------------------------------------------------------

describe('prediction admin API permissions', () => {
  const eventPayload = () => ({
    title: 'Will the council pass the budget?',
    description: 'Resolves YES if the council passes the annual budget.',
    category: 'POLITICS',
    yesCriteria: 'Budget passes before the deadline.',
    noCriteria: 'Budget is rejected or withdrawn.',
    resolutionSource: 'Official council gazette',
    opensAt: new Date(Date.now() - 60_000).toISOString(),
    closesAt: new Date(Date.now() + 60 * 60_000).toISOString(),
    resolutionDeadline: new Date(Date.now() + 120 * 60_000).toISOString(),
    commissionRate: 0.05,
  });

  it('GET/POST /api/admin/prediction/events require an admin or owner', async () => {
    actAs(null);
    expect((await adminPredictionEventsGET()).status).toBe(401);
    expect(
      (
        await adminPredictionEventsPOST(
          jsonRequest('POST', 'http://localhost/api/admin/prediction/events', eventPayload()),
        )
      ).status,
    ).toBe(401);

    actAs('user-player');
    let response = await adminPredictionEventsGET();
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({ error: 'admin_role_required' });
    response = await adminPredictionEventsPOST(
      jsonRequest('POST', 'http://localhost/api/admin/prediction/events', eventPayload()),
    );
    expect(response.status).toBe(403);
    expect(mocks.store.createEvent).not.toHaveBeenCalled();

    // A pending player bypassing the UI is still blocked.
    actAs('user-pending');
    response = await adminPredictionEventsGET();
    expect(response.status).toBe(403);

    // ADMIN can list and create events.
    actAs('user-admin');
    response = await adminPredictionEventsGET();
    expect(response.status).toBe(200);
    const listBody = await response.json();
    expect(listBody.events).toEqual([]);
    expect(listBody.config.commissionRate).toBe(0.04);

    response = await adminPredictionEventsPOST(
      jsonRequest('POST', 'http://localhost/api/admin/prediction/events', eventPayload()),
    );
    expect(response.status).toBe(201);
    expect(mocks.store.createEvent).toHaveBeenCalledTimes(1);
    expect(mocks.store.createEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        adminId: 'user-admin',
        title: 'Will the council pass the budget?',
        category: 'POLITICS',
        commissionRate: 0.05,
      }),
    );
    const createdArg = mocks.store.createEvent.mock.calls[0][0];
    expect(createdArg.opensAt).toBeInstanceOf(Date);
    expect(createdArg.closesAt).toBeInstanceOf(Date);
    expect(createdArg.resolutionDeadline).toBeInstanceOf(Date);

    // OWNER retains all admin powers.
    actAs('user-owner');
    response = await adminPredictionEventsGET();
    expect(response.status).toBe(200);
    response = await adminPredictionEventsPOST(
      jsonRequest('POST', 'http://localhost/api/admin/prediction/events', eventPayload()),
    );
    expect(response.status).toBe(201);
    expect(mocks.store.createEvent).toHaveBeenLastCalledWith(
      expect.objectContaining({ adminId: 'user-owner' }),
    );

    // CSRF mismatch and validation errors are rejected for admins too.
    response = await adminPredictionEventsPOST(
      jsonRequest('POST', 'http://localhost/api/admin/prediction/events', eventPayload(), {
        host: 'localhost',
        origin: 'https://evil.example',
      }),
    );
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({ error: 'csrf_origin_mismatch' });

    response = await adminPredictionEventsPOST(
      jsonRequest('POST', 'http://localhost/api/admin/prediction/events', { title: 'short' }),
    );
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toMatchObject({ error: 'validation_failed' });
  });

  it('GET/PATCH /api/admin/prediction/events/[eventId] reject players and allow ADMIN + OWNER', async () => {
    const context = params({ eventId: 'evt-1' });

    actAs('user-player');
    let response = await adminPredictionEventGET(
      new NextRequest('http://localhost/api/admin/prediction/events/evt-1'),
      context,
    );
    expect(response.status).toBe(403);
    response = await adminPredictionEventPATCH(
      jsonRequest('PATCH', 'http://localhost/api/admin/prediction/events/evt-1', {
        title: 'Updated title',
      }),
      context,
    );
    expect(response.status).toBe(403);
    expect(mocks.store.editEvent).not.toHaveBeenCalled();

    actAs('user-admin');
    response = await adminPredictionEventGET(
      new NextRequest('http://localhost/api/admin/prediction/events/evt-1'),
      context,
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ event: { id: 'evt-1' } });

    response = await adminPredictionEventPATCH(
      jsonRequest('PATCH', 'http://localhost/api/admin/prediction/events/evt-1', {
        title: 'Updated title',
        commissionRate: 0.06,
      }),
      context,
    );
    expect(response.status).toBe(200);
    expect(mocks.store.editEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        eventId: 'evt-1',
        adminId: 'user-admin',
        title: 'Updated title',
        commissionRate: 0.06,
      }),
    );

    actAs('user-owner');
    response = await adminPredictionEventGET(
      new NextRequest('http://localhost/api/admin/prediction/events/evt-1'),
      context,
    );
    expect(response.status).toBe(200);
  });

  it('POST /api/admin/prediction/events/[eventId]/actions rejects players and dispatches admin actions', async () => {
    const context = params({ eventId: 'evt-1' });

    actAs('user-player');
    let response = await adminPredictionActionPOST(
      jsonRequest('POST', 'http://localhost/api/admin/prediction/events/evt-1/actions', {
        action: 'PUBLISH',
      }),
      context,
    );
    expect(response.status).toBe(403);
    expect(mocks.store.publishEvent).not.toHaveBeenCalled();

    actAs('user-pending');
    response = await adminPredictionActionPOST(
      jsonRequest('POST', 'http://localhost/api/admin/prediction/events/evt-1/actions', {
        action: 'PUBLISH',
      }),
      context,
    );
    expect(response.status).toBe(403);

    actAs('user-admin');
    response = await adminPredictionActionPOST(
      jsonRequest('POST', 'http://localhost/api/admin/prediction/events/evt-1/actions', {
        action: 'PUBLISH',
      }),
      context,
    );
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.success).toBe(true);
    expect(mocks.store.publishEvent).toHaveBeenCalledWith('evt-1', 'user-admin');

    response = await adminPredictionActionPOST(
      jsonRequest('POST', 'http://localhost/api/admin/prediction/events/evt-1/actions', {
        action: 'RESOLVE',
        winningSide: 'YES',
        notes: 'Official source confirmed the outcome.',
      }),
      context,
    );
    expect(response.status).toBe(200);
    expect(mocks.store.resolveEvent).toHaveBeenCalledWith({
      eventId: 'evt-1',
      adminId: 'user-admin',
      winningSide: 'YES',
      notes: 'Official source confirmed the outcome.',
    });

    response = await adminPredictionActionPOST(
      jsonRequest('POST', 'http://localhost/api/admin/prediction/events/evt-1/actions', {
        action: 'SETTLE',
      }),
      context,
    );
    expect(response.status).toBe(200);
    const settleBody = await response.json();
    expect(settleBody.message).toContain('192');
    expect(mocks.store.settleEvent).toHaveBeenCalledWith({ eventId: 'evt-1', adminId: 'user-admin' });

    // Invalid action bodies are rejected and store errors map to HTTP statuses.
    response = await adminPredictionActionPOST(
      jsonRequest('POST', 'http://localhost/api/admin/prediction/events/evt-1/actions', {
        action: 'EXPLODE',
      }),
      context,
    );
    expect(response.status).toBe(400);

    mocks.store.publishEvent.mockRejectedValueOnce(
      new mocks.MockPredictionError('Only draft events can be published.', 409, 'invalid_status'),
    );
    response = await adminPredictionActionPOST(
      jsonRequest('POST', 'http://localhost/api/admin/prediction/events/evt-1/actions', {
        action: 'PUBLISH',
      }),
      context,
    );
    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({ error: 'invalid_status' });

    actAs('user-owner');
    response = await adminPredictionActionPOST(
      jsonRequest('POST', 'http://localhost/api/admin/prediction/events/evt-1/actions', {
        action: 'VOID',
        reason: 'Official source cancelled the event.',
      }),
      context,
    );
    expect(response.status).toBe(200);
    expect(mocks.store.voidEvent).toHaveBeenCalledWith({
      eventId: 'evt-1',
      adminId: 'user-owner',
      reason: 'Official source cancelled the event.',
    });
  });
});

// ---------------------------------------------------------------------------
// Player prediction API permissions
// ---------------------------------------------------------------------------

describe('player prediction API permissions and identity binding', () => {
  it('GET /api/games/prediction/events requires an approved player/admin session', async () => {
    actAs(null);
    expect((await publicPredictionEventsGET()).status).toBe(401);

    actAs('user-pending');
    let response = await publicPredictionEventsGET();
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({ error: 'account_not_approved' });

    actAs('user-suspended');
    response = await publicPredictionEventsGET();
    expect(response.status).toBe(403);

    actAs('user-player');
    response = await publicPredictionEventsGET();
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body.config.commissionRate).toBe(0.04);
    expect(body.events).toEqual([]);

    // Admins retain player access.
    actAs('user-admin');
    response = await publicPredictionEventsGET();
    expect(response.status).toBe(200);
  });

  it('POST /api/games/prediction/events/[eventId]/bets binds the bet to the session user', async () => {
    const context = params({ eventId: 'evt-1' });
    const payload = {
      side: 'YES',
      amount: 100,
      idempotencyKey: 'client-key-1',
      // A spoofed userId in the body must be ignored.
      userId: 'user-owner',
    };

    actAs(null);
    expect(
      (
        await publicPredictionBetPOST(
          jsonRequest('POST', 'http://localhost/api/games/prediction/events/evt-1/bets', payload),
          context,
        )
      ).status,
    ).toBe(401);

    actAs('user-pending');
    let response = await publicPredictionBetPOST(
      jsonRequest('POST', 'http://localhost/api/games/prediction/events/evt-1/bets', payload),
      context,
    );
    expect(response.status).toBe(403);
    expect(mocks.store.placeBet).not.toHaveBeenCalled();

    actAs('user-player');
    response = await publicPredictionBetPOST(
      jsonRequest('POST', 'http://localhost/api/games/prediction/events/evt-1/bets', payload),
      context,
    );
    expect(response.status).toBe(201);
    expect(mocks.store.placeBet).toHaveBeenCalledWith({
      eventId: 'evt-1',
      userId: 'user-player',
      side: 'YES',
      amount: 100,
      idempotencyKey: 'client-key-1',
    });
    const body = await response.json();
    expect(body).toMatchObject({
      duplicate: false,
      balance: 900,
      bet: { eventId: 'evt-1', side: 'YES', amount: 100, status: 'ACTIVE' },
    });

    // Duplicate idempotent replay responds 200.
    mocks.store.placeBet.mockResolvedValueOnce({
      duplicate: true,
      bet: {
        id: 'bet-1',
        eventId: 'evt-1',
        side: 'YES',
        amount: 100,
        status: 'ACTIVE',
        payout: 0,
        createdAt: new Date('2026-01-12T00:00:00.000Z'),
      },
      balance: 900,
      pools: { yes: 100, no: 0, total: 100 },
      estimate: null,
    });
    response = await publicPredictionBetPOST(
      jsonRequest('POST', 'http://localhost/api/games/prediction/events/evt-1/bets', payload),
      context,
    );
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ duplicate: true });

    // Invalid payloads never reach the store.
    mocks.store.placeBet.mockClear();
    response = await publicPredictionBetPOST(
      jsonRequest('POST', 'http://localhost/api/games/prediction/events/evt-1/bets', {
        side: 'MAYBE',
        amount: 100,
        idempotencyKey: 'k',
      }),
      context,
    );
    expect(response.status).toBe(400);
    response = await publicPredictionBetPOST(
      jsonRequest('POST', 'http://localhost/api/games/prediction/events/evt-1/bets', {
        side: 'YES',
        amount: 0,
        idempotencyKey: 'k',
      }),
      context,
    );
    expect(response.status).toBe(400);
    expect(mocks.store.placeBet).not.toHaveBeenCalled();
  });

  it('player event detail and bet history endpoints scope data to the session user', async () => {
    const context = params({ eventId: 'evt-1' });

    actAs('user-pending');
    expect(
      (
        await publicPredictionEventGET(
          new NextRequest('http://localhost/api/games/prediction/events/evt-1'),
          context,
        )
      ).status,
    ).toBe(403);
    expect((await publicPredictionBetsGET()).status).toBe(403);

    actAs('user-admin');
    let response = await publicPredictionEventGET(
      new NextRequest('http://localhost/api/games/prediction/events/evt-1'),
      context,
    );
    expect(response.status).toBe(200);
    expect(mocks.store.getPublicEvent).toHaveBeenCalledWith('evt-1', 'user-admin');

    actAs('user-player');
    mocks.store.getPublicEvent.mockClear();
    response = await publicPredictionEventGET(
      new NextRequest('http://localhost/api/games/prediction/events/evt-1'),
      context,
    );
    expect(response.status).toBe(200);
    expect(mocks.store.getPublicEvent).toHaveBeenCalledWith('evt-1', 'user-player');

    response = await publicPredictionBetsGET();
    expect(response.status).toBe(200);
    expect(mocks.store.getPlayerBetHistory).toHaveBeenCalledWith('user-player');
    const body = await response.json();
    expect(body.summary.activeCount).toBe(0);
  });
});
