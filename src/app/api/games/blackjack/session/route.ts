import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';

import { CreditService } from '@/lib/credits';
import { getGameConfig, blackjackConfigSchema } from '@/lib/games/config';
import { mapGameError, BetTooSmallError, BetTooLargeError } from '@/lib/games/response';
import { createGame, handValue } from '@/lib/games/blackjack';
import { startSession } from '@/lib/games/session';
import { prisma } from '@/lib/prisma';
import { requirePlayer } from '@/lib/session-guards';

const bodySchema = z.object({
  bet: z.number().int().positive(),
  idempotencyKey: z.string().min(1).max(128),
});

export async function POST(request: NextRequest) {
  try {
    const guard = await requirePlayer();
    if (guard.response) return guard.response;
    const { user } = guard;

    const config = await getGameConfig('blackjack');
    const bjConfig = blackjackConfigSchema.parse(config.parsedConfig);

    const minBet = bjConfig.minBet ?? config.minBet;
    const maxBet = bjConfig.maxBet ?? config.maxBet;

    const body = await request.json().catch(() => null);
    const parsed = bodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'validation_failed', issues: parsed.error.flatten().fieldErrors },
        { status: 400 },
      );
    }

    const { bet, idempotencyKey } = parsed.data;

    if (bet < minBet) throw new BetTooSmallError(minBet);
    if (bet > maxBet) throw new BetTooLargeError(maxBet);

    // Place initial bet
    const betTx = await CreditService.adjust({
      userId: user.id,
      amount: -bet,
      type: 'BET',
      reason: 'blackjack:bet',
      idempotencyKey: `bj:bet:${idempotencyKey}`,
    });

    if (betTx.duplicate) {
      return NextResponse.json({ error: 'duplicate_request' }, { status: 409 });
    }

    // Create game state — pure CSPRNG shuffle, no pity manipulation
    const sessionId = await startSession('blackjack', user.id, betTx.previousBalance);
    const gameState = createGame(sessionId, bet, bjConfig);

    // Store shoe minus dealt cards but don't expose it
    await prisma.gameSession.update({
      where: { id: sessionId },
      data: { state: gameState as unknown as object },
    });

    // Sanitize state for client (hide remaining shoe, hide dealer hole card)
    const clientState = {
      sessionId,
      playerHands: gameState.playerHands.map((h) => ({
        cards: h.cards,
        bet: h.bet,
        doubled: h.doubled,
        value: handValue(h.cards),
      })),
      dealerVisible: [gameState.dealerHand[0]], // only show first dealer card
      phase: gameState.phase,
      currentHandIndex: gameState.currentHandIndex,
    };

    return NextResponse.json(clientState);
  } catch (err) {
    return mapGameError(err);
  }
}
