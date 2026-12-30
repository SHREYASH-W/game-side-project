import { describe, it, expect, vi } from 'vitest';
import { drawSymbol, evaluatePayout, isJackpot, computeJackpotContribution } from '../src/lib/games/slots';
import { slotsConfigSchema } from '../src/lib/games/config';

const DEFAULT_CONFIG = slotsConfigSchema.parse({});

describe('drawSymbol', () => {
  it('always returns a symbol from the configured list', () => {
    const symbolNames = DEFAULT_CONFIG.symbols.map((s) => s.name);
    for (let i = 0; i < 200; i++) {
      expect(symbolNames).toContain(drawSymbol(DEFAULT_CONFIG.symbols));
    }
  });

  it('respects symbol domain across many draws', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 1000; i++) {
      seen.add(drawSymbol(DEFAULT_CONFIG.symbols));
    }
    // All 5 symbols should appear in 1000 draws
    expect(seen.size).toBe(DEFAULT_CONFIG.symbols.length);
  });

  it('single symbol always returns that symbol', () => {
    const symbols = [{ name: '💎', weight: 100 }];
    expect(drawSymbol(symbols)).toBe('💎');
  });
});

describe('evaluatePayout', () => {
  it('triple cherry pays 10x', () => {
    expect(evaluatePayout(['🍒', '🍒', '🍒'], DEFAULT_CONFIG)).toBe(10);
  });

  it('triple diamond pays 250x', () => {
    expect(evaluatePayout(['💎', '💎', '💎'], DEFAULT_CONFIG)).toBe(250);
  });

  it('mixed symbols pay 0', () => {
    expect(evaluatePayout(['🍒', '🍋', '🔔'], DEFAULT_CONFIG)).toBe(0);
    expect(evaluatePayout(['💎', '🍒', '💎'], DEFAULT_CONFIG)).toBe(0);
  });

  it('custom paytable is respected', () => {
    const config = slotsConfigSchema.parse({
      symbols: [
        { name: 'A', weight: 50 },
        { name: 'B', weight: 50 },
        { name: 'C', weight: 50 },
        { name: 'D', weight: 50 },
        { name: 'E', weight: 50 },
      ],
      paytable: {
        'A-A-A': 10,
        'B-B-B': 20,
      },
    });
    expect(evaluatePayout(['A', 'A', 'A'], config)).toBe(10);
    expect(evaluatePayout(['B', 'B', 'B'], config)).toBe(20);
    expect(evaluatePayout(['C', 'C', 'C'], config)).toBe(0);
  });
});

describe('jackpot math', () => {
  it('computeJackpotContribution floors contribution', () => {
    expect(computeJackpotContribution(100, 0.01)).toBe(1);
    expect(computeJackpotContribution(50, 0.01)).toBe(0); // floor of 0.5
    expect(computeJackpotContribution(1000, 0.05)).toBe(50);
  });

  it('jackpot not hit when disabled', () => {
    const config = slotsConfigSchema.parse({ jackpot: { enabled: false, seed: 1000, contributionRate: 0.01 } });
    expect(isJackpot(['💎', '💎', '💎'], config)).toBe(false);
  });

  it('jackpot hits on rarest symbol triple when enabled', () => {
    // Rarest symbol is the one with lowest weight
    const config = slotsConfigSchema.parse({
      symbols: [
        { name: '🍒', weight: 30 },
        { name: '🍋', weight: 25 },
        { name: '🔔', weight: 20 },
        { name: '⭐', weight: 15 },
        { name: '💎', weight: 10 }, // rarest
      ],
      jackpot: { enabled: true, seed: 10000, contributionRate: 0.01 },
    });
    expect(isJackpot(['💎', '💎', '💎'], config)).toBe(true);
    expect(isJackpot(['🍒', '🍒', '🍒'], config)).toBe(false);
  });
});
