import {
  actualRtpFromSums,
  netProfitFrom,
  roundRtp,
  dayKey,
  EXCLUDED_LEDGER_REASON_PREFIX,
} from '@/lib/analytics';
import { parseGameCustomConfig } from '@/lib/games/config';
import { calculateTheoreticalRTP } from '@/lib/games/engine';
import { prisma } from '@/lib/prisma';
import { readSessionRake, RiskEngine } from '@/lib/risk';
import { PerformanceChart } from './PerformanceChart';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function MetricCard({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-xl border border-white/10 bg-white/5 p-5">
      <div className="text-xs text-white/40 uppercase tracking-wider mb-1">{label}</div>
      <div className="text-2xl font-bold" style={{ color: '#c9a84c' }}>
        {value}
      </div>
      {sub && <div className="text-xs text-white/30 mt-1">{sub}</div>}
    </div>
  );
}

function rtpColor(rtp: number): string {
  if (rtp >= 0.95) return '#10b981';
  if (rtp >= 0.9) return '#f59e0b';
  return '#ef4444';
}

function RtpBadge({ rtp, label }: { rtp: number; label: string }) {
  return (
    <span
      className="inline-block rounded px-1.5 py-0.5 text-xs font-semibold"
      style={{ background: `${rtpColor(rtp)}22`, color: rtpColor(rtp) }}
    >
      {label}
    </span>
  );
}

function DeltaBadge({ delta }: { delta: number }) {
  const positive = delta >= 0;
  return (
    <span
      className="inline-block rounded px-1.5 py-0.5 text-xs font-semibold ml-1"
      style={{
        background: positive ? '#10b98122' : '#ef444422',
        color: positive ? '#10b981' : '#ef4444',
      }}
    >
      {positive ? '+' : ''}
      {(delta * 100).toFixed(2)}pp
    </span>
  );
}

function configRtpBadge(rtp: number) {
  const ok = rtp >= 0.8 && rtp < 1.0;
  return (
    <span
      className="inline-flex items-center gap-1 rounded px-2 py-0.5 text-xs font-semibold"
      style={{
        background: ok ? '#10b98122' : '#ef444422',
        color: ok ? '#10b981' : '#ef4444',
      }}
    >
      {ok ? '✓' : '⚠'} {(rtp * 100).toFixed(2)}%
    </span>
  );
}

// ---------------------------------------------------------------------------
// Data fetching
// ---------------------------------------------------------------------------

const DAY_MS = 24 * 60 * 60 * 1000;

async function fetchOverview() {
  const houseLedgerBase = {
    type: { in: ['BET', 'WIN', 'BONUS'] as const },
    reason: { not: { startsWith: EXCLUDED_LEDGER_REASON_PREFIX } },
  };

  const [wageredAgg, paidOutAgg, compsAgg, pokerSessions] = await Promise.all([
    prisma.creditTransaction.aggregate({
      _sum: { amount: true },
      where: { ...houseLedgerBase, type: 'BET' },
    }),
    prisma.creditTransaction.aggregate({
      _sum: { amount: true },
      where: { ...houseLedgerBase, type: 'WIN' },
    }),
    prisma.creditTransaction.aggregate({
      _sum: { amount: true },
      where: { ...houseLedgerBase, type: 'BONUS' },
    }),
    prisma.gameSession.findMany({
      where: { gameSlug: 'poker' },
      select: { outcome: true },
    }),
  ]);

  const totalWagered = Math.abs(wageredAgg._sum.amount ?? 0);
  const totalPaidOut = Math.abs(paidOutAgg._sum.amount ?? 0);
  const pokerRake = pokerSessions.reduce((sum, s) => sum + readSessionRake(s.outcome), 0);
  const houseRevenue = totalWagered - totalPaidOut + pokerRake;
  const comps = Math.abs(compsAgg._sum.amount ?? 0);
  const netProfit = netProfitFrom(houseRevenue, comps);

  return { totalWagered, totalPaidOut, houseRevenue, netProfit, pokerRake };
}

