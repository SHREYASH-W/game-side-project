import { CreditService } from '@/lib/credits';
import { prisma } from '@/lib/prisma';

import {
  canSplitHand,
  handValue,
  settle,
  type BlackjackState,
  type SettlementResult,
} from './blackjack';
import type { BlackjackConfig } from './config';
import { finishSession } from './session';

export function serializeBlackjackHands(
  state: BlackjackState,
  settlement?: SettlementResult,
) {
  return state.playerHands.map((hand, index) => ({
    cards: hand.cards,
    bet: hand.bet,
    doubled: hand.doubled,
    value: handValue(hand.cards),
    canSplit: canSplitHand(hand),
    settled: hand.settled,
    ...(settlement
      ? {
          outcome: settlement.hands[index]?.outcome,
          payout: settlement.hands[index]?.payout ?? 0,
        }
      : {}),
  }));
}

export async function getUserBalance(userId: string): Promise<number> {
  const row = await prisma.creditBalance.findUnique({
    where: { userId },
    select: { balance: true },
  });
  return row?.balance ?? 0;
}

/**
 * Pays out and closes a finished blackjack hand. All credit movements use
 * deterministic idempotency keys, so a retried request can never double-pay.
 */
export async function finalizeBlackjackHand(input: {
  sessionId: string;
  userId: string;
  state: BlackjackState;
  config: BlackjackConfig;
}): Promise<{ settlement: SettlementResult; totalPayout: number; balance: number }> {
  const { sessionId, userId, state, config } = input;
  const settlement = settle(state, config);

  for (const handResult of settlement.hands) {
    if (handResult.payout <= 0) continue;
    await CreditService.adjust({
      userId,
      amount: handResult.payout,
      type: 'WIN',
      reason: `blackjack:${handResult.outcome}:hand${handResult.handIndex}`,
      idempotencyKey: `bj:payout:${sessionId}:${handResult.handIndex}`,
    });
  }

  // Close the wager record with the realized payout.
  await prisma.bet.updateMany({
    where: { sessionId, userId },
    data: {
      payout: settlement.totalPayout,
      outcome: { hands: settlement.hands } as object,
    },
  });

  // Persist the finished hand before closing the session so a reload sees the
  // final dealer hand and outcomes.
  await prisma.gameSession.update({
    where: { id: sessionId },
    data: { state: state as unknown as object },
  });

  const balance = await getUserBalance(userId);
  await finishSession(
    sessionId,
    settlement.hands.map((hand) => hand.outcome).join(','),
    balance,
  );

  return { settlement, totalPayout: settlement.totalPayout, balance };
}
