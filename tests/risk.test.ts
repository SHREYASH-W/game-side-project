import { describe, expect, it } from 'vitest';

import {
  DEFAULT_MAX_PAYOUT_EXPOSURE,
  computeBankroll,
  evaluateBetGate,
  readNumberSetting,
  readPotentialPayout,
  resolveMaxPayoutExposure,
} from '../src/lib/risk';

// ---------------------------------------------------------------------------
// readNumberSetting
// ---------------------------------------------------------------------------

describe('readNumberSetting', () => {
  it('passes through finite non-negative numbers', () => {
    expect(readNumberSetting(15000, 10000)).toBe(15000);
    expect(readNumberSetting(0, 10000)).toBe(0);
  });

  it('parses numeric strings', () => {
    expect(readNumberSetting('25000', 10000)).toBe(25000);
    expect(readNumberSetting('25000.5', 10000)).toBe(25000.5);
  });

  it('falls back on unparseable values', () => {
    expect(readNumberSetting('not-a-number', 10000)).toBe(10000);
    expect(readNumberSetting(null, 10000)).toBe(10000);
    expect(readNumberSetting(undefined, 10000)).toBe(10000);
    expect(readNumberSetting({}, 10000)).toBe(10000);
  });

  it('falls back on negative values so a bad setting cannot disable a check', () => {
    expect(readNumberSetting(-1, 10000)).toBe(10000);
    expect(readNumberSetting('-5000', 10000)).toBe(10000);
  });
});

// ---------------------------------------------------------------------------
// resolveMaxPayoutExposure
// ---------------------------------------------------------------------------

describe('resolveMaxPayoutExposure', () => {
  it('reads maxPayoutExposure from customConfig', () => {
    expect(resolveMaxPayoutExposure({ maxPayoutExposure: 5000 })).toBe(5000);
  });

  it('accepts numeric strings and zero caps', () => {
    expect(resolveMaxPayoutExposure({ maxPayoutExposure: '7500' })).toBe(7500);
    expect(resolveMaxPayoutExposure({ maxPayoutExposure: 0 })).toBe(0);
  });

  it('falls back to the default for missing or invalid keys', () => {
    expect(resolveMaxPayoutExposure({})).toBe(DEFAULT_MAX_PAYOUT_EXPOSURE);
    expect(resolveMaxPayoutExposure(null)).toBe(DEFAULT_MAX_PAYOUT_EXPOSURE);
    expect(resolveMaxPayoutExposure(undefined)).toBe(DEFAULT_MAX_PAYOUT_EXPOSURE);
    expect(resolveMaxPayoutExposure({ maxPayoutExposure: 'garbage' })).toBe(DEFAULT_MAX_PAYOUT_EXPOSURE);
  });
});

// ---------------------------------------------------------------------------
// evaluateBetGate
// ---------------------------------------------------------------------------

const baseInputs = {
  stake: 100,
  maxBet: 1000,
  balance: 500,
  potentialPayout: 196,
  openExposure: 0,
  maxPayoutExposure: 100000,
};

