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
import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { Stat } from '@/components/ui/Stat';
import {
  BarChart3,
  Coins,
  DollarSign,
  TrendingDown,
  TrendingUp,
} from '@/components/ui/Icons';
import { PerformanceChart } from './PerformanceChart';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

type BadgeVariant = 'success' | 'warning' | 'danger';

function rtpVariant(rtp: number): BadgeVariant {
  if (rtp >= 0.95) return 'success';
  if (rtp >= 0.9) return 'warning';
  return 'danger';
}

function RtpBadge({ rtp, label }: { rtp: number; label: string }) {
  return <Badge variant={rtpVariant(rtp)}>{label}</Badge>;
}

function DeltaBadge({ delta }: { delta: number }) {
  const positive = delta >= 0;
  return (
    <Badge variant={positive ? 'success' : 'danger'} className="ml-1">
      {positive ? '+' : ''}
      {(delta * 100).toFixed(2)}pp
    </Badge>
  );
}

function configRtpBadge(rtp: number) {
  const ok = rtp >= 0.8 && rtp < 1.0;
  return (
    <Badge variant={ok ? 'success' : 'danger'}>
      {ok ? '✓' : '⚠'} {(rtp * 100).toFixed(2)}%
    </Badge>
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
      <h1 className="text-3xl font-bold tracking-widest text-[color:var(--accent)]">ANALYTICS</h1>

      {/* Reserve warning */}
      {exposure.reserveWarning && (
        <div className="rounded-xl border border-[rgb(var(--warning-rgb)/0.5)] bg-[rgb(var(--warning-rgb)/0.12)] p-4 text-sm font-semibold text-[color:var(--warning)]">
          ⚠ Reserve warning: bankroll ({fmt(exposure.totalBankroll)}) is below the configured
          reserve threshold ({fmt(exposure.reserveThreshold)}).
        </div>
      )}

      {/* Overview cards */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <Stat icon={<Coins size={18} />} label="Total Wagered" value={fmt(overview.totalWagered)} />
        <Stat icon={<TrendingDown size={18} />} label="Total Paid Out" value={fmt(overview.totalPaidOut)} />
        <Stat
          icon={<DollarSign size={18} />}
          label="House Revenue"
          value={fmt(overview.houseRevenue)}
          delta={
            overview.totalWagered > 0
              ? {
                  value: `${((overview.houseRevenue / overview.totalWagered) * 100).toFixed(2)}% of wagered`,
                  positive: overview.houseRevenue >= 0,
                }
              : undefined
          }
        />
        <Stat
          icon={overview.netProfit >= 0 ? <TrendingUp size={18} /> : <TrendingDown size={18} />}
          label="Net Profit"
          value={overview.netProfit >= 0 ? `+${fmt(overview.netProfit)}` : fmt(overview.netProfit)}
          delta={
            overview.pokerRake > 0
              ? { value: `incl. poker rake ${fmt(overview.pokerRake)}`, positive: true }
              : undefined
          }
        />
      </div>

      {/* Per-game RTP table */}
      <Card className="p-6">
        <h2 className="mb-4 text-sm font-semibold uppercase tracking-wider text-[color:var(--text-muted)]">
          Per-Game RTP
        </h2>
        {rtpTable.length === 0 ? (
          <p className="text-sm text-[color:var(--text-muted)]">No game configs found.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[color:var(--border)] text-xs uppercase text-[color:var(--text-muted)]">
                  <th className="pb-2 pr-4 text-left">Game</th>
                  <th className="pb-2 pr-4 text-right">Theoretical RTP</th>
                  <th className="pb-2 pr-4 text-right">Actual RTP</th>
                  <th className="pb-2 pr-4 text-right">Rounds</th>
                  <th className="pb-2 pr-4 text-right">House Edge</th>
                  <th className="pb-2 pr-4 text-right">Largest Win</th>
                  <th className="pb-2 text-right">Largest Loss</th>
                </tr>
              </thead>
              <tbody>
                {rtpTable.map((row) => {
                  const theorPct = row.theoreticalRTP;
                  const actualPct = row.actualRTP;
                  const delta = actualPct !== null ? actualPct - theorPct : null;

                  return (
                    <tr key={row.gameSlug} className="border-b border-[rgb(var(--border-rgb)/0.5)] align-middle">
                      <td className="py-2.5 pr-4 font-medium capitalize text-[color:var(--text)]">
                        {row.gameSlug}
                      </td>
                      <td className="py-2.5 pr-4 text-right">
                        <RtpBadge rtp={theorPct} label={`${(theorPct * 100).toFixed(2)}%`} />
                      </td>
                      <td className="py-2.5 pr-4 text-right">
                        {actualPct !== null ? (
                          <>
                            <RtpBadge
                              rtp={actualPct}
                              label={`${(actualPct * 100).toFixed(2)}%`}
                            />
                            {delta !== null && <DeltaBadge delta={delta} />}
                          </>
                        ) : (
                          <span className="text-[color:var(--text-muted)]">—</span>
                        )}
                      </td>
                      <td className="py-2.5 pr-4 text-right tabular-nums text-[color:var(--text-muted)]">
                        {row.rounds.toLocaleString('en-US')}
                      </td>
                      <td className="py-2.5 pr-4 text-right tabular-nums text-[color:var(--success)]">
                        {(row.houseEdge * 100).toFixed(2)}%
                      </td>
                      <td className="py-2.5 pr-4 text-right tabular-nums text-[color:var(--text-muted)]">
                        {fmt(row.largestWin)}
                      </td>
                      <td className="py-2.5 text-right tabular-nums text-[color:var(--text-muted)]">
                        {fmt(row.largestLoss)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {/* Daily performance chart */}
      <Card className="p-6">
        <h2 className="mb-4 flex items-center gap-2 text-sm font-semibold uppercase tracking-wider text-[color:var(--text-muted)]">
          <BarChart3 size={14} /> Daily Performance — Last 30 Days
        </h2>
        <PerformanceChart data={dailyData} />
      </Card>

      {/* Exposure panel */}
      <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
        {/* Bankroll card */}
        <div className="space-y-3">
          <Stat icon={<Coins size={18} />} label="Total Bankroll" value={fmt(exposure.totalBankroll)} />
          <p className="px-1 text-xs text-[color:var(--text-muted)]">
            Reserve threshold: {fmt(exposure.reserveThreshold)}
          </p>
        </div>

        {/* Open exposure table */}
        <Card className="p-6 md:col-span-2">
          <h2 className="mb-4 text-sm font-semibold uppercase tracking-wider text-[color:var(--text-muted)]">
            Open Payout Exposure by Game
          </h2>
          {exposure.perGame.length === 0 ? (
            <p className="text-sm text-[color:var(--text-muted)]">No enabled games.</p>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[color:var(--border)] text-xs uppercase text-[color:var(--text-muted)]">
                  <th className="pb-2 text-left">Game</th>
                  <th className="pb-2 text-right">Open Exposure</th>
                </tr>
              </thead>
              <tbody>
                {exposure.perGame.map((g) => (
                  <tr key={g.gameSlug} className="border-b border-[rgb(var(--border-rgb)/0.5)]">
                    <td className="py-2.5 font-medium capitalize text-[color:var(--text)]">{g.gameSlug}</td>
                    <td className="py-2.5 text-right tabular-nums text-[color:var(--text-muted)]">
                      {fmt(g.openExposure)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      </div>

      {/* Config validator strip */}
      <Card className="p-6">
        <h2 className="mb-4 text-sm font-semibold uppercase tracking-wider text-[color:var(--text-muted)]">
          Config Validator — Theoretical RTP
        </h2>
        <div className="flex flex-wrap gap-3">
          {configValidator.map((item) => (
            <div
              key={item.gameSlug}
              className="flex items-center gap-2 rounded-xl border border-[color:var(--border)] bg-[rgb(var(--bg-rgb)/0.4)] px-3 py-2"
            >
              <span className="text-sm font-medium capitalize text-[color:var(--text)]">{item.name}</span>
              {configRtpBadge(item.rtp)}
            </div>
          ))}
        </div>
        <p className="mt-3 text-xs text-[color:var(--text-muted)]">
          ✓ green = RTP 80–99% (healthy range). ⚠ amber/red = outside range (review config).
        </p>
      </Card>
    </div>
  );
}
