import { describe, expect, it } from 'vitest';

import {
  adminSetPasswordSchema,
  loginSchema,
  passwordResetConfirmSchema,
  passwordResetSchema,
  registerSchema,
} from '../src/lib/validation/auth';

describe('auth validation schemas', () => {
  it('accepts a valid registration payload', () => {
    const result = registerSchema.safeParse({
      username: 'high_roller',
      email: 'high.roller@parlamentum.local',
      password: 'Jackpot123',
    });
    expect(result.success).toBe(true);
  });

  it('rejects a password shorter than 10 characters', () => {
    const result = registerSchema.safeParse({
      username: 'high_roller',
      email: 'high.roller@parlamentum.local',
      password: 'Ab1',
    });
    expect(result.success).toBe(false);
  });

  it('rejects a password without a digit', () => {
    const result = registerSchema.safeParse({
      username: 'high_roller',
      email: 'high.roller@parlamentum.local',
      password: 'NoDigitsHereAtAll',
    });
    expect(result.success).toBe(false);
  });

  it('rejects a username with invalid characters or bad length', () => {
    const base = {
      email: 'high.roller@parlamentum.local',
      password: 'Jackpot123',
    };
    expect(registerSchema.safeParse({ ...base, username: 'bad-name' }).success).toBe(false);
    expect(registerSchema.safeParse({ ...base, username: 'ab' }).success).toBe(false);
    expect(registerSchema.safeParse({ ...base, username: 'x'.repeat(33) }).success).toBe(false);
  });

  it('rejects malformed emails', () => {
    const result = registerSchema.safeParse({
      username: 'high_roller',
      email: 'not-an-email',
      password: 'Jackpot123',
    });
    expect(result.success).toBe(false);
  });

  it('accepts valid login payloads by username or email', () => {
    expect(loginSchema.safeParse({ identifier: 'owner', password: 'whatever' }).success).toBe(
      true,
    );
    expect(
      loginSchema.safeParse({
        identifier: 'owner@parlamentum.local',
        password: 'whatever',
      }).success,
    ).toBe(true);
  });

  it('rejects empty login payloads', () => {
    expect(loginSchema.safeParse({ identifier: '', password: '' }).success).toBe(false);
  });

  it('accepts password reset requests with any non-empty identifier', () => {
    expect(passwordResetSchema.safeParse({ identifier: 'owner' }).success).toBe(true);
  });

  it('validates reset confirm payloads with the password policy', () => {
    const token = 't'.repeat(40);
    expect(
      passwordResetConfirmSchema.safeParse({ token, newPassword: 'NewPass123' }).success,
    ).toBe(true);
    expect(
      passwordResetConfirmSchema.safeParse({ token, newPassword: 'short1' }).success,
    ).toBe(false);
    expect(
      passwordResetConfirmSchema.safeParse({ token: 'short', newPassword: 'NewPass123' })
        .success,
    ).toBe(false);
  });

  it('applies the password policy to admin-set passwords', () => {
    expect(adminSetPasswordSchema.safeParse({ newPassword: 'AdminPass99' }).success).toBe(true);
    expect(adminSetPasswordSchema.safeParse({ newPassword: 'nodigits' }).success).toBe(false);
  });
});
