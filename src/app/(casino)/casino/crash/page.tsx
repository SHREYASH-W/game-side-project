import { redirect } from 'next/navigation';

import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { FlightlineClient } from './FlightlineClient';

export default async function FlightlinePage() {
  const session = await auth();
  const userId = session?.user?.id;
  if (!userId) redirect('/login');

  const [balance, game] = await Promise.all([
    prisma.creditBalance.findUnique({ where: { userId }, select: { balance: true } }),
    prisma.gameConfig.findUnique({ where: { gameSlug: 'crash' } }),
  ]);

  return (
    <FlightlineClient
      initialBalance={balance?.balance ?? 0}
      minBet={game?.minBet ?? 1}
      maxBet={game?.maxBet ?? 1000}
    />
  );
}
