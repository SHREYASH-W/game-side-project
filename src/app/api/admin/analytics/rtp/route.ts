import { NextResponse } from 'next/server';

import { actualRtpFromSums, roundRtp } from '@/lib/analytics';
import { parseGameCustomConfig } from '@/lib/games/config';
import { calculateTheoreticalRTP } from '@/lib/games/engine';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/session-guards';

/**
 * Per-game RTP report. Theoretical RTP prefers the value stored on
 * GameConfig (kept fresh by refreshTheoreticalRtp) and falls back to the
 * engine's pure computation. Actual RTP, round counts and extreme-outcome
 * sizes come from the realized stake and payout recorded on Bet rows — the
 * payout field holds the gross credits returned to the player, so
 * paidOut / wagered is the realized return-to-player ratio. This also covers
 * poker, whose pots settle on stacks rather than ledger WIN rows.
 */
export async function GET() {
  const guard = await requireAdmin();
  if (guard.response) return guard.response;

  const [configs, bets, horseBets, crashBets, predictionMetrics, predictionTradeCount] = await Promise.all([
    prisma.gameConfig.findMany({
      orderBy: { gameSlug: 'asc' },
      select: { gameSlug: true, customConfig: true, theoreticalRTP: true },
    }),
    prisma.bet.findMany({
      where: { session: { endedAt: { not: null } } },
      select: {
        amount: true,
        payout: true,
        session: { select: { gameSlug: true } },
      },
    }),
    prisma.horseRaceBet.findMany({ where: { race: { status: 'FINISHED' } }, select: { amount: true, payout: true } }),
    prisma.crashBet.findMany({ where: { round: { status: 'CRASHED' } }, select: { amount: true, payout: true } }),
    prisma.predictionMarket.aggregate({ _sum: { volume: true, feeCollected: true } }),
    prisma.predictionTrade.count(),
  ]);

  const statsBySlug = new Map<
    string,
    { wagered: number; paidOut: number; rounds: number; largestWin: number; largestLoss: number }
  >();

  for (const bet of bets) {
    const slug = bet.session.gameSlug;
    const stats =
      statsBySlug.get(slug) ??
      { wagered: 0, paidOut: 0, rounds: 0, largestWin: 0, largestLoss: 0 };
    stats.wagered += Math.abs(bet.amount);
    stats.paidOut += bet.payout;
    stats.rounds += 1;
    stats.largestWin = Math.max(stats.largestWin, bet.payout);
    if (bet.payout === 0) {
      stats.largestLoss = Math.max(stats.largestLoss, Math.abs(bet.amount));
    }
    statsBySlug.set(slug, stats);
  }

  if (horseBets.length > 0) {
    const stats = statsBySlug.get('horse-racing') ??
      { wagered: 0, paidOut: 0, rounds: 0, largestWin: 0, largestLoss: 0 };
    for (const bet of horseBets) {
      stats.wagered += bet.amount;
      stats.paidOut += bet.payout;
      stats.rounds += 1;
      stats.largestWin = Math.max(stats.largestWin, bet.payout);
      if (bet.payout === 0) stats.largestLoss = Math.max(stats.largestLoss, bet.amount);
    }
    statsBySlug.set('horse-racing', stats);
  }

  if (crashBets.length > 0) {
    const stats = statsBySlug.get('crash') ??
      { wagered: 0, paidOut: 0, rounds: 0, largestWin: 0, largestLoss: 0 };
    for (const bet of crashBets) {
      stats.wagered += bet.amount;
      stats.paidOut += bet.payout;
      stats.rounds += 1;
      stats.largestWin = Math.max(stats.largestWin, bet.payout);
      if (bet.payout === 0) stats.largestLoss = Math.max(stats.largestLoss, bet.amount);
    }
    statsBySlug.set('crash', stats);
  }
  const predictionVolume = predictionMetrics._sum.volume ?? 0;
  const predictionFees = predictionMetrics._sum.feeCollected ?? 0;
  if (predictionVolume > 0) {
    statsBySlug.set('prediction', {
      wagered: predictionVolume,
      paidOut: predictionVolume - predictionFees,
      rounds: predictionTradeCount,
      largestWin: 0,
      largestLoss: 0,
    });
  }

  const games = configs.map((config) => {
    const stats =
      statsBySlug.get(config.gameSlug) ??
      { wagered: 0, paidOut: 0, rounds: 0, largestWin: 0, largestLoss: 0 };

    const stored = config.theoreticalRTP === null ? null : Number(config.theoreticalRTP);
    const theoreticalRTP =
      stored ??
      roundRtp(
        calculateTheoreticalRTP(
          config.gameSlug,
          parseGameCustomConfig(config.gameSlug, config.customConfig),
        ),
      );

    return {
      gameSlug: config.gameSlug,
      theoreticalRTP,
      actualRTP: actualRtpFromSums(stats.wagered, stats.paidOut),
      totalRounds: stats.rounds,
      largestWin: stats.largestWin,
      largestLoss: stats.largestLoss,
      tradingFees: config.gameSlug === 'prediction' ? predictionFees : null,
    };
  });

  return NextResponse.json({ games });
}