type BetAggRow = {
  gameSlug: string;
  total_wagered: bigint;
  total_paid_out: bigint;
  rounds: bigint;
  largest_win: bigint;
  largest_net_loss: bigint;
};

async function fetchRtpTable() {
  // Single aggregate query grouped by game slug — avoids a full-table scan.
  // largest_net_loss = max(abs(amount) - payout) captures partial-payout losses
  // (e.g. blackjack insurance/split), not just zero-payout rounds.
  const [configs, aggRows] = await Promise.all([
    prisma.gameConfig.findMany({
      orderBy: { gameSlug: 'asc' },
      select: { gameSlug: true, customConfig: true, theoreticalRTP: true },
    }),
    prisma.$queryRaw<BetAggRow[]>`
      SELECT
        gs."gameSlug"                            AS "gameSlug",
        SUM(ABS(b.amount))                       AS total_wagered,
        SUM(b.payout)                            AS total_paid_out,
        COUNT(*)                                 AS rounds,
        MAX(b.payout)                            AS largest_win,
        MAX(ABS(b.amount) - b.payout)            AS largest_net_loss
      FROM "Bet" b
      JOIN "GameSession" gs ON gs.id = b."sessionId"
      GROUP BY gs."gameSlug"
    `,
  ]);

  const statsBySlug = new Map(
    aggRows.map((r) => [
      r.gameSlug,
      {
        wagered: Number(r.total_wagered),
        paidOut: Number(r.total_paid_out),
        rounds: Number(r.rounds),
        largestWin: Number(r.largest_win),
        largestLoss: Number(r.largest_net_loss),
      },
    ]),
  );

  return configs.map((config) => {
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

    const actualRTP = actualRtpFromSums(stats.wagered, stats.paidOut);

    return {
      gameSlug: config.gameSlug,
      theoreticalRTP,
      actualRTP,
      rounds: stats.rounds,
      houseEdge: 1 - theoreticalRTP,
      largestWin: stats.largestWin,
      largestLoss: stats.largestLoss,
    };
  });
}

async function fetchDailyPerformance() {
  const since = new Date(Date.now() - 29 * DAY_MS);

  const rows = await prisma.creditTransaction.findMany({
    where: {
      createdAt: { gte: since },
      type: { in: ['BET', 'WIN'] },
      reason: { not: { startsWith: EXCLUDED_LEDGER_REASON_PREFIX } },
    },
    select: { amount: true, type: true, createdAt: true },
    orderBy: { createdAt: 'asc' },
  });

  const dailyMap = new Map<string, { wagered: number; paidOut: number }>();
  for (let offset = 29; offset >= 0; offset -= 1) {
    dailyMap.set(dayKey(new Date(Date.now() - offset * DAY_MS)), { wagered: 0, paidOut: 0 });
  }

  for (const row of rows) {
    const bucket = dailyMap.get(dayKey(row.createdAt));
    if (!bucket) continue;
    if (row.type === 'BET') {
      bucket.wagered += Math.abs(row.amount);
    } else {
      bucket.paidOut += Math.abs(row.amount);
    }
  }

  return Array.from(dailyMap.entries()).map(([date, data]) => ({
    date,
    wagered: data.wagered,
    paidOut: data.paidOut,
  }));
}

async function fetchExposure() {
  const [reserveCheck, configs] = await Promise.all([
    RiskEngine.checkReserveThreshold(),
    prisma.gameConfig.findMany({
      where: { isEnabled: true },
      select: { gameSlug: true },
      orderBy: { gameSlug: 'asc' },
    }),
  ]);

  const perGame: Array<{ gameSlug: string; openExposure: number }> = await Promise.all(
    configs.map(async (config) => ({
      gameSlug: config.gameSlug,
      openExposure: await RiskEngine.getExposure(config.gameSlug),
    })),
  );

  return {
    perGame,
    totalBankroll: reserveCheck.bankroll,
    reserveWarning: reserveCheck.warning,
    reserveThreshold: reserveCheck.threshold,
  };
}