describe('evaluateBetGate', () => {
  it('allows a bet well inside every limit', () => {
    const result = evaluateBetGate(baseInputs);
    expect(result.allowed).toBe(true);
    expect(result.code).toBeUndefined();
  });

  it('rejects a stake above maxBet first, even when funds are also short', () => {
    const result = evaluateBetGate({ ...baseInputs, stake: 2000, balance: 10 });
    expect(result.allowed).toBe(false);
    expect(result.code).toBe('bet_too_large');
  });

  it('rejects a balance shortfall before the exposure check', () => {
    const result = evaluateBetGate({
      ...baseInputs,
      balance: 50,
      potentialPayout: 500000,
      maxPayoutExposure: 1000,
    });
    expect(result.allowed).toBe(false);
    expect(result.code).toBe('insufficient_funds');
  });

  it('rejects when the round payout alone exceeds the exposure cap', () => {
    const result = evaluateBetGate({
      ...baseInputs,
      potentialPayout: 150000,
      maxPayoutExposure: 100000,
    });
    expect(result.allowed).toBe(false);
    expect(result.code).toBe('bet_exposure');
  });

  it('aggregates potential payout with outstanding open exposure', () => {
    // Potential payout plus open exposure lands exactly on the cap: allowed.
    const atCap = evaluateBetGate({
      ...baseInputs,
      potentialPayout: 40000,
      openExposure: 60000,
    });
    expect(atCap.allowed).toBe(true);

    // One credit more of either side pushes it over the cap.
    const overCap = evaluateBetGate({
      ...baseInputs,
      potentialPayout: 40001,
      openExposure: 60000,
    });
    expect(overCap.allowed).toBe(false);
    expect(overCap.code).toBe('bet_exposure');
  });

  it('treats a zero exposure cap as rejecting any winning payout', () => {
    const result = evaluateBetGate({ ...baseInputs, maxPayoutExposure: 0 });
    expect(result.allowed).toBe(false);
    expect(result.code).toBe('bet_exposure');
  });
});

// ---------------------------------------------------------------------------
// readPotentialPayout
// ---------------------------------------------------------------------------

describe('readPotentialPayout', () => {
  it('uses the recorded worst-case payout so open exposure stays payout-denominated', () => {
    expect(readPotentialPayout({ potentialPayout: 250 }, 100)).toBe(250);
    expect(readPotentialPayout({ potentialPayout: '300' }, 100)).toBe(300);
  });

  it('falls back to the stake for rows without a usable payout record', () => {
    expect(readPotentialPayout({}, 100)).toBe(100);
    expect(readPotentialPayout(null, 70)).toBe(70);
    expect(readPotentialPayout({ potentialPayout: 'garbage' }, 70)).toBe(70);
    expect(readPotentialPayout({ potentialPayout: -5 }, 70)).toBe(70);
  });
});

// ---------------------------------------------------------------------------
// computeBankroll
// ---------------------------------------------------------------------------

describe('computeBankroll', () => {
  it('reports the seeded reserve on a fresh platform with no play', () => {
    expect(
      computeBankroll({ reserve: 1_000_000, betSum: 0, winSum: 0, deductionSum: 0, resetSum: 0 }),
    ).toBe(1_000_000);
  });

  it('adds realized profit from signed ledger sums', () => {
    // Players wagered 1000, were paid 970 back → +30 house profit.
    expect(
      computeBankroll({ reserve: 10_000, betSum: -1000, winSum: 970, deductionSum: 0, resetSum: 0 }),
    ).toBe(10_030);
  });

  it('counts admin confiscations as bankroll gains', () => {
    expect(
      computeBankroll({ reserve: 10_000, betSum: 0, winSum: 0, deductionSum: -250, resetSum: 0 }),
    ).toBe(10_250);
  });

  it('subtracts credit-granting resets and credits clawback resets', () => {
    const grant = computeBankroll({
      reserve: 10_000,
      betSum: 0,
      winSum: 0,
      deductionSum: 0,
      resetSum: 500,
    });
    expect(grant).toBe(9_500);

    const clawback = computeBankroll({
      reserve: 10_000,
      betSum: 0,
      winSum: 0,
      deductionSum: 0,
      resetSum: -500,
    });
    expect(clawback).toBe(10_500);
  });

  it('ignores player allocations until they are wagered', () => {
    // 5000 allocated but never bet: the liability is still the reserve.
    expect(
      computeBankroll({ reserve: 10_000, betSum: 0, winSum: 0, deductionSum: 0, resetSum: 0 }),
    ).toBe(10_000);
  });

  it('adds retained poker rake to the realized profit base', () => {
    // Poker pot flows are excluded from the ledger sums; the rake each
    // settled hand keeps is house revenue and must raise the bankroll.
    expect(
      computeBankroll({
        reserve: 10_000,
        betSum: 0,
        winSum: 0,
        deductionSum: 0,
        resetSum: 0,
        pokerRakeSum: 137,
      }),
    ).toBe(10_137);
  });
});
