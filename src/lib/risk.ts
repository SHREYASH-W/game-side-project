import { prisma } from '@/lib/prisma';

const DEFAULT_RESERVE_THRESHOLD = 10000;
const DEFAULT_MAX_PAYOUT_EXPOSURE = 100000;

function readNumberSetting(value: unknown, fallback: number): number {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string') {
    const parsed = parseInt(value, 10);
    return Number.isFinite(parsed) ? parsed : fallback;
  }
  return fallback;
}

export const RiskEngine = {
  /**
   * Returns { allowed: true } if the bet is permitted, or
   * { allowed: false, reason } if it must be rejected.
   * Rejects if:
   *   - stake > config.maxBet
   *   - the user's balance is below the stake
   *   - stake > maxPayoutExposure configured for the game (customConfig.maxPayoutExposure)
   */
  async checkBetAllowed(
    userId: string,
    gameSlug: string,
    stake: number,
    config: { maxBet: number; customConfig: unknown },
  ): Promise<{ allowed: boolean; reason?: string }> {
    if (stake > config.maxBet) {
      return { allowed: false, reason: `Stake ${stake} exceeds maxBet ${config.maxBet}.` };
    }

    const creditBalance = await prisma.creditBalance.findUnique({ where: { userId } });
    const balance = creditBalance?.balance ?? 0;
    if (balance < stake) {
      return { allowed: false, reason: `Insufficient balance: have ${balance}, need ${stake}.` };
    }

    const customConfig = (config.customConfig as Record<string, unknown> | null) ?? {};
    const maxPayoutExposure = readNumberSetting(
      customConfig.maxPayoutExposure,
      DEFAULT_MAX_PAYOUT_EXPOSURE,
    );
    if (stake > maxPayoutExposure) {
      return {
        allowed: false,
        reason: `Stake ${stake} exceeds maxPayoutExposure ${maxPayoutExposure} for game ${gameSlug}.`,
      };
    }

    return { allowed: true };
  },

  /**
   * Sum of stakes currently at risk for the game: every bet placed in a
   * GameSession that has not ended yet.
   */
  async getExposure(gameSlug: string): Promise<number> {
    const result = await prisma.bet.aggregate({
      where: { session: { endedAt: null, gameSlug } },
      _sum: { amount: true },
    });
    return result._sum.amount ?? 0;
  },

  /**
   * Credits the platform has ever issued to players (ALLOCATION + BONUS
   * transactions) minus the credits players currently hold (all
   * CreditBalance rows). What remains is the house's bankroll.
   */
  async getCasinoBankroll(): Promise<number> {
    const [issued, held] = await Promise.all([
      prisma.creditTransaction.aggregate({
        where: { type: { in: ['ALLOCATION', 'BONUS'] } },
        _sum: { amount: true },
      }),
      prisma.creditBalance.aggregate({
        _sum: { balance: true },
      }),
    ]);

    return (issued._sum.amount ?? 0) - (held._sum.balance ?? 0);
  },

  /**
   * Compares the casino bankroll against the reserveThreshold
   * PlatformSetting (default 10000).
   */
  async checkReserveThreshold(): Promise<{
    warning: boolean;
    bankroll: number;
    threshold: number;
  }> {
    const setting = await prisma.platformSetting.findUnique({ where: { key: 'reserveThreshold' } });
    const threshold = setting ? readNumberSetting(setting.value, DEFAULT_RESERVE_THRESHOLD) : DEFAULT_RESERVE_THRESHOLD;
    const bankroll = await RiskEngine.getCasinoBankroll();
    return {
      warning: bankroll < threshold,
      bankroll,
      threshold,
    };
  },
};
