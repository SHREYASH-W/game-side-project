import { prisma } from '@/lib/prisma';

export const DEFAULT_RESERVE_THRESHOLD = 10000;
export const DEFAULT_CASINO_RESERVE = 1_000_000;
export const DEFAULT_MAX_PAYOUT_EXPOSURE = 100000;

/**
 * Player-vs-player games. Their pots are redistributions of already-deducted
 * player stacks, so the house has no payout liability on their wagers and
 * they are excluded from the shared payout-exposure cap (buy-in limit and
 * balance checks still apply). Poker ledger rows are also excluded from the
 * bankroll profit base by their `poker`-prefixed reason — any new ledger
 * reason for these games must keep that prefix. Poker's rake revenue is
 * booked separately from settled session outcomes, never through the ledger.
 */
export const PLAYER_VS_PLAYER_SLUGS = new Set(['poker']);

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
 * Worst-case payout recorded on a Bet row (`betData.potentialPayout`), used to
 * keep open-session exposure payout-denominated. Falls back to the stake for
 * rows that never recorded one.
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
  /** Poker rake retained by the house across settled hands. Poker pot flows
   *  are excluded from the ledger sums above, so rake is added explicitly. */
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

    const isPlayerVsPlayer = PLAYER_VS_PLAYER_SLUGS.has(gameSlug);
    const [creditBalance, openExposure] = await Promise.all([
      prisma.creditBalance.findUnique({ where: { userId } }),
      isPlayerVsPlayer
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

  /**
   * Outstanding payout exposure for the game: the worst-case credits the house
   * could have to pay for bets recorded in GameSessions that have not ended
   * yet. Every wired route records `betData.potentialPayout` (stake × the
   * game's worst-case multiplier) on its Bet row, so concurrent stateful
   * sessions (blackjack) are priced at their payout liability, not at bare
   * stakes. Player-vs-player games (poker) return 0: their pots settle on
   * player stacks and never cost the house a payout.
   */
  async getExposure(gameSlug: string): Promise<number> {
    if (PLAYER_VS_PLAYER_SLUGS.has(gameSlug)) return 0;
    const bets = await prisma.bet.findMany({
      where: { session: { endedAt: null, gameSlug } },
      select: { amount: true, betData: true },
    });
    return bets.reduce((sum, bet) => sum + readPotentialPayout(bet.betData, bet.amount), 0);
  },

  /**
   * Available casino funds: the seeded reserve capital (PlatformSetting
   * `casinoReserve`) plus realized house profit from the ledger. A freshly
   * seeded platform with no play reports the reserve itself, not zero.
   *
   * Poker ledger rows (buy-ins, stack refunds — all recorded with a
   * `poker`-prefixed reason) are excluded from the profit base: pot flows
   * are live player-liability obligations held outside the balance, so
   * counting them as realized profit would overstate the bankroll whenever a
   * table is seated. The rake each settled hand retains is house revenue, so
   * it is added back from the `rake` field of settled poker session outcomes.
   */
  async getCasinoBankroll(): Promise<number> {
    const setting = await prisma.platformSetting.findUnique({ where: { key: 'casinoReserve' } });
    const reserve = readNumberSetting(setting?.value, DEFAULT_CASINO_RESERVE);

    const [grouped, pokerSessions] = await Promise.all([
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
    ]);

    const sumFor = (type: string): number =>
      grouped.find((row) => row.type === type)?._sum.amount ?? 0;

    const pokerRakeSum = pokerSessions.reduce(
      (sum, session) => sum + readSessionRake(session.outcome),
      0,
    );

    return computeBankroll({
      reserve,
      betSum: sumFor('BET'),
      winSum: sumFor('WIN'),
      deductionSum: sumFor('DEDUCTION'),
      resetSum: sumFor('RESET'),
      pokerRakeSum,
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
