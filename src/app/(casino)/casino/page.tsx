import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { Stat } from '@/components/ui/Stat';
import { Coins, TrendingUp, Dices, Zap } from '@/components/ui/Icons';
import { GameCard } from './GameCard';

export default async function CasinoLobbyPage() {
  const session = await auth();

  const [games, balance, profile, user] = await Promise.all([
    prisma.gameConfig.findMany({
      orderBy: { gameSlug: 'asc' },
      select: { gameSlug: true, name: true, isEnabled: true, minBet: true, maxBet: true, entryFee: true, payoutMultiplier: true },
    }),
    session?.user?.id ? prisma.creditBalance.findUnique({ where: { userId: session.user.id } }) : null,
    session?.user?.id ? prisma.playerProfile.findUnique({ where: { userId: session.user.id } }) : null,
    session?.user?.id ? prisma.user.findUnique({ where: { id: session.user.id }, select: { username: true } }) : null,
  ]);

  const GAME_DESCRIPTIONS: Record<string, string> = {
    roulette:  'Bet on red, black, odd, even, dozens, columns, or single numbers.',
    blackjack: 'Beat the dealer to 21. Hit, stand, double down, or split.',
    slots:     'Spin the reels — match symbols to win. Jackpot available!',
    dice:      'Roll the dice and bet over or under your target.',
    coinflip:  'Call heads or tails and double up. 50/50 odds.',
    poker:     'Multiplayer Texas Hold\'em. Up to 6 players per table.',
    'horse-racing': 'Back your pick across win, place, show, and exacta pools on a provably fair race.',
    prediction: 'Trade fully collateralized positions on verifiable Parlamentum events.',
    crash: 'Ride the rising multiplier and cash out before the plane comes down.',
  };

  const GAME_ICONS: Record<string, string> = {
    roulette: '🎡', blackjack: '🃏', slots: '🎰', dice: '🎲', coinflip: '🪙', poker: '♠️',
    'horse-racing': '🏇', prediction: '📈', crash: '✈️',
  };

  const enabledCount = games.filter((g) => g.isEnabled).length;
  const username = user?.username ?? 'Player';

  return (
    <div className="space-y-10">
      {/* ── Hero strip ── */}
      <div className="bokeh-overlay relative overflow-hidden rounded-3xl border border-[rgb(var(--accent-rgb)/0.25)] bg-gradient-to-br from-[rgb(var(--accent-rgb)/0.1)] via-transparent to-[rgb(var(--accent-secondary-rgb)/0.06)] p-5 sm:p-8">
        {/* decorative orbs */}
        <div className="pointer-events-none absolute -right-20 -top-20 h-72 w-72 rounded-full bg-[rgb(var(--accent-rgb)/0.1)] blur-3xl" />
        <div className="pointer-events-none absolute -bottom-10 left-10 h-48 w-48 rounded-full bg-[rgb(var(--accent-secondary-rgb)/0.08)] blur-2xl" />

        <div className="relative">
          <p className="text-xs font-semibold uppercase tracking-[0.4em] text-[color:var(--text-muted)]">
            Welcome back, {username}
          </p>
          <h1 className="mt-1 text-3xl font-extrabold tracking-tight text-gradient-gold sm:text-4xl">
            Casino Lobby
          </h1>
          <p className="mt-2 max-w-md text-sm text-[color:var(--text-muted)]">
            All games run server-side with cryptographic randomness. Win or lose — it&apos;s all fair.
          </p>
        </div>
      </div>

      {/* ── Player stats ── */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <Stat icon={<Coins size={18} />} label="Gold balance" value={(balance?.balance ?? 0).toLocaleString('en-US')} />
        <Stat icon={<Dices size={18} />} label="Games played" value={(profile?.gamesPlayed ?? 0).toLocaleString('en-US')} />
        <Stat icon={<TrendingUp size={18} />} label="Total won" value={(profile?.totalWon ?? 0).toLocaleString('en-US')} />
        <Stat icon={<Zap size={18} />} label="Games live" value={enabledCount} />
      </div>

      {/* ── Games grid ── */}
      <div>
        <div className="mb-5 flex items-baseline justify-between">
          <h2 className="text-lg font-bold text-[color:var(--text)]">Choose your game</h2>
          <span className="text-xs text-[color:var(--text-muted)]">{enabledCount} of {games.length} available</span>
        </div>

        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {games.map((game) => (
            <GameCard
              key={game.gameSlug}
              gameSlug={game.gameSlug}
              name={game.name}
              isEnabled={game.isEnabled}
              minBet={game.minBet}
              maxBet={game.maxBet}
              description={GAME_DESCRIPTIONS[game.gameSlug] ?? 'Play this game'}
              icon={GAME_ICONS[game.gameSlug] ?? '🎮'}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
