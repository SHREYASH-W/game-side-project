import { redirect } from 'next/navigation';

import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { formatDate, formatDateTime } from '@/lib/format';
import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';
import { Stat } from '@/components/ui/Stat';
import { BarChart3, Coins, Dices, Trophy } from '@/components/ui/Icons';
import ProfileEditor from './ProfileEditor';

const STATUS_BADGE: Record<string, 'success' | 'warning' | 'danger' | 'info'> = {
  APPROVED: 'success',
  PENDING: 'warning',
  REJECTED: 'danger',
  SUSPENDED: 'danger',
  BANNED: 'danger',
};

export default async function ProfilePage() {
  const session = await auth();
  if (!session?.user?.id) redirect('/login');
  const userId = session.user.id;

  const [user, profile, balance, winningBets, totalBets, recentBets] = await Promise.all([
    prisma.user.findUnique({
      where: { id: userId },
      select: { username: true, email: true, role: true, status: true, createdAt: true },
    }),
    prisma.playerProfile.findUnique({ where: { userId } }),
    prisma.creditBalance.findUnique({ where: { userId } }),
    prisma.bet.count({ where: { userId, payout: { gt: 0 } } }),
    prisma.bet.count({ where: { userId } }),
    prisma.bet.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 10,
      select: { createdAt: true, amount: true, payout: true, session: { select: { gameSlug: true } } },
    }),
  ]);

  if (!user) redirect('/login');

  const displayName = profile?.displayName || user.username;
  const winRate = totalBets > 0 ? `${((winningBets / totalBets) * 100).toFixed(1)}%` : '—';

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      {/* Hero */}
      <Card className="p-6">
        <div className="flex flex-wrap items-center gap-6">
          {profile?.avatar ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={profile.avatar}
              alt={displayName}
              className="h-20 w-20 rounded-full border-2 border-[rgb(var(--accent-rgb)/0.5)] object-cover"
            />
          ) : (
            <div className="flex h-20 w-20 items-center justify-center rounded-full border-2 border-[rgb(var(--accent-rgb)/0.5)] bg-[rgb(var(--accent-rgb)/0.15)] text-2xl font-bold text-[color:var(--accent)]">
              {displayName.slice(0, 1).toUpperCase()}
            </div>
          )}
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold uppercase tracking-[0.3em] text-[color:var(--text-muted)]">
              Member profile
            </p>
            <h1 className="mt-1 truncate text-3xl font-extrabold text-[color:var(--text)]">
              {displayName}
            </h1>
            <p className="mt-1 text-sm text-[color:var(--text-muted)]">{user.email}</p>
            <p className="text-xs text-[rgb(var(--text-muted-rgb)/0.8)]">
              Member since {formatDate(user.createdAt)}
            </p>
          </div>
          <div className="flex flex-col items-end gap-2">
            <Badge variant={STATUS_BADGE[user.status] ?? 'info'}>{user.status}</Badge>
            <Badge variant="info">{user.role}</Badge>
          </div>
        </div>
      </Card>

      {/* Stats */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat
          icon={<Coins size={18} />}
          label="Balance"
          value={(balance?.balance ?? 0).toLocaleString('en-US')}
        />
        <Stat
          icon={<Dices size={18} />}
          label="Games Played"
          value={(profile?.gamesPlayed ?? 0).toLocaleString('en-US')}
        />
        <Stat
          icon={<Trophy size={18} />}
          label="Total Won"
          value={(profile?.totalWon ?? 0).toLocaleString('en-US')}
        />
        <Stat icon={<BarChart3 size={18} />} label="Win Rate" value={winRate} />
      </div>

      {/* Recent game history */}
      <div>
        <h2 className="mb-4 text-lg font-bold text-[color:var(--text)]">Recent Games</h2>
        {recentBets.length === 0 ? (
          <Card className="p-6">
            <p className="text-sm text-[color:var(--text-muted)]">
              No games played yet — your history will appear here.
            </p>
          </Card>
        ) : (
          <div className="space-y-3">
            {recentBets.map((bet, index) => (
              <Card
                key={`${bet.createdAt.toISOString()}-${index}`}
                className="flex flex-wrap items-center justify-between gap-3 p-4"
              >
                <div className="flex flex-wrap items-center gap-3">
                  <Badge variant="gold">{bet.session.gameSlug}</Badge>
                  <span className="text-xs text-[color:var(--text-muted)]">
                    {formatDateTime(bet.createdAt)}
                  </span>
                </div>
                <div className="flex items-center gap-4">
                  <span className="text-xs uppercase tracking-wider text-[rgb(var(--text-muted-rgb)/0.8)]">
                    Bet {bet.amount.toLocaleString('en-US')}
                  </span>
                  <span
                    className={`font-bold tabular-nums ${
                      bet.payout > 0 ? 'text-success' : 'text-danger'
                    }`}
                  >
                    {bet.payout > 0
                      ? `+${bet.payout.toLocaleString('en-US')}`
                      : `−${bet.amount.toLocaleString('en-US')}`}
                  </span>
                </div>
              </Card>
            ))}
          </div>
        )}
      </div>

      {/* Editor */}
      <ProfileEditor
        username={user.username}
        initialDisplayName={profile?.displayName ?? ''}
        initialAvatar={profile?.avatar ?? ''}
      />
    </div>
  );
}
