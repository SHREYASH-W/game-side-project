import { redirect } from 'next/navigation';

import { auth } from '@/lib/auth';
import { horseRacingConfigSchema } from '@/lib/games/config';
import { prisma } from '@/lib/prisma';
import { HorseRacingClient } from './HorseRacingClient';

export default async function HorseRacingPage() {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) redirect('/login');

  const [balance, game] = await Promise.all([
    prisma.creditBalance.findUnique({ where: { userId }, select: { balance: true } }),
    prisma.gameConfig.findUnique({ where: { gameSlug: 'horse-racing' } }),
  ]);
  const config = horseRacingConfigSchema.parse(game?.customConfig ?? {});

  return (
    <HorseRacingClient
      initialBalance={balance?.balance ?? 0}
      minBet={game?.minBet ?? 10}
      maxBet={game?.maxBet ?? 1000}
      bettingSeconds={config.bettingSeconds}
      raceSeconds={config.raceSeconds}
    />
  );
}
