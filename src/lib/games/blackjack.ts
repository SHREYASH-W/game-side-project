import { fisherYatesShuffleSecure } from '@/lib/rng';

import { type BlackjackConfig } from './config';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface Card {
  suit: 'S' | 'H' | 'D' | 'C';
  rank: 'A' | '2' | '3' | '4' | '5' | '6' | '7' | '8' | '9' | '10' | 'J' | 'Q' | 'K';
}

export interface PlayerHand {
  cards: Card[];
  bet: number;
  doubled: boolean;
  splitFrom?: number; // index of original hand if split
  settled: boolean;
  payout: number; // 0 until settled
}

export type GamePhase = 'player' | 'dealer' | 'done';

export interface BlackjackState {
  shoe: Card[];
  playerHands: PlayerHand[];
  dealerHand: Card[];
  phase: GamePhase;
  sessionId: string;
  currentHandIndex: number;
}

// ---------------------------------------------------------------------------
// Deck building
// ---------------------------------------------------------------------------

const SUITS: Card['suit'][] = ['S', 'H', 'D', 'C'];
const RANKS: Card['rank'][] = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];

function buildDeck(): Card[] {
  const deck: Card[] = [];
  for (const suit of SUITS) {
    for (const rank of RANKS) {
      deck.push({ suit, rank });
    }
  }
  return deck;
}

export function buildShoe(deckCount: number): Card[] {
  const decks: Card[] = [];
  for (let i = 0; i < deckCount; i++) {
    decks.push(...buildDeck());
  }
  return fisherYatesShuffleSecure(decks);
}

// ---------------------------------------------------------------------------
// Risk-engine payout pricing
// ---------------------------------------------------------------------------

/**
 * Worst-case credits a blackjack wager of `totalStaked` can return to the
 * player (stake plus the stake × blackjack payout on a natural). Shared by
 * the session and action routes so the gate's pricing and the Bet row's
 * recorded `potentialPayout` always agree across double and split.
 */
export function computeBlackjackPotentialPayout(
  totalStaked: number,
  blackjackPayout: number,
): number {
  return Math.ceil(totalStaked * (blackjackPayout + 1));
}

// ---------------------------------------------------------------------------
// Hand evaluation
// ---------------------------------------------------------------------------

export function cardValue(card: Card): number {
  if (['J', 'Q', 'K'].includes(card.rank)) return 10;
  if (card.rank === 'A') return 11;
  return parseInt(card.rank, 10);
}

/** Whether this hand currently meets the game's split rule. */
export function canSplitHand(
  hand: Pick<PlayerHand, 'cards' | 'splitFrom'> | undefined,
): boolean {
  if (!hand || hand.cards.length !== 2 || hand.splitFrom !== undefined) return false;
  const [first, second] = hand.cards;
  return first.rank === second.rank || cardValue(first) === cardValue(second);
}

export function handValue(cards: Card[]): number {
  let total = 0;
  let aces = 0;

  for (const card of cards) {
    const v = cardValue(card);
    total += v;
    if (card.rank === 'A') aces++;
  }

  // Convert soft aces to hard when busting
  while (total > 21 && aces > 0) {
    total -= 10;
    aces--;
  }

  return total;
}

export function isBust(cards: Card[]): boolean {
  return handValue(cards) > 21;
}

export function isNaturalBlackjack(cards: Card[]): boolean {
  return cards.length === 2 && handValue(cards) === 21;
}

// ---------------------------------------------------------------------------
// Game creation
// ---------------------------------------------------------------------------

