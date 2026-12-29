import { describe, it, expect } from 'vitest';
import {
  parseCard,
  parseCards,
  evaluate7,
  compareHands,
  winnerIds,
} from '../src/lib/games/poker/evaluator';

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function cards(...strs: string[]) {
  return parseCards(strs);
}

// ---------------------------------------------------------------------------
// Royal / straight flush > straight flush
// ---------------------------------------------------------------------------

describe('royal flush beats straight flush', () => {
  it('royal flush has higher kicker than lower straight flush', () => {
    // Royal flush: A K Q J 10 spades
    const royal = evaluate7(cards('As', 'Ks', 'Qs', 'Js', '10s', '2h', '3d'));
    // Straight flush to K: K Q J 10 9 spades
    const sf = evaluate7(cards('Ks', 'Qs', 'Js', '10s', '9s', '2h', '3d'));

    expect(royal.category).toBe(sf.category); // both SF category
    expect(compareHands(royal, sf)).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// Full house beats flush
// ---------------------------------------------------------------------------

describe('full house beats flush', () => {
  it('full house category > flush category', () => {
    const fh = evaluate7(cards('As', 'Ah', 'Ad', 'Ks', 'Kh', '2d', '3c'));
    const flush = evaluate7(cards('2s', '5s', '8s', 'Js', 'Ks', 'Ah', '2d'));

    expect(compareHands(fh, flush)).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// Kicker comparisons
// ---------------------------------------------------------------------------

describe('kicker comparisons', () => {
  it('pair of aces with K kicker beats pair of aces with Q kicker', () => {
    // Both have pair of aces; first has K kicker, second has Q kicker
    const pairAK = evaluate7(cards('As', 'Ah', 'Ks', '2d', '3c', '5h', '7d'));
    const pairAQ = evaluate7(cards('As', 'Ah', 'Qs', '2d', '3c', '5h', '7d'));

    expect(pairAK.category).toBe(pairAQ.category);
    expect(compareHands(pairAK, pairAQ)).toBeGreaterThan(0);
  });

  it('high card: A K Q J 9 beats A K Q J 8', () => {
    const hc1 = evaluate7(cards('As', 'Ks', 'Qh', 'Jd', '9c', '2h', '3d'));
    const hc2 = evaluate7(cards('As', 'Ks', 'Qh', 'Jd', '8c', '2h', '3d'));

    expect(compareHands(hc1, hc2)).toBeGreaterThan(0);
  });

  it('two pair: AA KK beats AA QQ', () => {
    const tp1 = evaluate7(cards('As', 'Ah', 'Ks', 'Kh', '2d', '3c', '5h'));
    const tp2 = evaluate7(cards('As', 'Ah', 'Qs', 'Qh', '2d', '3c', '5h'));

    expect(tp1.category).toBe(tp2.category);
    expect(compareHands(tp1, tp2)).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// Split pot on equal hands
// ---------------------------------------------------------------------------

describe('split pot on equal hands', () => {
  it('winnerIds returns both players when hands are equal', () => {
    // Both players share the same best 5-card hand via community
    const community = cards('As', 'Ks', 'Qs', 'Js', '10s'); // royal flush on board
    const result = winnerIds(
      [
        { playerId: 'alice', holeCards: cards('2h', '3d') },
        { playerId: 'bob', holeCards: cards('4h', '5d') },
      ],
      community,
    );

    expect(result.winnerIds).toHaveLength(2);
    expect(result.winnerIds).toContain('alice');
    expect(result.winnerIds).toContain('bob');
  });

  it('winnerIds returns single winner when hands differ', () => {
    const community = cards('2d', '5h', '8c', 'Jd', 'Qh');
    const result = winnerIds(
      [
        { playerId: 'alice', holeCards: cards('As', 'Ks') }, // A-high
        { playerId: 'bob', holeCards: cards('Qd', 'Qc') },   // trips queens
      ],
      community,
    );

    expect(result.winnerIds).toHaveLength(1);
    expect(result.winnerIds[0]).toBe('bob');
  });
});

// ---------------------------------------------------------------------------
// Best-5-of-7 ignores weakest cards
// ---------------------------------------------------------------------------

describe('best-5-of-7 ignores weakest cards', () => {
  it('uses the best 5 cards from 7 (straight flush ignores two off-suit cards)', () => {
    // 5 spade SF cards + 2 irrelevant
    const hand = evaluate7(cards('9s', '8s', '7s', '6s', '5s', '2h', '3d'));
    expect(hand.category).toBe(9); // straight flush
    expect(hand.kickers[0]).toBe(9); // high card of SF
  });

  it('picks the best pair kickers from 7 cards', () => {
    // Pair of aces with K Q J available as kickers — best is K Q J not lower
    const hand = evaluate7(cards('As', 'Ah', 'Kd', 'Qc', 'Js', '2h', '3d'));
    expect(hand.category).toBe(2); // one pair
    expect(hand.kickers[0]).toBe(14); // aces
    expect(hand.kickers[1]).toBe(13); // K kicker
    expect(hand.kickers[2]).toBe(12); // Q kicker
  });

  it('four of a kind with best kicker from two available', () => {
    // 4 aces + K + Q + J → quad aces with K kicker (not Q or J)
    const hand = evaluate7(cards('As', 'Ah', 'Ad', 'Ac', 'Ks', 'Qh', 'Jd'));
    expect(hand.category).toBe(8); // four of a kind
    expect(hand.kickers[0]).toBe(14); // aces
    expect(hand.kickers[1]).toBe(13); // K is best kicker
  });
});

// ---------------------------------------------------------------------------
// parseCard
// ---------------------------------------------------------------------------

describe('parseCard', () => {
  it('parses rank and suit correctly', () => {
    expect(parseCard('As')).toEqual({ rank: 14, suit: 'S' });
    expect(parseCard('Kh')).toEqual({ rank: 13, suit: 'H' });
    expect(parseCard('10d')).toEqual({ rank: 10, suit: 'D' });
    expect(parseCard('2c')).toEqual({ rank: 2, suit: 'C' });
  });

  it('throws on invalid card string', () => {
    expect(() => parseCard('XX')).toThrow();
  });
});
