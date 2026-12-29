import { prisma } from '@/lib/prisma';

export async function startSession(
  slug: string,
  userId: string,
  initialBalance: number,
  state?: unknown,
): Promise<string> {
  const session = await prisma.gameSession.create({
    data: {
      userId,
      gameSlug: slug,
      initialBalance,
      state: state ? (state as object) : undefined,
    },
  });

  return session.id;
}

export async function finishSession(
  sessionId: string,
  outcome: string,
  finalBalance: number,
): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await tx.gameSession.update({
      where: { id: sessionId },
      data: {
        endedAt: new Date(),
        finalBalance,
        outcome,
      },
    });

    // Increment gamesPlayed on the player profile
    const session = await tx.gameSession.findUnique({
      where: { id: sessionId },
      select: { userId: true },
    });

    if (session) {
      await tx.playerProfile.update({
        where: { userId: session.userId },
        data: { gamesPlayed: { increment: 1 } },
      });
    }
  });
}

export async function updateSessionState(
  sessionId: string,
  state: unknown,
): Promise<void> {
  await prisma.gameSession.update({
    where: { id: sessionId },
    data: { state: state as object },
  });
}
