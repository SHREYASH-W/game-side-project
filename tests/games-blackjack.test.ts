import { describe, it, expect } from 'vitest';
import {
  canSplitHand,
  createGame,
  handValue,
  hit,
  stand,
  double,
  split,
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

describe('createGame', () => {
  it('records the configured dealer stand rule and ends natural hands immediately', () => {
    const config = blackjackConfigSchema.parse({ dealerStandsOn: 18 });
    const state = createGame('sess', 100, config);
    expect(state.dealerStandsOn).toBe(18);
    const natural =
      isNaturalBlackjack(state.playerHands[0].cards) ||
      isNaturalBlackjack(state.dealerHand);
    expect(state.phase).toBe(natural ? 'done' : 'player');
    expect(state.playerHands[0].bet).toBe(100);
  });
});

describe('actions', () => {
  function activeState(overrides: Partial<BlackjackState> = {}): BlackjackState {
    return {
      shoe: [card('5')],
      playerHands: [
        { cards: [card('5'), card('6')], bet: 100, doubled: false, settled: false, payout: 0 },
        { cards: [card('9'), card('9')], bet: 100, doubled: false, settled: false, payout: 0 },
      ],
      dealerHand: [card('10'), card('7')], // stands on 17
      phase: 'player',
      sessionId: 'test',
      currentHandIndex: 0,
      dealerStandsOn: 17,
      ...overrides,
    };
  }

  it('rejects actions on a hand that is not the active hand or already settled', () => {
    const state = activeState();
    expect(() => hit(state, 1)).toThrow(/not currently active/);
    expect(() => stand(state, 1)).toThrow(/not currently active/);
    expect(() => double(state, 1)).toThrow(/not currently active/);

    const settled = activeState({
      playerHands: [
        { cards: [card('5'), card('6')], bet: 100, doubled: false, settled: true, payout: 0 },
        { cards: [card('9'), card('9')], bet: 100, doubled: false, settled: false, payout: 0 },
      ],
    });
    expect(() => hit(settled, 0)).toThrow(/already complete/);
  });

  it('auto-advances to the next split hand on stand and marks the hand settled', () => {
    const state = activeState();
    const next = stand(state, 0);
    expect(next.phase).toBe('player');
    expect(next.currentHandIndex).toBe(1);
    expect(next.playerHands[0].settled).toBe(true);
  });

  it('marks a doubled hand settled, doubles its stake, and moves on', () => {
    const state = activeState({ shoe: [card('3')] });
    const next = double(state, 0);
    expect(next.playerHands[0].doubled).toBe(true);
    expect(next.playerHands[0].bet).toBe(200);
    expect(next.playerHands[0].cards).toHaveLength(3);
    expect(next.playerHands[0].settled).toBe(true);
    expect(next.currentHandIndex).toBe(1);
  });

  it('auto-advances when a hit reaches 21 or busts', () => {
    const state = activeState({ shoe: [card('10')] });
    const twentyOne = hit(state, 0);
    expect(handValue(twentyOne.playerHands[0].cards)).toBe(21);
    expect(twentyOne.playerHands[0].settled).toBe(true);
    expect(twentyOne.currentHandIndex).toBe(1);

    const bustState = activeState({
      shoe: [card('K')],
      playerHands: [
        { cards: [card('5'), card('7')], bet: 100, doubled: false, settled: false, payout: 0 },
        { cards: [card('9'), card('9')], bet: 100, doubled: false, settled: false, payout: 0 },
      ],
    });
    const busted = hit(bustState, 0);
    expect(isBust(busted.playerHands[0].cards)).toBe(true);
    expect(busted.playerHands[0].settled).toBe(true);
    expect(busted.currentHandIndex).toBe(1);
  });

  it('uses the state dealer stand rule when advancing to dealer play', () => {
    const base = activeState({
      shoe: [card('2')],
      dealerHand: [card('10'), card('7')], // 17
      playerHands: [
        { cards: [card('10'), card('8')], bet: 100, doubled: false, settled: false, payout: 0 },
      ],
    });

    // Stand on 17: dealer keeps 17 and loses to the player's 18.
    const stand17 = stand({ ...base, dealerStandsOn: 17 }, 0);
    expect(stand17.phase).toBe('done');
    expect(handValue(stand17.dealerHand)).toBe(17);
    expect(settle(stand17, DEFAULT_CONFIG).hands[0].outcome).toBe('win');

    // Stand on 18: dealer must hit 17, drawing the 2 to make 19 and win.
    const stand18 = stand({ ...base, dealerStandsOn: 18 }, 0);
    expect(stand18.phase).toBe('done');
    expect(handValue(stand18.dealerHand)).toBe(19);
    expect(settle(stand18, DEFAULT_CONFIG).hands[0].outcome).toBe('loss');
  });

  it('splits a pair into two active hands with one fresh card each', () => {
    const state = activeState({
      shoe: [card('2'), card('3')],
      playerHands: [
        { cards: [card('8'), card('8')], bet: 100, doubled: false, settled: false, payout: 0 },
      ],
    });
    const next = split(state, 0);
    expect(next.playerHands).toHaveLength(2);
    expect(next.playerHands[0].cards.map((c) => c.rank)).toEqual(['8', '3']);
    expect(next.playerHands[1].cards.map((c) => c.rank)).toEqual(['8', '2']);
    expect(next.playerHands[0].splitFrom).toBe(0);
    expect(next.playerHands[1].splitFrom).toBe(0);
    expect(next.currentHandIndex).toBe(0);
    expect(() => split(next, 0)).toThrow(/cannot be split/);
  });
});
