import { randomInt } from 'crypto';

/**
 * Returns a cryptographically secure random integer in [0, maxExclusive).
 */
export function secureInt(maxExclusive: number): number {
  if (maxExclusive <= 0 || !Number.isInteger(maxExclusive)) {
    throw new RangeError(`maxExclusive must be a positive integer, got ${maxExclusive}`);
  }
  return randomInt(maxExclusive);
}

/**
 * Returns a cryptographically secure random integer in [min, max] (inclusive).
 */
export function secureIntInclusive(min: number, max: number): number {
  if (!Number.isInteger(min) || !Number.isInteger(max) || min > max) {
    throw new RangeError(`Invalid range [${min}, ${max}]`);
  }
  return randomInt(min, max + 1);
}

/**
 * Returns a random element from the given non-empty array.
 */
export function securePick<T>(items: T[]): T {
  if (items.length === 0) {
    throw new RangeError('Cannot pick from an empty array');
  }
  return items[secureInt(items.length)];
}

/**
 * Returns a new array with elements shuffled using the Fisher-Yates algorithm
 * backed by crypto.randomInt.
 */
export function fisherYatesShuffleSecure<T>(arr: T[]): T[] {
  const result = arr.slice();
  for (let i = result.length - 1; i > 0; i--) {
    const j = secureInt(i + 1);
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}
