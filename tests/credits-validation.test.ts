import { describe, expect, it } from 'vitest';

import { computeNewBalance } from '../src/lib/credits';
import {
  adminCreditSchema,
  platformAdjustSchema,
  playerPagedSchema,
  resetSchema,
} from '../src/lib/validation/credits';

// ---------------------------------------------------------------------------
// computeNewBalance pure helper
// ---------------------------------------------------------------------------

describe('computeNewBalance', () => {
  it('returns ok when delta keeps balance within bounds', () => {
    const result = computeNewBalance(500, 100, 0, 10_000);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.newBalance).toBe(600);
  });

  it('returns ok for negative delta that stays at minimum', () => {
    const result = computeNewBalance(500, -500, 0, 10_000);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.newBalance).toBe(0);
  });

  it('fails when balance would drop below minimum', () => {
    const result = computeNewBalance(100, -200, 0, 10_000);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe('INSUFFICIENT_FUNDS');
  });

  it('allows dropping below minimum when bypassMinimum is true', () => {
    const result = computeNewBalance(100, -200, 0, 10_000, true);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.newBalance).toBe(-100);
  });

  it('fails when balance would exceed maximum', () => {
    const result = computeNewBalance(9_900, 200, 0, 10_000);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe('EXCEEDS_MAXIMUM');
  });

  it('allows returning escrow above maximum when bypassMaximum is true', () => {
    const result = computeNewBalance(9_900, 200, 0, 10_000, false, true);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.newBalance).toBe(10_100);
  });

  it('fails for a zero delta', () => {
    const result = computeNewBalance(500, 0, 0, 10_000);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.code).toBe('ZERO_AMOUNT');
  });
});

// ---------------------------------------------------------------------------
// adminCreditSchema
// ---------------------------------------------------------------------------

describe('adminCreditSchema', () => {
  const validUserId = 'clxxxxxxxxxxxxxxxxxxxxxxx'; // 25-char cuid

  it('accepts a valid payload', () => {
    const result = adminCreditSchema.safeParse({
      userId: validUserId,
      amount: 500,
      reason: 'bonus payment',
    });
    expect(result.success).toBe(true);
  });

  it('rejects amount = 0', () => {
    const result = adminCreditSchema.safeParse({ userId: validUserId, amount: 0, reason: 'x'.repeat(3) });
    expect(result.success).toBe(false);
  });

  it('rejects amount over 1,000,000', () => {
    const result = adminCreditSchema.safeParse({ userId: validUserId, amount: 1_000_001, reason: 'big' });
    expect(result.success).toBe(false);
  });

  it('rejects amount under -1,000,000', () => {
    const result = adminCreditSchema.safeParse({ userId: validUserId, amount: -1_000_001, reason: 'big' });
    expect(result.success).toBe(false);
  });

  it('rejects a reason shorter than 3 characters', () => {
    const result = adminCreditSchema.safeParse({ userId: validUserId, amount: 100, reason: 'ab' });
    expect(result.success).toBe(false);
  });

  it('rejects an idempotency key longer than 64 characters', () => {
    const result = adminCreditSchema.safeParse({
      userId: validUserId,
      amount: 100,
      reason: 'valid reason',
      idempotencyKey: 'x'.repeat(65),
    });
    expect(result.success).toBe(false);
  });

  it('accepts an optional idempotencyKey within 64 chars', () => {
    const result = adminCreditSchema.safeParse({
      userId: validUserId,
      amount: 100,
      reason: 'valid reason',
      idempotencyKey: 'key-abc-123',
    });
    expect(result.success).toBe(true);
  });

  it('rejects a non-cuid userId', () => {
    const result = adminCreditSchema.safeParse({ userId: 'not-a-cuid', amount: 100, reason: 'ok reason' });
    expect(result.success).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// platformAdjustSchema
// ---------------------------------------------------------------------------

describe('platformAdjustSchema', () => {
  it('accepts a valid payload', () => {
    expect(platformAdjustSchema.safeParse({ amount: -50, reason: 'fee deduction' }).success).toBe(true);
  });

  it('rejects zero amount', () => {
    expect(platformAdjustSchema.safeParse({ amount: 0, reason: 'fee' }).success).toBe(false);
  });

  it('rejects short reason', () => {
    expect(platformAdjustSchema.safeParse({ amount: 10, reason: 'ab' }).success).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// resetSchema
// ---------------------------------------------------------------------------

describe('resetSchema', () => {
  const validUserId = 'clxxxxxxxxxxxxxxxxxxxxxxx';

  it('accepts valid payload', () => {
    expect(resetSchema.safeParse({ userId: validUserId, reason: 'admin reset' }).success).toBe(true);
  });

  it('rejects non-cuid userId', () => {
    expect(resetSchema.safeParse({ userId: 'bad', reason: 'reset' }).success).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// playerPagedSchema
// ---------------------------------------------------------------------------

describe('playerPagedSchema', () => {
  it('defaults page to 1 and pageSize to 20', () => {
    const result = playerPagedSchema.safeParse({});
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.page).toBe(1);
      expect(result.data.pageSize).toBe(20);
    }
  });

  it('rejects pageSize over 100', () => {
    expect(playerPagedSchema.safeParse({ page: 1, pageSize: 101 }).success).toBe(false);
  });

  it('rejects page less than 1', () => {
    expect(playerPagedSchema.safeParse({ page: 0, pageSize: 20 }).success).toBe(false);
  });
});
