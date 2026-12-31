import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';

import { CreditService } from '@/lib/credits';
import { getGameConfig, blackjackConfigSchema } from '@/lib/games/config';
import { mapGameError, BetTooSmallError, BetTooLargeError, betGateError } from '@/lib/games/response';
import { createGame, handValue, computeBlackjackPotentialPayout } from '@/lib/games/blackjack';
import {
  finalizeBlackjackHand,
  serializeBlackjackHands,
} from '@/lib/games/blackjack-server';
import { startSession } from '@/lib/games/session';
import { prisma } from '@/lib/prisma';
import { RiskEngine } from '@/lib/risk';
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

    // Worst-case return for the initial hand (blackjack pays stake A- (1 + payout)).
    const riskCheck = await RiskEngine.checkBetAllowed(
      user.id,
      'blackjack',
      bet,
      config,
      computeBlackjackPotentialPayout(bet, bjConfig.blackjackPayout),
    );
    if (!riskCheck.allowed) throw betGateError(riskCheck);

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

    // Store the full state (including the shoe) server-side.
    await prisma.gameSession.update({
      where: { id: sessionId },
      data: { state: gameState as unknown as object },
    });

    // Record the wager so the risk engine counts this open session's
    // worst-case payout as outstanding exposure until the hand settles.
    await prisma.bet.create({
      data: {
        sessionId,
        userId: user.id,
        amount: bet,
        betData: {
          bet,
          potentialPayout: computeBlackjackPotentialPayout(bet, bjConfig.blackjackPayout),
        } as object,
        idempotencyKey: `bj:bet:${idempotencyKey}`,
      },
    });

    // Natural blackjack (player and/or dealer) ends the hand immediately.
    if (gameState.phase === 'done') {
      const finalized = await finalizeBlackjackHand({
        sessionId,
        userId: user.id,
        state: gameState,
        config: bjConfig,
      });
      return NextResponse.json({
        sessionId,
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

    return NextResponse.json({
      sessionId,
      playerHands: serializeBlackjackHands(gameState),
      dealerVisible: [gameState.dealerHand[0]], // only show first dealer card
      phase: gameState.phase,
      currentHandIndex: gameState.currentHandIndex,
      balance: betTx.newBalance,
    });
  } catch (err) {
    return mapGameError(err);
  }
}
