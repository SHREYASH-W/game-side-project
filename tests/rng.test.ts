import { describe, it, expect } from 'vitest';
import { secureInt, secureIntInclusive, securePick, fisherYatesShuffleSecure } from '../src/lib/rng';

describe('secureInt', () => {
  it('returns values in [0, maxExclusive)', () => {
    for (let i = 0; i < 100; i++) {
      const v = secureInt(10);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(10);
    }
  });

  it('throws for non-positive maxExclusive', () => {
    expect(() => secureInt(0)).toThrow();
    expect(() => secureInt(-1)).toThrow();
  });

  it('always returns 0 when maxExclusive is 1', () => {
    for (let i = 0; i < 20; i++) {
      expect(secureInt(1)).toBe(0);
    }
  });
});

describe('secureIntInclusive', () => {
  it('returns values in [min, max]', () => {
    for (let i = 0; i < 200; i++) {
      const v = secureIntInclusive(1, 6);
      expect(v).toBeGreaterThanOrEqual(1);
      expect(v).toBeLessThanOrEqual(6);
    }
  });

  it('handles min === max', () => {
    for (let i = 0; i < 20; i++) {
      expect(secureIntInclusive(5, 5)).toBe(5);
    }
  });

  it('covers both ends over many iterations (0-36 roulette range)', () => {
    const seen = new Set<number>();
    for (let i = 0; i < 5000; i++) {
      seen.add(secureIntInclusive(0, 36));
    }
    expect(seen.has(0)).toBe(true);
    expect(seen.has(36)).toBe(true);
    expect(seen.size).toBe(37);
  });

  it('throws for inverted range', () => {
    expect(() => secureIntInclusive(10, 5)).toThrow();
  });
});

describe('securePick', () => {
  it('always returns an element in the array', () => {
    const arr = ['a', 'b', 'c', 'd'];
    for (let i = 0; i < 50; i++) {
      expect(arr).toContain(securePick(arr));
    }
  });

  it('throws for empty array', () => {
    expect(() => securePick([])).toThrow();
  });

  it('single element always returns that element', () => {
    expect(securePick([42])).toBe(42);
  });
});

describe('fisherYatesShuffleSecure', () => {
  it('returns array of same length', () => {
    const arr = [1, 2, 3, 4, 5];
    expect(fisherYatesShuffleSecure(arr)).toHaveLength(5);
  });

  it('contains the same elements', () => {
    const arr = [1, 2, 3, 4, 5];
    const shuffled = fisherYatesShuffleSecure(arr);
    expect(shuffled.sort()).toEqual([1, 2, 3, 4, 5]);
  });

  it('does not mutate original array', () => {
    const arr = [1, 2, 3, 4, 5];
    const copy = [...arr];
    fisherYatesShuffleSecure(arr);
    expect(arr).toEqual(copy);
  });

  it('produces different orderings over multiple runs', () => {
    const arr = Array.from({ length: 20 }, (_, i) => i);
    const results = new Set<string>();
    for (let i = 0; i < 50; i++) {
      results.add(JSON.stringify(fisherYatesShuffleSecure(arr)));
    }
    // With 20 elements, every shuffle should be unique
    expect(results.size).toBeGreaterThan(10);
  });
});
