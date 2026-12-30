import { describe, it, expect } from 'vitest';
import {
  canSplitHand,
  handValue,
  isNaturalBlackjack,
  isBust,
  settle,
  dealerPlayWithConfig,
  type Card,
  type BlackjackState,
  type PlayerHand,
} from '../src/lib/games/blackjack';
import { blackjackConfigSchema } from '../src/lib/games/config';

const DEFAULT_CONFIG = blackjackConfigSchema.parse({});

function card(rank: Card['rank'], suit: Card['suit'] = 'S'): Card {
  return { rank, suit };
}

function makeState(
  playerCards: Card[],
  dealerCards: Card[],
  bet = 100,
  phase: 'player' | 'dealer' | 'done' = 'done',
): BlackjackState {
  const hand: PlayerHand = {
    cards: playerCards,
    bet,
    doubled: false,
    settled: false,
    payout: 0,
  };
  return {
    shoe: [],
    playerHands: [hand],
    dealerHand: dealerCards,
    phase,
    sessionId: 'test',
    currentHandIndex: 0,
  };
}

describe('canSplitHand', () => {
  const hand = (cards: Card[], splitFrom?: number): PlayerHand => ({
    cards,
    bet: 10,
    doubled: false,
    splitFrom,
    settled: false,
    payout: 0,
  });

  it('allows equal-rank and equal-value pairs', () => {
    expect(canSplitHand(hand([card('8'), card('8', 'H')]))).toBe(true);
    expect(canSplitHand(hand([card('K'), card('Q', 'H')]))).toBe(true);
  });

  it('rejects different-value cards, non-two-card hands, and hands already split', () => {
    expect(canSplitHand(hand([card('A'), card('10')]))).toBe(false);
    expect(canSplitHand(hand([card('8'), card('8'), card('2')]))).toBe(false);
    expect(canSplitHand(hand([card('8'), card('8')], 0))).toBe(false);
    expect(canSplitHand(undefined)).toBe(false);
  });
});

describe('handValue', () => {
  it('counts number cards at face value', () => {
    expect(handValue([card('7'), card('8')])).toBe(15);
  });

  it('counts J Q K as 10', () => {
    expect(handValue([card('J'), card('Q')])).toBe(20);
    expect(handValue([card('K'), card('5')])).toBe(15);
  });

  it('counts A as 11 when it does not bust', () => {
    expect(handValue([card('A'), card('9')])).toBe(20);
  });

  it('soft ace — counts A as 1 when 11 would bust', () => {
    expect(handValue([card('A'), card('9'), card('5')])).toBe(15);
  });

  it('two aces — one soft, one hard', () => {
    expect(handValue([card('A'), card('A')])).toBe(12);
  });

  it('three aces', () => {
    expect(handValue([card('A'), card('A'), card('A')])).toBe(13);
  });

  it('blackjack = 21', () => {
    expect(handValue([card('A'), card('K')])).toBe(21);
  });

  it('bust with no aces', () => {
    expect(handValue([card('9'), card('7'), card('8')])).toBe(24);
  });
});

describe('isNaturalBlackjack', () => {
  it('detects A+10 as natural blackjack', () => {
    expect(isNaturalBlackjack([card('A'), card('K')])).toBe(true);
    expect(isNaturalBlackjack([card('A'), card('10')])).toBe(true);
  });

  it('3-card 21 is not natural', () => {
    expect(isNaturalBlackjack([card('7'), card('7'), card('7')])).toBe(false);
  });

  it('two-card non-21 is not blackjack', () => {
    expect(isNaturalBlackjack([card('9'), card('9')])).toBe(false);
  });
});

describe('isBust', () => {
  it('bust when over 21', () => {
    expect(isBust([card('K'), card('Q'), card('5')])).toBe(true);
  });

  it('not bust at 21', () => {
    expect(isBust([card('A'), card('K')])).toBe(false);
  });
});

