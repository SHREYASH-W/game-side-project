import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { GameCard } from './GameCard';

export default async function CasinoLobbyPage() {
  const session = await auth();

  const [games, balance] = await Promise.all([
    prisma.gameConfig.findMany({
      orderBy: { gameSlug: 'asc' },
      select: {
        gameSlug: true,
        name: true,
        isEnabled: true,
        minBet: true,
        maxBet: true,
        entryFee: true,
        payoutMultiplier: true,
      },
    }),
    session?.user?.id
      ? prisma.creditBalance.findUnique({ where: { userId: session.user.id } })
      : null,
  ]);

  const GAME_DESCRIPTIONS: Record<string, string> = {
    roulette: 'Bet on red, black, odd, even, dozens, columns, or single numbers.',
    blackjack: 'Beat the dealer with cards closest to 21. Hit, stand, double, or split.',
    slots: 'Spin the reels and match symbols to win. Jackpot available!',
    dice: 'Roll the dice and bet over or under your target number.',
    coinflip: 'Simple 50/50 — call heads or tails and double up.',
  };

  const GAME_ICONS: Record<string, string> = {
    roulette: '🎡',
    blackjack: '🃏',
    slots: '🎰',
    dice: '🎲',
    coinflip: '🪙',
  };

  return (
    <div>
      <div className="mb-8">
        <h1 className="text-4xl font-bold tracking-widest text-gold">CASINO LOBBY</h1>
        <p className="mt-2 text-white/50">Choose your game and place your bets.</p>
      </div>

      <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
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
  );
}
