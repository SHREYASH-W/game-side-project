import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';

import { CreditService } from '@/lib/credits';
import { getGameConfig, blackjackConfigSchema } from '@/lib/games/config';
import { mapGameError, InvalidStateError } from '@/lib/games/response';
import {
  handValue,
  hit,
  stand,
  double,
  split,
  settle,
  dealerPlayWithConfig,
  type BlackjackState,
} from '@/lib/games/blackjack';
import { finishSession } from '@/lib/games/session';
import { prisma } from '@/lib/prisma';
import { requirePlayer } from '@/lib/session-guards';

const bodySchema = z.object({
  sessionId: z.string().min(1),
  action: z.enum(['hit', 'stand', 'double', 'split']),
  handIndex: z.number().int().nonnegative().optional().default(0),
});

export async function POST(request: NextRequest) {
  try {
    const guard = await requirePlayer();
    if (guard.response) return guard.response;
    const { user } = guard;

    const body = await request.json().catch(() => null);
    const parsed = bodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'validation_failed', issues: parsed.error.flatten().fieldErrors },
        { status: 400 },
      );
    }

    const { sessionId, action, handIndex } = parsed.data;

    const config = await getGameConfig('blackjack');
    const bjConfig = blackjackConfigSchema.parse(config.parsedConfig);

    // Load session with optimistic concurrency check
    const session = await prisma.gameSession.findUnique({ where: { id: sessionId } });

    if (!session) {
      return NextResponse.json({ error: 'session_not_found' }, { status: 404 });
    }
    if (session.userId !== user.id) {
      return NextResponse.json({ error: 'forbidden' }, { status: 403 });
    }
    if (session.endedAt) {
      throw new InvalidStateError('Session has already ended.');
    }

    let gameState = session.state as unknown as BlackjackState;

    if (gameState.phase !== 'player') {
      throw new InvalidStateError(`Cannot perform action in phase '${gameState.phase}'.`);
    }

    // Apply action
    switch (action) {
      case 'hit':
        gameState = hit(gameState, handIndex);
        break;
      case 'stand':
        gameState = stand(gameState, handIndex);
        break;
      case 'double': {
        // Deduct additional bet
        const hand = gameState.playerHands[handIndex];
        if (!hand) throw new InvalidStateError('Invalid hand index.');

        const extraBet = hand.bet; // double the original bet
        await CreditService.adjust({
          userId: user.id,
          amount: -extraBet,
          type: 'BET',
          reason: `blackjack:double`,
          idempotencyKey: `bj:double:${sessionId}:${handIndex}`,
        });

        gameState = double(gameState, handIndex);
        break;
      }
      case 'split': {
        const hand = gameState.playerHands[handIndex];
        if (!hand) throw new InvalidStateError('Invalid hand index.');

        // Deduct extra bet for the new split hand
        const extraBet = hand.bet;
        await CreditService.adjust({
          userId: user.id,
          amount: -extraBet,
          type: 'BET',
          reason: `blackjack:split`,
          idempotencyKey: `bj:split:${sessionId}:${handIndex}`,
        });

        gameState = split(gameState, handIndex);
        break;
      }
    }

    // If game is now done, run dealer and settle
    if (gameState.phase === 'done') {
      const finalState = dealerPlayWithConfig(gameState, bjConfig);
      gameState = finalState;

      const settlement = settle(finalState, bjConfig);

      // Pay out winning hands
      let finalBalance = 0;
      for (const handResult of settlement.hands) {
        if (handResult.payout > 0) {
          const payTx = await CreditService.adjust({
            userId: user.id,
            amount: handResult.payout,
            type: handResult.outcome === 'push' ? 'WIN' : 'WIN',
            reason: `blackjack:${handResult.outcome}:hand${handResult.handIndex}`,
            idempotencyKey: `bj:payout:${sessionId}:${handResult.handIndex}`,
          });
          finalBalance = payTx.newBalance;
        }
      }

      // If no payout was issued, get current balance
      if (finalBalance === 0) {
        const bal = await prisma.creditBalance.findUnique({ where: { userId: user.id } });
        finalBalance = bal?.balance ?? 0;
      }

      await prisma.gameSession.update({
        where: { id: sessionId },
        data: { state: gameState as unknown as object },
      });

      await finishSession(sessionId, settlement.hands.map((h) => h.outcome).join(','), finalBalance);

      return NextResponse.json({
        phase: 'done',
        playerHands: finalState.playerHands.map((h, i) => ({
          cards: h.cards,
          bet: h.bet,
          doubled: h.doubled,
          value: handValue(h.cards),
          outcome: settlement.hands[i]?.outcome,
          payout: settlement.hands[i]?.payout ?? 0,
        })),
        dealerHand: finalState.dealerHand,
        dealerValue: handValue(finalState.dealerHand),
        settlement: settlement.hands,
        totalPayout: settlement.totalPayout,
        newBalance: finalBalance,
      });
    }

    // Game still in progress — persist state
    await prisma.gameSession.update({
      where: { id: sessionId },
      data: { state: gameState as unknown as object },
    });

    return NextResponse.json({
      phase: gameState.phase,
      currentHandIndex: gameState.currentHandIndex,
      playerHands: gameState.playerHands.map((h) => ({
        cards: h.cards,
        bet: h.bet,
        doubled: h.doubled,
        value: handValue(h.cards),
      })),
      dealerVisible: [gameState.dealerHand[0]],
    });
  } catch (err) {
    return mapGameError(err);
  }
}
