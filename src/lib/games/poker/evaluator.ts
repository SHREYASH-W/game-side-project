// ---------------------------------------------------------------------------
// Pure hand evaluator for Texas Hold'em — no randomness, fully unit-testable.
// Categories: 1=high card, 2=pair, 3=two pair, 4=trips, 5=straight,
//             6=flush, 7=full house, 8=four-of-a-kind, 9=straight flush.
// The spec says "1-8" but we use 1-9 so SF always beats quads.
// ---------------------------------------------------------------------------

export type Rank = 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14;
export type Suit = 'S' | 'H' | 'D' | 'C';

export interface PokerCard {
  rank: Rank;
  suit: Suit;
}

export type HandCategory = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

export interface HandRank {
  category: HandCategory;
  /** Tiebreak values, most significant first. */
  kickers: number[];
}

// ---------------------------------------------------------------------------
// Parsing helpers
// ---------------------------------------------------------------------------

const RANK_MAP: Record<string, Rank> = {
  '2': 2, '3': 3, '4': 4, '5': 5, '6': 6, '7': 7, '8': 8,
  '9': 9, '10': 10, 'T': 10, 'J': 11, 'Q': 12, 'K': 13, 'A': 14,
};

const SUIT_MAP: Record<string, Suit> = { S: 'S', H: 'H', D: 'D', C: 'C' };

/** Parse a string like "As", "Kh", "10d", "2c" into a PokerCard. */
export function parseCard(s: string): PokerCard {
  const upper = s.toUpperCase();
  let rankStr: string;
  let suitChar: string;

  if (upper.startsWith('10')) {
    rankStr = '10';
    suitChar = upper[2];
  } else {
    rankStr = upper[0];
    suitChar = upper[1];
  }

  const rank = RANK_MAP[rankStr];
  const suit = SUIT_MAP[suitChar];

  if (rank === undefined || suit === undefined) {
    throw new Error(`Invalid card string: "${s}"`);
  }

  return { rank, suit };
}

/** Parse an array of card strings. */
export function parseCards(cards: string[]): PokerCard[] {
  return cards.map(parseCard);
}

// ---------------------------------------------------------------------------
// Internal utilities
// ---------------------------------------------------------------------------

function sortDesc(arr: number[]): number[] {
  return arr.slice().sort((a, b) => b - a);
}

/** All k-combinations from arr. */
function combinations<T>(arr: T[], k: number): T[][] {
  if (k === 0) return [[]];
  if (arr.length < k) return [];
  const [head, ...tail] = arr;
  const withHead = combinations(tail, k - 1).map((c) => [head, ...c]);
  const withoutHead = combinations(tail, k);
  return [...withHead, ...withoutHead];
}

// ---------------------------------------------------------------------------
// 5-card evaluator
// ---------------------------------------------------------------------------

function eval5(cards: PokerCard[]): HandRank {
  const ranks = sortDesc(cards.map((c) => c.rank));

  // Flush check
  const firstSuit = cards[0].suit;
  const isFlush = cards.every((c) => c.suit === firstSuit);

  // Straight check
  let isStraight = false;
  let straightHigh = 0;
  const uniqueRanks = Array.from(new Set(ranks));

  if (uniqueRanks.length === 5) {
    if (ranks[0] - ranks[4] === 4) {
      isStraight = true;
      straightHigh = ranks[0];
    }
    // Ace-low wheel: A-5-4-3-2
    if (ranks[0] === 14 && ranks[1] === 5 && ranks[2] === 4 && ranks[3] === 3 && ranks[4] === 2) {
      isStraight = true;
      straightHigh = 5;
    }
  }

  // Group by rank, sort by group size desc then rank desc
  const rankCount = new Map<number, number>();
  for (const r of ranks) rankCount.set(r, (rankCount.get(r) ?? 0) + 1);

  const sortedGroups = Array.from(rankCount.entries()).sort((a, b) => {
    const sizeDiff = b[1] - a[1];
    return sizeDiff !== 0 ? sizeDiff : b[0] - a[0];
  });

  const groupSizes = sortedGroups.map((g) => g[1]);
  const groupRanks = sortedGroups.map((g) => g[0]);

  // Straight flush (9)
  if (isStraight && isFlush) return { category: 9, kickers: [straightHigh] };

  // Four of a kind (8)
  if (groupSizes[0] === 4) return { category: 8, kickers: [groupRanks[0], groupRanks[1]] };

  // Full house (7)
  if (groupSizes[0] === 3 && groupSizes[1] === 2) return { category: 7, kickers: [groupRanks[0], groupRanks[1]] };

  // Flush (6)
  if (isFlush) return { category: 6, kickers: ranks };

  // Straight (5)
  if (isStraight) return { category: 5, kickers: [straightHigh] };

  // Three of a kind (4)
  if (groupSizes[0] === 3) return { category: 4, kickers: [groupRanks[0], ...sortDesc(groupRanks.slice(1))] };

  // Two pair (3)
  if (groupSizes[0] === 2 && groupSizes[1] === 2) {
    const pairs = sortDesc([groupRanks[0], groupRanks[1]]);
    return { category: 3, kickers: [...pairs, groupRanks[2]] };
  }

  // One pair (2)
  if (groupSizes[0] === 2) return { category: 2, kickers: [groupRanks[0], ...sortDesc(groupRanks.slice(1))] };

  // High card (1)
  return { category: 1, kickers: ranks };
}

// ---------------------------------------------------------------------------
// Best 5 of 7
// ---------------------------------------------------------------------------

/** Evaluate all C(7,5)=21 combinations and return the best HandRank. */
export function evaluate7(cards: PokerCard[]): HandRank {
  if (cards.length < 5) {
    throw new Error(`evaluate7 requires at least 5 cards, got ${cards.length}`);
  }

  const fiveCardCombos = combinations(cards, 5);
  let best: HandRank | null = null;

  for (const combo of fiveCardCombos) {
    const rank = eval5(combo);
    if (best === null || compareHands(rank, best) > 0) {
      best = rank;
    }
  }

  return best!;
}

// ---------------------------------------------------------------------------
// Comparison
// ---------------------------------------------------------------------------

/** Returns positive if a > b, negative if a < b, 0 if tie. */
export function compareHands(a: HandRank, b: HandRank): number {
  if (a.category !== b.category) return a.category - b.category;
  for (let i = 0; i < Math.min(a.kickers.length, b.kickers.length); i++) {
    if (a.kickers[i] !== b.kickers[i]) return a.kickers[i] - b.kickers[i];
  }
  return 0;
}

// ---------------------------------------------------------------------------
// Winner determination
// ---------------------------------------------------------------------------

export interface PlayerHand {
  playerId: string;
  holeCards: PokerCard[];
}

export interface WinnerResult {
  winnerIds: string[];
  handRanks: Record<string, HandRank>;
}

/**
 * Given each player's hole cards and the community cards,
 * returns the winner(s) and each player's best hand rank.
 */
export function winnerIds(hands: PlayerHand[], community: PokerCard[]): WinnerResult {
  const handRanks: Record<string, HandRank> = {};

  for (const hand of hands) {
    const allCards = [...hand.holeCards, ...community];
    handRanks[hand.playerId] = evaluate7(allCards);
  }

  let best: HandRank | null = null;
  for (const rank of Object.values(handRanks)) {
    if (best === null || compareHands(rank, best) > 0) {
      best = rank;
    }
  }

  const winners = hands
    .filter((h) => compareHands(handRanks[h.playerId], best!) === 0)
    .map((h) => h.playerId);

  return { winnerIds: winners, handRanks };
}
