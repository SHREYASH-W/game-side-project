import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { LandingClient } from './LandingClient';

export default async function LandingPage() {
  // Keeps the page dynamic so `npm run build` never prerenders DB access.
  const session = await auth();

  // Same read-only select the /api/leaderboard route uses; the route itself
  // requires a player session, so query Prisma directly for anonymous visitors.
  const top3 = await prisma.playerProfile.findMany({
    orderBy: { totalWon: 'desc' },
    take: 3,
    select: {
      userId: true,
      displayName: true,
      avatar: true,
      totalWon: true,
      totalWagered: true,
      gamesPlayed: true,
      user: { select: { username: true } },
    },
  });

  return (
    <LandingClient
      isMember={Boolean(session?.user?.id)}
      top3={top3.map((p) => ({
        username: p.user.username,
        displayName: p.displayName,
        avatar: p.avatar,
        totalWon: p.totalWon,
      }))}
    />
  );
}
