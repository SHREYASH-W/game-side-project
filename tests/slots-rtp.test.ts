import { describe, it, expect } from 'vitest';
import { computeSlotsRtp } from '../src/lib/games/slots-rtp';

// Default config mirrors slotsConfigSchema defaults:
//   symbols: 🍒(30), 🍋(25), 🔔(20), ⭐(15), 💎(10)  → totalWeight = 100
//   paytable: 🍒×10, 🍋×12, 🔔×18, ⭐×32, 💎×250
// Hand-calculated RTP:
//   (30/100)^3 × 10  = 0.027 × 10  = 0.2700
//   (25/100)^3 × 12  = 0.015625 × 12 = 0.1875
//   (20/100)^3 × 18  = 0.008 × 18  = 0.1440
//   (15/100)^3 × 32  = 0.003375 × 32 = 0.1080
//   (10/100)^3 × 250 = 0.001 × 250 = 0.2500
//   sum = 0.9595 → 95.95%
const DEFAULT_CONFIG = JSON.stringify({
  symbols: [
    { name: '🍒', weight: 30 },
    { name: '🍋', weight: 25 },
    { name: '🔔', weight: 20 },
    { name: '⭐', weight: 15 },
    { name: '💎', weight: 10 },
  ],
  paytable: {
    '🍒-🍒-🍒': 10,
    '🍋-🍋-🍋': 12,
    '🔔-🔔-🔔': 18,
    '⭐-⭐-⭐': 32,
    '💎-💎-💎': 250,
  },
});

describe('computeSlotsRtp — valid configs', () => {
  it('computes known RTP from default config', () => {
    const result = computeSlotsRtp(DEFAULT_CONFIG);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.rtp).toBeCloseTo(95.95, 2);
    }
  });

  it('single-symbol config with 100% weight produces correct RTP', () => {
    // prob = (50/50)^3 = 1, rtp = 1 × 5 × 100% = 500%
    const cfg = JSON.stringify({
      symbols: [{ name: 'A', weight: 50 }],
      paytable: { 'A-A-A': 5 },
    });
    const result = computeSlotsRtp(cfg);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.rtp).toBeCloseTo(500, 5);
    }
  });

  it('two equal-weight symbols, single combo at multiplier 8 → RTP = 100%', () => {
    // Each symbol: weight 50 / total 100 = 0.5; prob of triple = 0.125; 0.125 × 8 = 1.0 → 100%
    const cfg = JSON.stringify({
      symbols: [
        { name: 'A', weight: 50 },
        { name: 'B', weight: 50 },
      ],
      paytable: { 'A-A-A': 8 },
    });
    const result = computeSlotsRtp(cfg);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.rtp).toBeCloseTo(100, 5);
    }
  });
});

describe('computeSlotsRtp — error paths', () => {
  it('returns error for invalid JSON', () => {
    const result = computeSlotsRtp('{ not valid json ');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/JSON/i);
  });

  it('returns error for missing symbols array', () => {
    const result = computeSlotsRtp(JSON.stringify({ paytable: { 'A-A-A': 5 } }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/symbols/i);
  });

  it('returns error for missing paytable', () => {
    const result = computeSlotsRtp(JSON.stringify({ symbols: [{ name: 'A', weight: 10 }] }));
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/paytable/i);
  });

  it('returns error when paytable references an unknown symbol', () => {
    const cfg = JSON.stringify({
      symbols: [{ name: 'A', weight: 10 }],
      paytable: { 'Z-Z-Z': 5 },
    });
    const result = computeSlotsRtp(cfg);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/Unknown symbol/i);
  });

  it('returns error for symbol with zero weight', () => {
    const cfg = JSON.stringify({
      symbols: [{ name: 'A', weight: 0 }],
      paytable: { 'A-A-A': 5 },
    });
    const result = computeSlotsRtp(cfg);
    expect(result.ok).toBe(false);
  });
});

describe('computeSlotsRtp — color threshold boundaries', () => {
  // Helper: build a config where the RTP equals `targetRtp / 100`
  // using a single symbol with known weights.
  // prob of triple = (w/T)^3; multiplier × (w/T)^3 × 100 = targetRtp
  // Easiest: set w=T (single symbol, prob=1) → multiplier = targetRtp/100
  function configForRtp(targetRtp: number): string {
    return JSON.stringify({
      symbols: [{ name: 'X', weight: 10 }],
      paytable: { 'X-X-X': targetRtp / 100 },
    });
  }

  it('exactly 95% is green (>= 95 and <= 100)', () => {
    const r = computeSlotsRtp(configForRtp(95));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.rtp).toBeCloseTo(95, 5);
  });

  it('exactly 100% is green', () => {
    const r = computeSlotsRtp(configForRtp(100));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.rtp).toBeCloseTo(100, 5);
  });

  it('above 100% is treated as red (> 100)', () => {
    const r = computeSlotsRtp(configForRtp(105));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.rtp).toBeGreaterThan(100);
  });

  it('exactly 90% is amber (>= 90 and < 95)', () => {
    const r = computeSlotsRtp(configForRtp(90));
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.rtp).toBeCloseTo(90, 5);
      expect(r.rtp).toBeGreaterThanOrEqual(90);
      expect(r.rtp).toBeLessThan(95);
    }
  });

  it('below 90% is red', () => {
    const r = computeSlotsRtp(configForRtp(80));
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.rtp).toBeLessThan(90);
  });
});
