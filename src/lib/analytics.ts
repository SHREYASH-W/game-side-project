import type { PrismaClient } from '@prisma/client';

import { calculateTheoreticalRTP } from '@/lib/games/engine';
import { parseGameCustomConfig } from '@/lib/games/config';
import { prisma } from '@/lib/prisma';

/**
 * Ledger rows whose reason starts with this prefix are poker stack/refund
 * flows, not house payouts — the same exclusion the bankroll computation in
 * RiskEngine.getCasinoBankroll applies, so analytics totals and the
 * bankroll can never disagree about what counts as house revenue.
 */
export const EXCLUDED_LEDGER_REASON_PREFIX = 'poker';

/** UTC calendar-day key (yyyy-mm-dd) used to bucket daily analytics. */
export function dayKey(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** True for ledger rows excluded from house-revenue analytics (poker flows). */
export function isExcludedLedgerReason(reason: string | null | undefined): boolean {
  return (reason ?? '').startsWith(EXCLUDED_LEDGER_REASON_PREFIX);
}

/**
 * Attributes a game ledger row to its game slug via the reason prefix every
 * game route writes (`'<slug>:bet'`, `'<slug>:win'`, …). Returns null for
 * reasons that carry no slug prefix.
 */
export function gameSlugFromReason(reason: string | null | undefined): string | null {
  const match = /^[a-z]+(?:-[a-z]+)*(?=:|\s)/.exec(reason ?? '');
  return match ? match[0] : null;
}

/** Actual RTP = paid out / wagered; null when the game has no wagers yet. */
export function actualRtpFromSums(wagered: number, paidOut: number): number | null {
  if (wagered <= 0) return null;
  return paidOut / wagered;
}

/**
 * Net house profit: the ledger house revenue minus comps (BONUS grants).
 * Equals houseRevenue exactly when no comps exist.
 */
export function netProfitFrom(houseRevenue: number, comps: number): number {
  return houseRevenue - Math.max(0, comps);
}

/** Rounds an RTP to the 4-decimal precision of GameConfig.theoreticalRTP. */
export function roundRtp(rtp: number): number {
  return Math.round(rtp * 10000) / 10000;
}

/**
 * Recomputes and stores GameConfig.theoreticalRTP from each game's parsed
 * customConfig. Called at startup, from the seed, and after any admin config
 * update, so the stored theoretical RTP always mirrors the live math.
 * Pass a gameSlug to refresh a single game only.
 */
export async function refreshTheoreticalRtp(
  gameSlug?: string,
  db: PrismaClient = prisma,
): Promise<void> {
  const configs = gameSlug
    ? await db.gameConfig.findMany({
        where: { gameSlug },
        select: { gameSlug: true, customConfig: true },
      })
    : await db.gameConfig.findMany({
        select: { gameSlug: true, customConfig: true },
        orderBy: { gameSlug: 'asc' },
      });

  for (const config of configs) {
    const parsed = parseGameCustomConfig(config.gameSlug, config.customConfig);
    const rtp = calculateTheoreticalRTP(config.gameSlug, parsed);
    await db.gameConfig.update({
      where: { gameSlug: config.gameSlug },
      data: { theoreticalRTP: roundRtp(rtp) },
    });
  }
}
