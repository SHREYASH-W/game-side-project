import { prisma } from '@/lib/prisma';

export const DEFAULT_RESERVE_THRESHOLD = 10000;
export const DEFAULT_CASINO_RESERVE = 1_000_000;
export const DEFAULT_MAX_PAYOUT_EXPOSURE = 100000;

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

export interface BetGateInputs {
  stake: number;
  maxBet: number;
  balance: number;
  /** Worst-case credits this round can return to the player (stake × payout multiplier). */
  potentialPayout: number;
  /** Stakes already at risk in unfinished GameSessions for the same game. */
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
}

/**
 * Bankroll = seeded reserve capital plus realized house profit.
 * Grants to players (ALLOCATION/BONUS) are not profit: they move reserve
 * into player liability and return to the bankroll only through wagering.
 */
export function computeBankroll(totals: BankrollTotals): number {
  const realizedProfit =
    -totals.betSum - totals.winSum - totals.deductionSum - totals.resetSum;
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
   * The ledger (CreditService.adjust) remains the enforcement point against
   * concurrent overdrafts; this gate is the fast rejection path.
   *
   * `potentialPayout` lets stateful callers supply the exact worst-case
   * return (stake × payout multiplier, jackpot included); it defaults to
   * stake × config.payoutMultiplier.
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

    const [creditBalance, openExposure] = await Promise.all([
      prisma.creditBalance.findUnique({ where: { userId } }),
      RiskEngine.getExposure(gameSlug),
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

  /**
   * Stakes currently at risk for the game: every bet placed in a
   * GameSession that has not ended yet. Blackjack and poker sessions stay
   * open for the duration of a hand, so their in-flight stakes count here.
   */
  async getExposure(gameSlug: string): Promise<number> {
    const result = await prisma.bet.aggregate({
      where: { session: { endedAt: null, gameSlug } },
      _sum: { amount: true },
    });
    return result._sum.amount ?? 0;
  },

  /**
   * Available casino funds: the seeded reserve capital (PlatformSetting
   * `casinoReserve`) plus realized house profit from the ledger. A freshly
   * seeded platform with no play reports the reserve itself, not zero.
   */
  async getCasinoBankroll(): Promise<number> {
    const setting = await prisma.platformSetting.findUnique({ where: { key: 'casinoReserve' } });
    const reserve = readNumberSetting(setting?.value, DEFAULT_CASINO_RESERVE);

    const grouped = await prisma.creditTransaction.groupBy({
      by: ['type'],
      _sum: { amount: true },
      where: { type: { in: ['BET', 'WIN', 'DEDUCTION', 'RESET'] } },
    });

    const sumFor = (type: string): number =>
      grouped.find((row) => row.type === type)?._sum.amount ?? 0;

    return computeBankroll({
      reserve,
      betSum: sumFor('BET'),
      winSum: sumFor('WIN'),
      deductionSum: sumFor('DEDUCTION'),
      resetSum: sumFor('RESET'),
    });
  },

  /**
   * Compares the casino bankroll against the reserveThreshold
   * PlatformSetting (default 10000) so the admin warning can fire.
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
