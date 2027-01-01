import { prisma } from '@/lib/prisma';

export const DEFAULT_RESERVE_THRESHOLD = 10000;
export const DEFAULT_CASINO_RESERVE = 1_000_000;
export const DEFAULT_MAX_PAYOUT_EXPOSURE = 100000;

/**
 * Player-funded pools. Poker pots and pari-mutuel horse pools are funded by
 * already-debited player stakes, so they create no unfunded house payout
 * exposure and are excluded from the shared payout-exposure cap (balance
 * checks still apply). Poker's held buy-ins are separately excluded from
 * bankroll profit; horse-racing wagers continue through the standard ledger.
 */
export const PLAYER_VS_PLAYER_SLUGS = new Set(['poker', 'horse-racing']);

export type BetRejectionCode = 'bet_too_large' | 'insufficient_funds' | 'bet_exposure';

export interface BetGateDecision {
  allowed: boolean;
  code?: BetRejectionCode;
  reason?: string;
}

// ---------------------------------------------------------------------------
// Pure helpers (testable without a database)
// ---------------------------------------------------------------------------

/**
 * Parses a platform/config value into a non-negative finite number,
 * falling back when the value is missing, unparseable or negative.
 */
export function readNumberSetting(value: unknown, fallback: number): number {
  const parsed =
    typeof value === 'number'
      ? value
      : typeof value === 'string'
        ? Number(value)
        : NaN;
  if (!Number.isFinite(parsed) || parsed < 0) return fallback;
  return parsed;
}

/** Reads customConfig.maxPayoutExposure with the shared default. */
export function resolveMaxPayoutExposure(customConfig: unknown): number {
  const raw = (customConfig as Record<string, unknown> | null | undefined)?.maxPayoutExposure;
  return readNumberSetting(raw, DEFAULT_MAX_PAYOUT_EXPOSURE);
}

/**
 * Worst-case return recorded on a generic Bet row (`betData.potentialPayout`),
 * used for open-session exposure. Falls back to the stake for older rows.
 */
export function readPotentialPayout(betData: unknown, amount: number): number {
  const raw = (betData as Record<string, unknown> | null | undefined)?.potentialPayout;
  return readNumberSetting(raw, amount);
}

/** Reads `outcome.rake` from a settled poker GameSession (JSON outcome column). */
export function readSessionRake(outcome: unknown): number {
  const raw = (outcome as Record<string, unknown> | null | undefined)?.rake;
  return readNumberSetting(raw, 0);
}

export interface BetGateInputs {
  stake: number;
  maxBet: number;
  balance: number;
  /** Worst-case credits this round can return to the player (stake × payout multiplier). */
  potentialPayout: number;
  /** Worst-case payout liability already recorded for open sessions of the same game. */
  openExposure: number;
  maxPayoutExposure: number;
}

/**
 * Pure rejection logic. Ordering is deliberate and covered by tests:
 * stake above maxBet first, then balance shortfall, then payout exposure.
 */
export function evaluateBetGate(inputs: BetGateInputs): BetGateDecision {
  if (inputs.stake > inputs.maxBet) {
    return { allowed: false, code: 'bet_too_large', reason: 'Bet amount exceeds the maximum.' };
  }
  if (inputs.balance < inputs.stake) {
    return { allowed: false, code: 'insufficient_funds', reason: 'Insufficient balance to place this bet.' };
  }
  if (inputs.potentialPayout + inputs.openExposure > inputs.maxPayoutExposure) {
    return {
      allowed: false,
      code: 'bet_exposure',
      reason: 'Bet would exceed the maximum payout exposure for this game.',
    };
  }
  return { allowed: true };
}

export interface BankrollTotals {
  /** Seeded house reserve capital (PlatformSetting `casinoReserve`). */
  reserve: number;
  /** Signed ledger sums: BET and DEDUCTION rows are negative, WIN positive,
   *  RESET rows are signed (positive grant, negative clawback). */
  betSum: number;
  winSum: number;
  deductionSum: number;
  resetSum: number;
  /** Poker rake retained by the house across settled hands. */
  pokerRakeSum?: number;
}

/**
 * Bankroll = seeded reserve capital plus realized house profit.
 * Grants to players (ALLOCATION/BONUS) are not profit: they move reserve
 * into player liability and return to the bankroll only through wagering.
 */
