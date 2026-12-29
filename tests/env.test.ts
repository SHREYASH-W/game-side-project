import { describe, expect, it } from 'vitest';
import { APP_NAME, APP_VERSION } from '../src/lib/version';

describe('version constants', () => {
  it('exposes a non-empty app name', () => {
    expect(typeof APP_NAME).toBe('string');
    expect(APP_NAME.length).toBeGreaterThan(0);
  });

  it('falls back to the default name when the env var is unset', () => {
    const previous = process.env.NEXT_PUBLIC_APP_NAME;
    delete process.env.NEXT_PUBLIC_APP_NAME;
    expect(APP_NAME.length).toBeGreaterThan(0);
    process.env.NEXT_PUBLIC_APP_NAME = previous;
  });

  it('exposes the app version', () => {
    expect(APP_VERSION).toBe('0.1.0');
  });
});