export function createGame(
  sessionId: string,
  bet: number,
  config: BlackjackConfig,
): BlackjackState {
  const shoe = buildShoe(config.deckCount);
  const draw = () => shoe.pop()!;

  const playerCards = [draw(), draw()];
  const dealerCards = [draw(), draw()];

  const playerHand: PlayerHand = {
    cards: playerCards,
    bet,
    doubled: false,
    settled: false,
    payout: 0,
  };

  return {
    shoe,
    playerHands: [playerHand],
    dealerHand: dealerCards,
    phase: 'player',
    sessionId,
    currentHandIndex: 0,
  };
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

export function hit(state: BlackjackState, handIndex: number): BlackjackState {
  const hand = state.playerHands[handIndex];
  if (!hand) throw new Error('Invalid hand index');
  if (state.phase !== 'player') throw new Error('Cannot hit in this phase');

  const newCard = state.shoe.pop()!;
  const newCards = [...hand.cards, newCard];
  const newHands = [...state.playerHands];
  newHands[handIndex] = { ...hand, cards: newCards };

  let newState: BlackjackState = { ...state, playerHands: newHands };

  // Auto-advance if busted
  if (isBust(newCards)) {
    newState = advanceHand(newState, handIndex);
  }

  return newState;
}

export function stand(state: BlackjackState, handIndex: number): BlackjackState {
  if (state.phase !== 'player') throw new Error('Cannot stand in this phase');
  return advanceHand(state, handIndex);
}

export function double(state: BlackjackState, handIndex: number): BlackjackState {
  const hand = state.playerHands[handIndex];
  if (!hand) throw new Error('Invalid hand index');
  if (state.phase !== 'player') throw new Error('Cannot double in this phase');
  if (hand.cards.length !== 2) throw new Error('Can only double on initial two cards');

  const newCard = state.shoe.pop()!;
  const newCards = [...hand.cards, newCard];
  const newHands = [...state.playerHands];
  newHands[handIndex] = { ...hand, cards: newCards, bet: hand.bet * 2, doubled: true };

  let newState: BlackjackState = { ...state, playerHands: newHands };
  // Double always auto-stands
  newState = advanceHand(newState, handIndex);

  return newState;
}

export function split(state: BlackjackState, handIndex: number): BlackjackState {
  const hand = state.playerHands[handIndex];
  if (!hand) throw new Error('Invalid hand index');
  if (state.phase !== 'player') throw new Error('Cannot split in this phase');
  if (!canSplitHand(hand)) {
    throw new Error('This hand cannot be split.');
  }

  const shoe = [...state.shoe];
  const card1 = shoe.pop()!;
  const card2 = shoe.pop()!;

  const hand1: PlayerHand = {
    cards: [hand.cards[0], card1],
    bet: hand.bet,
    doubled: false,
    splitFrom: handIndex,
    settled: false,
    payout: 0,
  };

  const hand2: PlayerHand = {
    cards: [hand.cards[1], card2],
    bet: hand.bet,
    doubled: false,
    splitFrom: handIndex,
    settled: false,
    payout: 0,
  };

  const newHands = [
    ...state.playerHands.slice(0, handIndex),
    hand1,
    hand2,
    ...state.playerHands.slice(handIndex + 1),
  ];

  return { ...state, shoe, playerHands: newHands };
}

function advanceHand(state: BlackjackState, handIndex: number): BlackjackState {
  // Check if there are more hands to play
  const nextUnplayed = state.playerHands.findIndex(
    (h, i) => i > handIndex && !h.settled && !isBust(h.cards),
  );

  if (nextUnplayed !== -1) {
    return { ...state, currentHandIndex: nextUnplayed };
  }

  // All player hands done — move to dealer phase
  return dealerPlay({ ...state, phase: 'dealer' });
}

// ---------------------------------------------------------------------------
// Dealer play
// ---------------------------------------------------------------------------

function dealerPlay(state: BlackjackState): BlackjackState {
  const shoe = [...state.shoe];
  let dealerCards = [...state.dealerHand];
  const standOn = 17; // will be overridden in settlement with config

  while (handValue(dealerCards) < standOn) {
    const card = shoe.pop();
    if (!card) break;
    dealerCards = [...dealerCards, card];
  }

  return { ...state, shoe, dealerHand: dealerCards, phase: 'done' };
}

export function dealerPlayWithConfig(state: BlackjackState, config: BlackjackConfig): BlackjackState {
  const shoe = [...state.shoe];
  let dealerCards = [...state.dealerHand];

  while (handValue(dealerCards) < config.dealerStandsOn) {
    const card = shoe.pop();
    if (!card) break;
    dealerCards = [...dealerCards, card];
  }

  return { ...state, shoe, dealerHand: dealerCards, phase: 'done' };
}

// ---------------------------------------------------------------------------
// Settlement
// ---------------------------------------------------------------------------

export interface SettlementResult {
  hands: Array<{
    handIndex: number;
    playerValue: number;
    dealerValue: number;
    outcome: 'blackjack' | 'win' | 'push' | 'loss' | 'bust';
    payout: number; // net payout (0 for push returns stake separately)
    stake: number;
  }>;
  totalPayout: number; // total credits to return to player
}

export function settle(state: BlackjackState, config: BlackjackConfig): SettlementResult {
  const finalState = state.phase === 'done' ? state : dealerPlayWithConfig(state, config);
  const dealerVal = handValue(finalState.dealerHand);
  const dealerBJ = isNaturalBlackjack(finalState.dealerHand);

  let totalPayout = 0;

  const hands = finalState.playerHands.map((hand, i) => {
    const playerVal = handValue(hand.cards);
    const playerBJ = isNaturalBlackjack(hand.cards) && hand.splitFrom === undefined;
    const stake = hand.bet;

    let outcome: 'blackjack' | 'win' | 'push' | 'loss' | 'bust';
    let payout = 0;

    if (isBust(hand.cards)) {
      outcome = 'bust';
      payout = 0;
    } else if (playerBJ && !dealerBJ) {
      outcome = 'blackjack';
      payout = Math.floor(stake * config.blackjackPayout) + stake;
    } else if (playerBJ && dealerBJ) {
      outcome = 'push';
      payout = stake; // return stake
    } else if (dealerBJ) {
      outcome = 'loss';
      payout = 0;
    } else if (playerVal > dealerVal || dealerVal > 21) {
      outcome = 'win';
      payout = stake * 2; // stake back + equal win
    } else if (playerVal === dealerVal) {
      outcome = 'push';
      payout = stake; // return stake
    } else {
      outcome = 'loss';
      payout = 0;
    }

    totalPayout += payout;

    return { handIndex: i, playerValue: playerVal, dealerValue: dealerVal, outcome, payout, stake };
  });

  return { hands, totalPayout };
}