export function computeBankroll(totals: BankrollTotals): number {
  const realizedProfit =
    -totals.betSum - totals.winSum - totals.deductionSum - totals.resetSum +
    (totals.pokerRakeSum ?? 0);
  return Math.round(totals.reserve + realizedProfit);
}

// ---------------------------------------------------------------------------
// RiskEngine
// ---------------------------------------------------------------------------

export const RiskEngine = {
  /**
   * Pre-wager risk gate. Rejects when the stake exceeds maxBet, the player
   * cannot cover it, or the round's worst-case payout plus the game's
   * outstanding open-session exposure would exceed maxPayoutExposure.
   *
   * `potentialPayout` lets stateful callers supply the exact worst-case
   * return (stake × payout multiplier, jackpot included).
   */
  async checkBetAllowed(
    userId: string,
    gameSlug: string,
    stake: number,
    config: { maxBet: number; payoutMultiplier?: number; customConfig?: unknown },
    potentialPayout?: number,
  ): Promise<BetGateDecision> {
    const worstCasePayout =
      potentialPayout ?? Math.ceil(stake * (config.payoutMultiplier ?? 1));

    const isPlayerFundedPool = PLAYER_VS_PLAYER_SLUGS.has(gameSlug);
    const [creditBalance, openExposure] = await Promise.all([
      prisma.creditBalance.findUnique({ where: { userId } }),
      isPlayerFundedPool
        ? Promise.resolve(0)
        : RiskEngine.getExposure(gameSlug),
    ]);

    return evaluateBetGate({
      stake,
      maxBet: config.maxBet,
      balance: creditBalance?.balance ?? 0,
      potentialPayout: worstCasePayout,
      openExposure,
      maxPayoutExposure: resolveMaxPayoutExposure(config.customConfig),
    });
  },

  /** Outstanding payout liability still backed by open, server-side state. */
  async getExposure(gameSlug: string): Promise<number> {
    if (PLAYER_VS_PLAYER_SLUGS.has(gameSlug)) return 0;
    if (gameSlug === 'crash') {
      const [config, activeBets] = await Promise.all([
        prisma.gameConfig.findUnique({ where: { gameSlug: 'crash' }, select: { customConfig: true } }),
        prisma.crashBet.aggregate({
          where: { status: 'ACTIVE', round: { status: { in: ['BETTING', 'RUNNING'] } } },
          _sum: { amount: true },
        }),
      ]);
      const raw = config?.customConfig as Record<string, unknown> | null;
      const configuredMax = readNumberSetting(raw?.maxMultiplier, 1000);
      const growthRate = readNumberSetting(raw?.growthRate, 0.12);
      const roundSeconds = readNumberSetting(raw?.roundSeconds, 60);
      const maxMultiplier = Math.min(configuredMax, Math.exp(growthRate * roundSeconds));
      return Math.ceil((activeBets._sum.amount ?? 0) * maxMultiplier);
    }
    const bets = await prisma.bet.findMany({
      where: { session: { endedAt: null, gameSlug } },
      select: { amount: true, betData: true },
    });
    return bets.reduce((sum, bet) => sum + readPotentialPayout(bet.betData, bet.amount), 0);
  },

  /**
   * Current amount of player money held in game pools, orders, or tables, plus
   * worst-case payouts for open house-backed rounds. Used to distinguish
   * liquid reserves from money committed to players.
   */
  async getOutstandingEscrow(): Promise<{
    blackjack: number;
    horseRacing: number;
    crash: number;
    predictionCollateral: number;
    predictionOrders: number;
    poker: number;
    total: number;
    unsettledWagers: { blackjack: number; horseRacing: number; crash: number; prediction: number };
  }> {
    const [blackjack, blackjackBets, crash, crashBets, races, predictionMarkets, predictionOrders, pokerTables] = await Promise.all([
      RiskEngine.getExposure('blackjack'),
      prisma.bet.aggregate({
        where: { session: { endedAt: null, gameSlug: 'blackjack' } },
        _sum: { amount: true },
      }),
      RiskEngine.getExposure('crash'),
      prisma.crashBet.aggregate({
        where: { status: 'ACTIVE', round: { status: { in: ['BETTING', 'RUNNING'] } } },
        _sum: { amount: true },
      }),
      prisma.horseRace.findMany({
        where: { status: { in: ['BETTING', 'RUNNING'] } },
        select: { carryoverPools: true, bets: { select: { amount: true } } },
      }),
      prisma.predictionMarket.aggregate({
        where: { status: { in: ['OPEN', 'CLOSED', 'RESOLVING', 'DISPUTED'] } },
        _sum: { collateral: true },
      }),
      prisma.predictionOrder.aggregate({
        where: { status: 'OPEN', side: 'BUY', market: { status: { in: ['OPEN', 'CLOSED', 'RESOLVING', 'DISPUTED'] } } },
        _sum: { reservedGold: true },
      }),
      prisma.pokerTable.findMany({ select: { state: true } }),
    ]);

    const horseRacing = races.reduce((total, race) => {
      const carryovers = race.carryoverPools && typeof race.carryoverPools === 'object'
        ? race.carryoverPools as Record<string, unknown>
        : {};
      const carryover = Object.values(carryovers).reduce<number>((sum, amount) => sum + readNumberSetting(amount, 0), 0);
      return total + carryover + race.bets.reduce((sum, bet) => sum + bet.amount, 0);
    }, 0);

    const poker = pokerTables.reduce((total, table) => {
      const state = table.state as Record<string, unknown>;
      const seats = Array.isArray(state.seats) ? state.seats as Array<Record<string, unknown> | null> : [];
      const stacks = seats.reduce((sum, seat) => sum + readNumberSetting(seat?.stack, 0), 0);
      const contributions = state.potContributions && typeof state.potContributions === 'object'
        ? state.potContributions as Record<string, unknown>
        : {};
      const pot = Object.values(contributions).reduce<number>((sum, amount) => sum + readNumberSetting(amount, 0), 0);
      return total + stacks + pot;
    }, 0);

    const predictionCollateral = predictionMarkets._sum.collateral ?? 0;
    const predictionOrderReserve = predictionOrders._sum.reservedGold ?? 0;
    const unsettledWagers = {
      blackjack: blackjackBets._sum.amount ?? 0,
      horseRacing,
      crash: crashBets._sum.amount ?? 0,
      prediction: predictionCollateral + predictionOrderReserve,
    };
    return {
      blackjack,
      horseRacing,
      crash,
      predictionCollateral,
      predictionOrders: predictionOrderReserve,
      poker,
      total: blackjack + horseRacing + crash + predictionCollateral + predictionOrderReserve + poker,
      unsettledWagers,
    };
  },

  /**
   * Available casino funds: seeded reserve + realized house profit − open
   * player liabilities. Poker's table balances and rake are included from the
   * durable table state rather than its buy-in ledger rows.
   */
  async getCasinoBankroll(): Promise<number> {
    const setting = await prisma.platformSetting.findUnique({ where: { key: 'casinoReserve' } });
    const reserve = readNumberSetting(setting?.value, DEFAULT_CASINO_RESERVE);

    const [grouped, pokerSessions, escrow] = await Promise.all([
      prisma.creditTransaction.groupBy({
        by: ['type'],
        _sum: { amount: true },
        where: {
          type: { in: ['BET', 'WIN', 'DEDUCTION', 'RESET'] },
          reason: { not: { startsWith: 'poker' } },
        },
      }),
      prisma.gameSession.findMany({
        where: { gameSlug: 'poker' },
        select: { outcome: true },
      }),
      RiskEngine.getOutstandingEscrow(),
    ]);

    const sumFor = (type: string): number =>
      grouped.find((row) => row.type === type)?._sum.amount ?? 0;

    const pokerRakeSum = pokerSessions.reduce(
      (sum, session) => sum + readSessionRake(session.outcome),
      0,
    );

    const grossBankroll = computeBankroll({
      reserve,
      betSum: sumFor('BET'),
      winSum: sumFor('WIN'),
      deductionSum: sumFor('DEDUCTION'),
      resetSum: sumFor('RESET'),
      pokerRakeSum,
    });
    return grossBankroll - escrow.total;
  },

  /**
   * Compares the available casino bankroll with reserveThreshold so the admin
   * warning includes player funds that remain in open game liabilities.
   */
  async checkReserveThreshold(): Promise<{
    warning: boolean;
    bankroll: number;
    threshold: number;
  }> {
    const setting = await prisma.platformSetting.findUnique({ where: { key: 'reserveThreshold' } });
    const threshold = readNumberSetting(setting?.value, DEFAULT_RESERVE_THRESHOLD);
    const bankroll = await RiskEngine.getCasinoBankroll();
    return {
      warning: bankroll < threshold,
      bankroll,
      threshold,
    };
  },
};