async function fetchConfigValidator() {
  const configs = await prisma.gameConfig.findMany({
    orderBy: { gameSlug: 'asc' },
    select: { gameSlug: true, name: true, customConfig: true, theoreticalRTP: true },
  });

  return configs.map((config) => {
    const stored = config.theoreticalRTP === null ? null : Number(config.theoreticalRTP);
    const rtp =
      stored ??
      roundRtp(
        calculateTheoreticalRTP(
          config.gameSlug,
          parseGameCustomConfig(config.gameSlug, config.customConfig),
        ),
      );
    return { gameSlug: config.gameSlug, name: config.name, rtp };
  });
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default async function AnalyticsPage() {
  const [overview, rtpTable, dailyData, exposure, configValidator] = await Promise.all([
    fetchOverview(),
    fetchRtpTable(),
    fetchDailyPerformance(),
    fetchExposure(),
    fetchConfigValidator(),
  ]);

  const fmt = (n: number) => n.toLocaleString('en-US');

  return (
    <div className="space-y-10">
      <h1 className="text-3xl font-bold tracking-widest" style={{ color: '#c9a84c' }}>
        ANALYTICS
      </h1>

      {/* Reserve warning */}
      {exposure.reserveWarning && (
        <div
          className="rounded-xl border p-4 text-sm font-semibold"
          style={{ borderColor: '#b45309', background: 'rgba(180,83,9,0.15)', color: '#fbbf24' }}
        >
          ⚠ Reserve warning: bankroll ({fmt(exposure.totalBankroll)}) is below the configured
          reserve threshold ({fmt(exposure.reserveThreshold)}).
        </div>
      )}

      {/* Overview cards */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <MetricCard label="Total Wagered" value={fmt(overview.totalWagered)} />
        <MetricCard label="Total Paid Out" value={fmt(overview.totalPaidOut)} />
        <MetricCard
          label="House Revenue"
          value={fmt(overview.houseRevenue)}
          sub={
            overview.pokerRake > 0
              ? `incl. poker rake ${fmt(overview.pokerRake)}${
                  overview.totalWagered > 0
                    ? ` · ${((overview.houseRevenue / overview.totalWagered) * 100).toFixed(2)}% of wagered`
                    : ''
                }`
              : overview.totalWagered > 0
                ? `${((overview.houseRevenue / overview.totalWagered) * 100).toFixed(2)}% of wagered`
                : undefined
          }
        />
        <MetricCard
          label="Net Profit"
          value={
            overview.netProfit >= 0
              ? `+${fmt(overview.netProfit)}`
              : fmt(overview.netProfit)
          }
        />
      </div>

      {/* Per-game RTP table */}
      <div className="rounded-xl border border-white/10 bg-white/5 p-6">
        <h2 className="text-sm font-semibold text-white/60 uppercase tracking-wider mb-4">
          Per-Game RTP
        </h2>
        {rtpTable.length === 0 ? (
          <p className="text-white/40 text-sm">No game configs found.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-white/10 text-xs text-white/40 uppercase">
                  <th className="text-left pb-2 pr-4">Game</th>
                  <th className="text-right pb-2 pr-4">Theoretical RTP</th>
                  <th className="text-right pb-2 pr-4">Actual RTP</th>
                  <th className="text-right pb-2 pr-4">Rounds</th>
                  <th className="text-right pb-2 pr-4">House Edge</th>
                  <th className="text-right pb-2 pr-4">Largest Win</th>
                  <th className="text-right pb-2">Largest Loss</th>
                </tr>
              </thead>
              <tbody>
                {rtpTable.map((row) => {
                  const theorPct = row.theoreticalRTP;
                  const actualPct = row.actualRTP;
                  const delta = actualPct !== null ? actualPct - theorPct : null;

                  return (
                    <tr key={row.gameSlug} className="border-b border-white/5 align-middle">
                      <td className="py-2 pr-4 font-medium text-white capitalize">
                        {row.gameSlug}
                      </td>
                      <td className="py-2 pr-4 text-right">
                        <RtpBadge rtp={theorPct} label={`${(theorPct * 100).toFixed(2)}%`} />
                      </td>
                      <td className="py-2 pr-4 text-right">
                        {actualPct !== null ? (
                          <>
                            <RtpBadge
                              rtp={actualPct}
                              label={`${(actualPct * 100).toFixed(2)}%`}
                            />
                            {delta !== null && <DeltaBadge delta={delta} />}
                          </>
                        ) : (
                          <span className="text-white/30">—</span>
                        )}
                      </td>
                      <td className="py-2 pr-4 text-right text-white/60">
                        {row.rounds.toLocaleString('en-US')}
                      </td>
                      <td className="py-2 pr-4 text-right" style={{ color: '#10b981' }}>
                        {(row.houseEdge * 100).toFixed(2)}%
                      </td>
                      <td className="py-2 pr-4 text-right text-white/60">
                        {fmt(row.largestWin)}
                      </td>
                      <td className="py-2 text-right text-white/60">
                        {fmt(row.largestLoss)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Daily performance chart */}
      <div className="rounded-xl border border-white/10 bg-white/5 p-6">
        <h2 className="text-sm font-semibold text-white/60 uppercase tracking-wider mb-4">
          Daily Performance — Last 30 Days
        </h2>
        <PerformanceChart data={dailyData} />
      </div>

      {/* Exposure panel */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {/* Bankroll card */}
        <div className="rounded-xl border border-white/10 bg-white/5 p-5 flex flex-col gap-2">
          <div className="text-xs text-white/40 uppercase tracking-wider">Total Bankroll</div>
          <div className="text-2xl font-bold" style={{ color: '#c9a84c' }}>
            {fmt(exposure.totalBankroll)}
          </div>
          <div className="text-xs text-white/30">
            Reserve threshold: {fmt(exposure.reserveThreshold)}
          </div>
        </div>

        {/* Open exposure table */}
        <div className="md:col-span-2 rounded-xl border border-white/10 bg-white/5 p-6">
          <h2 className="text-sm font-semibold text-white/60 uppercase tracking-wider mb-4">
            Open Payout Exposure by Game
          </h2>
          {exposure.perGame.length === 0 ? (
            <p className="text-white/40 text-sm">No enabled games.</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-white/10 text-xs text-white/40 uppercase">
                  <th className="text-left pb-2">Game</th>
                  <th className="text-right pb-2">Open Exposure</th>
                </tr>
              </thead>
              <tbody>
                {exposure.perGame.map((g) => (
                  <tr key={g.gameSlug} className="border-b border-white/5">
                    <td className="py-2 font-medium text-white capitalize">{g.gameSlug}</td>
                    <td className="py-2 text-right text-white/60">
                      {fmt(g.openExposure)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Config validator strip */}
      <div className="rounded-xl border border-white/10 bg-white/5 p-6">
        <h2 className="text-sm font-semibold text-white/60 uppercase tracking-wider mb-4">
          Config Validator — Theoretical RTP
        </h2>
        <div className="flex flex-wrap gap-3">
          {configValidator.map((item) => (
            <div
              key={item.gameSlug}
              className="flex items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-3 py-2"
            >
              <span className="text-sm font-medium text-white capitalize">{item.name}</span>
              {configRtpBadge(item.rtp)}
            </div>
          ))}
        </div>
        <p className="text-xs text-white/30 mt-3">
          ✓ green = RTP 80–99% (healthy range). ⚠ amber/red = outside range (review config).
        </p>
      </div>
    </div>
  );
}
