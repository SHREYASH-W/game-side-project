import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  actualRtpFromSums,
  dayKey,
  gameSlugFromReason,
  isExcludedLedgerReason,
  netProfitFrom,
  refreshTheoreticalRtp,
  roundRtp,
} from '../src/lib/analytics';
import { calculateTheoreticalRTP } from '../src/lib/games/engine';
import {
  coinflipConfigSchema,
  diceConfigSchema,
  pokerConfigSchema,
  slotsConfigSchema,
} from '../src/lib/games/config';

const mocks = vi.hoisted(() => {
  const state = {
    configRows: [] as Array<{ gameSlug: string; customConfig: unknown }>,
    updates: [] as Array<{ gameSlug: string; theoreticalRTP: number }>,
  };

  const prisma = {
    gameConfig: {
      findMany: vi.fn(async () => state.configRows),
      update: vi.fn(async (args: { where: { gameSlug: string }; data: { theoreticalRTP: number } }) => {
        mocks.state.updates.push({
          gameSlug: args.where.gameSlug,
          theoreticalRTP: args.data.theoreticalRTP,
        });
        return {};
      }),
    },
  };

  return { state, prisma };
});

vi.mock('@/lib/prisma', () => ({ prisma: mocks.prisma }));

beforeEach(() => {
  mocks.state.configRows = [];
  mocks.state.updates = [];
  vi.clearAllMocks();
  mocks.prisma.gameConfig.findMany.mockImplementation(async () => mocks.state.configRows);
});

// ---------------------------------------------------------------------------
// Pure ledger helpers
// ---------------------------------------------------------------------------

describe('gameSlugFromReason', () => {
  it('attributes slug-prefixed ledger rows to their game', () => {
    expect(gameSlugFromReason('slots:bet')).toBe('slots');
    expect(gameSlugFromReason('slots:win:jackpot')).toBe('slots');
    expect(gameSlugFromReason('blackjack:double')).toBe('blackjack');
    expect(gameSlugFromReason('dice:win')).toBe('dice');
    expect(gameSlugFromReason('horse-racing:wager')).toBe('horse-racing');
  });

  it('keeps space-prefixed poker rows attributable and rejects foreign prefixes', () => {
    expect(gameSlugFromReason('poker stack refund')).toBe('poker');
    expect(gameSlugFromReason('registration bonus')).toBe('registration');
    expect(gameSlugFromReason(null)).toBeNull();
    expect(gameSlugFromReason('Seed allocation: smoke test')).toBeNull();
  });
});

describe('isExcludedLedgerReason', () => {
  it('excludes only poker-prefixed ledger rows', () => {
    expect(isExcludedLedgerReason('poker buy-in')).toBe(true);
    expect(isExcludedLedgerReason('poker stack refund')).toBe(true);
    expect(isExcludedLedgerReason('slots:bet')).toBe(false);
    expect(isExcludedLedgerReason(null)).toBe(false);
  });
});

describe('dayKey', () => {
  it('buckets by UTC calendar day', () => {
    expect(dayKey(new Date('2025-01-02T03:04:05Z'))).toBe('2025-01-02');
    expect(dayKey(new Date('2025-12-31T23:59:59Z'))).toBe('2025-12-31');
  });
});

describe('actualRtpFromSums', () => {
  it('divides paid out by wagered', () => {
    expect(actualRtpFromSums(1000, 960)).toBe(0.96);
  });

  it('returns null until a game has wagers', () => {
    expect(actualRtpFromSums(0, 0)).toBeNull();
  });
});

describe('netProfitFrom', () => {
  it('equals house revenue when no comps exist', () => {
    expect(netProfitFrom(500, 0)).toBe(500);
  });

  it('subtracts comps from house revenue', () => {
    expect(netProfitFrom(500, 120)).toBe(380);
  });
});

describe('roundRtp', () => {
  it('rounds to the stored 4-decimal precision', () => {
    expect(roundRtp(0.959549999)).toBe(0.9595);
    expect(roundRtp(36 / 37)).toBe(0.973);
  });
});

// ---------------------------------------------------------------------------
// Theoretical RTP math
// ---------------------------------------------------------------------------

describe('calculateTheoreticalRTP', () => {
  it('matches the configured house-edge targets per game', () => {
    expect(calculateTheoreticalRTP('roulette', {})).toBeCloseTo(36 / 37, 10);
    expect(calculateTheoreticalRTP('coinflip', coinflipConfigSchema.parse({}))).toBeCloseTo(0.98, 10);
    expect(calculateTheoreticalRTP('dice', diceConfigSchema.parse({}))).toBeCloseTo(0.98, 10);
    expect(calculateTheoreticalRTP('poker', pokerConfigSchema.parse({}))).toBeCloseTo(0.95, 10);
  });

  it('derives the slots RTP from symbol weights and the paytable', () => {
    const rtp = calculateTheoreticalRTP('slots', slotsConfigSchema.parse({}));
    expect(rtp).toBeCloseTo(0.9595, 10);
  });
});

describe('refreshTheoreticalRtp', () => {
  it('stores the rounded theoretical RTP for every game', async () => {
    mocks.state.configRows = [
      { gameSlug: 'blackjack', customConfig: {} },
      { gameSlug: 'coinflip', customConfig: {} },
      { gameSlug: 'dice', customConfig: {} },
      { gameSlug: 'poker', customConfig: {} },
      { gameSlug: 'roulette', customConfig: {} },
      { gameSlug: 'slots', customConfig: {} },
    ];

    await refreshTheoreticalRtp();

    expect(mocks.state.updates).toEqual([
      { gameSlug: 'blackjack', theoreticalRTP: 0.9951 },
      { gameSlug: 'coinflip', theoreticalRTP: 0.98 },
      { gameSlug: 'dice', theoreticalRTP: 0.98 },
      { gameSlug: 'poker', theoreticalRTP: 0.95 },
      { gameSlug: 'roulette', theoreticalRTP: 0.973 },
      { gameSlug: 'slots', theoreticalRTP: 0.9595 },
    ]);
  });

  it('falls back to schema defaults when a stored customConfig is invalid', async () => {
    const logSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    mocks.state.configRows = [{ gameSlug: 'slots', customConfig: { symbols: ['seven'], weights: [1] } }];

    await refreshTheoreticalRtp();
    logSpy.mockRestore();

    expect(mocks.state.updates).toEqual([{ gameSlug: 'slots', theoreticalRTP: 0.9595 }]);
  });

  it('scopes a single-game refresh to that game', async () => {
    mocks.state.configRows = [{ gameSlug: 'dice', customConfig: {} }];

    await refreshTheoreticalRtp('dice');

    expect(mocks.prisma.gameConfig.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { gameSlug: 'dice' } }),
    );
    expect(mocks.state.updates).toEqual([{ gameSlug: 'dice', theoreticalRTP: 0.98 }]);
  });
});