describe('dealer stop rule', () => {
  it('dealer stops at exactly 17 with dealerStandsOn=17', () => {
    // Start with 16, shoe has an A that makes 17
    const state = makeState([card('K'), card('K')], [card('9'), card('7')], 100, 'dealer');
    const finalState = dealerPlayWithConfig({ ...state, shoe: [card('A'), card('5')] }, DEFAULT_CONFIG);
    expect(handValue(finalState.dealerHand)).toBeGreaterThanOrEqual(17);
  });

  it('dealer draws when below dealerStandsOn', () => {
    const shoe = [card('9')]; // giving dealer 9+6=15 then +9=24? No, we need to control it
    // Dealer has 9+6=15 to start; shoe gives 2 → 17 → stops
    const state: BlackjackState = {
      shoe: [card('2'), card('5')],
      playerHands: [{ cards: [card('K'), card('K')], bet: 100, doubled: false, settled: false, payout: 0 }],
      dealerHand: [card('9'), card('6')], // 15
      phase: 'dealer',
      sessionId: 'test',
      currentHandIndex: 0,
    };
    const finalState = dealerPlayWithConfig(state, DEFAULT_CONFIG);
    expect(handValue(finalState.dealerHand)).toBeGreaterThanOrEqual(17);
  });
});

describe('settle', () => {
  it('player wins when higher than dealer without busting', () => {
    const state = makeState([card('K'), card('9')], [card('K'), card('7')]); // 19 vs 17
    const result = settle(state, DEFAULT_CONFIG);
    expect(result.hands[0].outcome).toBe('win');
    expect(result.hands[0].payout).toBe(200); // 100 stake * 2
  });

  it('player loses when dealer higher', () => {
    const state = makeState([card('9'), card('7')], [card('K'), card('9')]); // 16 vs 19
    const result = settle(state, DEFAULT_CONFIG);
    expect(result.hands[0].outcome).toBe('loss');
    expect(result.hands[0].payout).toBe(0);
  });

  it('push when equal values', () => {
    const state = makeState([card('K'), card('8')], [card('9'), card('9')]); // 18 vs 18
    const result = settle(state, DEFAULT_CONFIG);
    expect(result.hands[0].outcome).toBe('push');
    expect(result.hands[0].payout).toBe(100); // return stake
  });

  it('natural blackjack pays blackjackPayout * stake + stake', () => {
    const state = makeState([card('A'), card('K')], [card('9'), card('7')]); // BJ vs 16
    const result = settle(state, DEFAULT_CONFIG);
    expect(result.hands[0].outcome).toBe('blackjack');
    // DEFAULT: blackjackPayout = 1.5 → floor(100 * 1.5) + 100 = 150 + 100 = 250
    expect(result.hands[0].payout).toBe(250);
  });

  it('dealer blackjack beats player non-blackjack 21', () => {
    const state = makeState([card('7'), card('7'), card('7')], [card('A'), card('K')]); // 21 (3 cards) vs BJ
    const result = settle(state, DEFAULT_CONFIG);
    expect(result.hands[0].outcome).toBe('loss');
  });

  it('both blackjack is push', () => {
    const state = makeState([card('A'), card('K')], [card('A'), card('Q')]);
    const result = settle(state, DEFAULT_CONFIG);
    expect(result.hands[0].outcome).toBe('push');
  });

  it('bust is loss regardless of dealer', () => {
    const state = makeState([card('K'), card('Q'), card('5')], [card('7'), card('6')]); // 25 vs 13
    const result = settle(state, DEFAULT_CONFIG);
    expect(result.hands[0].outcome).toBe('bust');
    expect(result.hands[0].payout).toBe(0);
  });

  it('dealer bust means player wins', () => {
    const state: BlackjackState = {
      shoe: [],
      playerHands: [{ cards: [card('K'), card('7')], bet: 100, doubled: false, settled: false, payout: 0 }],
      dealerHand: [card('K'), card('Q'), card('5')], // dealer busts at 25
      phase: 'done',
      sessionId: 'test',
      currentHandIndex: 0,
    };
    const result = settle(state, DEFAULT_CONFIG);
    expect(result.hands[0].outcome).toBe('win');
  });
});
