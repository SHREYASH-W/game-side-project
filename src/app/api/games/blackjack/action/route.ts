import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';

import { CreditService } from '@/lib/credits';
import { getGameConfig, blackjackConfigSchema } from '@/lib/games/config';
import { mapGameError, InvalidStateError, betGateError } from '@/lib/games/response';
import {
  handValue,
  hit,
  stand,
  double,
  split,
  canSplitHand,
  isBust,
  computeBlackjackPotentialPayout,
  type BlackjackState,
} from '@/lib/games/blackjack';
import {
  finalizeBlackjackHand,
  getUserBalance,
  serializeBlackjackHands,
} from '@/lib/games/blackjack-server';
import { prisma } from '@/lib/prisma';
import { RiskEngine } from '@/lib/risk';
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

    const hand = gameState.playerHands[handIndex];
    if (!hand) throw new InvalidStateError('Invalid hand index.');
    if (handIndex !== gameState.currentHandIndex) {
      throw new InvalidStateError('That hand is not currently active.');
    }
    if (hand.settled || isBust(hand.cards)) {
      throw new InvalidStateError('That hand is already complete.');
    }

    let balanceAfterAction: number | null = null;

    // Apply action. Validate and calculate double/split before charging so an
    // invalid action can never take credits from the player.
    switch (action) {
      case 'hit':
        if (handValue(hand.cards) >= 21) {
          throw new InvalidStateError('Cannot hit a hand worth 21 or more.');
        }
        gameState = hit(gameState, handIndex);
        break;
      case 'stand':
        gameState = stand(gameState, handIndex);
        break;
      case 'double': {
        if (hand.cards.length !== 2) {
          throw new InvalidStateError('You can double only on your first two cards.');
        }
        const nextState = double(gameState, handIndex);
        const extraBet = hand.bet;
        const doubleRisk = await RiskEngine.checkBetAllowed(
          user.id,
          'blackjack',
          extraBet,
          config,
          computeBlackjackPotentialPayout(extraBet, bjConfig.blackjackPayout),
        );
        if (!doubleRisk.allowed) throw betGateError(doubleRisk);

        const doubleTx = await CreditService.adjust({
          userId: user.id,
          amount: -extraBet,
          type: 'BET',
          reason: `blackjack:double`,
          idempotencyKey: `bj:double:${sessionId}:${handIndex}`,
        });
        if (doubleTx.duplicate) {
          throw new InvalidStateError('That double has already been applied.');
        }
        balanceAfterAction = doubleTx.newBalance;
        gameState = nextState;
        break;
      }
      case 'split': {
        if (!canSplitHand(hand)) {
          throw new InvalidStateError('You can split only a two-card hand with matching value.');
        }
        const nextState = split(gameState, handIndex);
        const extraBet = hand.bet;
        const splitRisk = await RiskEngine.checkBetAllowed(
          user.id,
          'blackjack',
          extraBet,
          config,
          computeBlackjackPotentialPayout(extraBet, bjConfig.blackjackPayout),
        );
        if (!splitRisk.allowed) throw betGateError(splitRisk);

        const splitTx = await CreditService.adjust({
          userId: user.id,
          amount: -extraBet,
          type: 'BET',
          reason: `blackjack:split`,
          idempotencyKey: `bj:split:${sessionId}:${handIndex}`,
        });
        if (splitTx.duplicate) {
          throw new InvalidStateError('That split has already been applied.');
        }
        balanceAfterAction = splitTx.newBalance;
        gameState = nextState;
        break;
      }
    }

    // Keep the session's Bet row in step with double/split stakes, priced at
    // the worst-case blackjack return so open-session exposure stays
    // payout-denominated.
    const totalStaked = gameState.playerHands.reduce((sum, h) => sum + h.bet, 0);
    await prisma.bet.updateMany({
      where: { sessionId, userId: user.id },
      data: {
        amount: totalStaked,
        betData: {
          bet: totalStaked,
          potentialPayout: computeBlackjackPotentialPayout(totalStaked, bjConfig.blackjackPayout),
        } as object,
      },
    });

    // If game is now done, settle using pure card outcomes
    if (gameState.phase === 'done') {
      const finalized = await finalizeBlackjackHand({
        sessionId,
        userId: user.id,
        state: gameState,
        config: bjConfig,
      });

      return NextResponse.json({
        phase: 'done',
        playerHands: serializeBlackjackHands(gameState, finalized.settlement),
        dealerHand: gameState.dealerHand,
        dealerValue: handValue(gameState.dealerHand),
        settlement: finalized.settlement.hands,
        totalPayout: finalized.totalPayout,
        newBalance: finalized.balance,
        balance: finalized.balance,
      });
    }

    // Game still in progress — persist state
    await prisma.gameSession.update({
      where: { id: sessionId },
      data: { state: gameState as unknown as object },
    });

    const balance = balanceAfterAction ?? (await getUserBalance(user.id));

    return NextResponse.json({
      phase: gameState.phase,
      currentHandIndex: gameState.currentHandIndex,
      playerHands: serializeBlackjackHands(gameState),
      dealerVisible: [gameState.dealerHand[0]],
      balance,
    });
  } catch (err) {
    return mapGameError(err);
  }
}
