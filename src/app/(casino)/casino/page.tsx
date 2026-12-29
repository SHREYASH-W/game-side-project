import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { GameCard } from './GameCard';

export default async function CasinoLobbyPage() {
  const session = await auth();

  const [games, balance, profile] = await Promise.all([
    prisma.gameConfig.findMany({
      orderBy: { gameSlug: 'asc' },
      select: { gameSlug: true, name: true, isEnabled: true, minBet: true, maxBet: true, entryFee: true, payoutMultiplier: true },
    }),
    session?.user?.id ? prisma.creditBalance.findUnique({ where: { userId: session.user.id } }) : null,
    session?.user?.id ? prisma.playerProfile.findUnique({ where: { userId: session.user.id } }) : null,
  ]);

  const GAME_DESCRIPTIONS: Record<string, string> = {
    roulette:  'Bet on red, black, odd, even, dozens, columns, or single numbers.',
    blackjack: 'Beat the dealer to 21. Hit, stand, double down, or split.',
    slots:     'Spin the reels — match symbols to win. Jackpot available!',
    dice:      'Roll the dice and bet over or under your target.',
    coinflip:  'Call heads or tails and double up. 50/50 odds.',
    poker:     'Multiplayer Texas Hold\'em. Up to 6 players per table.',
  };

  const GAME_ICONS: Record<string, string> = {
    roulette: '🎡', blackjack: '🃏', slots: '🎰', dice: '🎲', coinflip: '🪙', poker: '♠️',
  };

  const enabledCount = games.filter((g) => g.isEnabled).length;

  return (
    <div className="space-y-10">
      {/* ── Hero strip ── */}
      <div className="relative overflow-hidden rounded-3xl border border-gold/15 bg-gradient-to-br from-gold/[0.08] via-transparent to-emerald/[0.04] p-8">
        {/* decorative orb */}
        <div className="pointer-events-none absolute -right-20 -top-20 h-72 w-72 rounded-full bg-gold/8 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-10 left-10 h-48 w-48 rounded-full bg-emerald/5 blur-2xl" />

        <div className="relative">
          <p className="text-xs font-semibold uppercase tracking-[0.4em] text-gold/50">Welcome back</p>
          <h1 className="mt-1 text-4xl font-extrabold tracking-tight text-gradient-gold">
            Casino Lobby
          </h1>
          <p className="mt-2 max-w-md text-sm text-white/40">
            All games run server-side with cryptographic randomness. Win or lose — it&apos;s all fair.
          </p>

          {/* Quick stats */}
          <div className="mt-6 flex flex-wrap gap-6">
            <div>
              <p className="text-2xl font-bold text-gold tabular-nums">
                {(balance?.balance ?? 0).toLocaleString('en-US')}
              </p>
              <p className="text-xs text-white/35 uppercase tracking-widest">Credits</p>
            </div>
            <div className="w-px bg-white/10" />
            <div>
              <p className="text-2xl font-bold text-white tabular-nums">
                {(profile?.gamesPlayed ?? 0).toLocaleString('en-US')}
              </p>
              <p className="text-xs text-white/35 uppercase tracking-widest">Games played</p>
            </div>
            <div className="w-px bg-white/10" />
            <div>
              <p className="text-2xl font-bold text-emerald tabular-nums">
                {(profile?.totalWon ?? 0).toLocaleString('en-US')}
              </p>
              <p className="text-xs text-white/35 uppercase tracking-widest">Total won</p>
            </div>
            <div className="w-px bg-white/10" />
            <div>
              <p className="text-2xl font-bold text-white tabular-nums">{enabledCount}</p>
              <p className="text-xs text-white/35 uppercase tracking-widest">Games live</p>
            </div>
          </div>
        </div>
      </div>

      {/* ── Games grid ── */}
      <div>
        <div className="mb-5 flex items-baseline justify-between">
          <h2 className="text-lg font-bold text-white/80">Choose your game</h2>
          <span className="text-xs text-white/30">{enabledCount} of {games.length} available</span>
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
