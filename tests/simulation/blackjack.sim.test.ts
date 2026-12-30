import { describe, it, expect, beforeAll } from 'vitest';

import {
  buildShoe,
  cardValue,
  handValue,
  hit,
  stand,
  double,
  split,
  settle,
  isBust,
  isNaturalBlackjack,
  type BlackjackState,
  type Card,
} from '@/lib/games/blackjack';
import { blackjackConfigSchema } from '@/lib/games/config';
import { HouseEdgeEngine } from '@/lib/games/engine';

const ROUNDS = 200_000;
const BET = 100;

const CONFIG = blackjackConfigSchema.parse({});
const THEORETICAL_RTP = HouseEdgeEngine.blackjack.theoreticalRTP({
  deckCount: CONFIG.deckCount,
  dealerStandsOn: CONFIG.dealerStandsOn,
  blackjackPayout: CONFIG.blackjackPayout,
});

// ---------------------------------------------------------------------------
// Shoe management — one shared, penetration-cut shoe like a real table
// ---------------------------------------------------------------------------

let shoe: Card[] = [];

/**
 * Refills the shared shoe in place (same array identity) so every state
 * created during a hand keeps popping from a non-exhausted shoe.
 */
function ensureShoe(): void {
  if (shoe.length < 60) shoe.push(...buildShoe(CONFIG.deckCount));
}

function draw(): Card {
  ensureShoe();
  return shoe.pop()!;
}

// ---------------------------------------------------------------------------
// Basic-strategy player (the strongest realistic opponent)
// ---------------------------------------------------------------------------

function hardTotal(cards: Card[]): number {
  return cards.reduce((sum, card) => sum + (card.rank === 'A' ? 1 : cardValue(card)), 0);
}

/** Soft when an ace is still counted as 11 (handValue ≠ hard total). */
function isSoft(cards: Card[]): boolean {
  return handValue(cards) !== hardTotal(cards);
}

function decideAction(cards: Card[], dealerUp: number): 'hit' | 'stand' | 'double' {
  const total = handValue(cards);

  if (!isSoft(cards)) {
    if (total >= 17) return 'stand';
    if (total >= 13) return dealerUp >= 2 && dealerUp <= 6 ? 'stand' : 'hit';
    if (total === 12) return dealerUp >= 4 && dealerUp <= 6 ? 'stand' : 'hit';
    if (total === 11) return 'double';
    if (total === 10) return dealerUp <= 9 ? 'double' : 'hit';
    if (total === 9) return dealerUp >= 3 && dealerUp <= 6 ? 'double' : 'hit';
    return 'hit';
  }

  if (total >= 19) return 'stand';
  if (total === 18) return dealerUp >= 2 && dealerUp <= 8 ? 'stand' : 'hit';
  return 'hit';
}

function shouldSplit(cards: Card[]): boolean {
  if (cards.length !== 2) return false;
  const value = cardValue(cards[0]);
  // Split only aces and eights, once per hand (the engine enforces the once).
  return cards[0].rank === cards[1].rank && (value === 11 || value === 8);
}

function playHand(): { staked: number; payout: number } {
  const playerCards = [draw(), draw()];
  const dealerHand = [draw(), draw()];
  ensureShoe();

  let state: BlackjackState = {
    shoe,
    playerHands: [
      { cards: playerCards, bet: BET, doubled: false, settled: false, payout: 0 },
    ],
    dealerHand,
    phase: 'player',
    sessionId: 'sim',
    currentHandIndex: 0,
  };

  if (!isNaturalBlackjack(playerCards)) {
    let index = 0;
    while (index < state.playerHands.length) {
      if (state.phase !== 'player') break;

      const hand = state.playerHands[index];
      if (hand.settled || isBust(hand.cards)) {
        index++;
        continue;
      }

      if (hand.splitFrom === undefined && shouldSplit(hand.cards)) {
        state = split(state, index);
        continue; // replay the first half of the new split pair
      }

      const action = decideAction(hand.cards, cardValue(dealerHand[0]));
      if (action === 'double' && hand.cards.length === 2) {
        state = double(state, index);
        index++;
        continue;
      }
      if (action === 'hit') {
        state = hit(state, index);
        if (isBust(state.playerHands[index].cards)) index++;
        continue;
      }
      state = stand(state, index);
      index++;
    }
  }

  const result = settle(state, CONFIG);
  const staked = state.playerHands.reduce((sum, hand) => sum + hand.bet, 0);
  return { staked, payout: result.totalPayout };
}

describe('Blackjack simulation — basic strategy, 6 decks, S17, 3:2 naturals (200,000 hands)', () => {
  let actualRTP = 0;

  beforeAll(() => {
    let totalStaked = 0;
    let totalPayout = 0;

    for (let i = 0; i < ROUNDS; i++) {
      const hand = playHand();
      totalStaked += hand.staked;
      totalPayout += hand.payout;
    }

    actualRTP = totalPayout / totalStaked;
  }, 600_000);

  it('theoretical RTP from the engine is ≈ 99.5%', () => {
    expect(THEORETICAL_RTP).toBeGreaterThan(0.99);
    expect(THEORETICAL_RTP).toBeLessThan(0.999);
  });

  it('actual RTP is within 1.5 percentage points of theoretical', () => {
    expect(actualRTP).toBeGreaterThan(THEORETICAL_RTP - 0.015);
    expect(actualRTP).toBeLessThan(THEORETICAL_RTP + 0.015);
  });

  it('realized house edge is positive and inside the 0.5%–2% target band', () => {
    const houseEdge = 1 - actualRTP;
    expect(houseEdge).toBeGreaterThan(0.005);
    expect(houseEdge).toBeLessThan(0.02);
  });
});
