import { NextResponse } from 'next/server';

import { CreditError } from '@/lib/credits';
import type { BetGateDecision } from '@/lib/risk';

import { GameDisabledError } from './config';

// ---------------------------------------------------------------------------
// Game-specific errors
// ---------------------------------------------------------------------------

export class BetTooSmallError extends Error {
  constructor(min: number) {
    super(`Bet amount is below the minimum of ${min}.`);
    this.name = 'BetTooSmallError';
  }
}

export class BetTooLargeError extends Error {
  constructor(max?: number) {
    super(`Bet amount exceeds the maximum${max !== undefined ? ` of ${max}` : ''}.`);
    this.name = 'BetTooLargeError';
  }
}

export class InsufficientFundsError extends Error {
  constructor() {
    super('Insufficient funds to place this bet.');
    this.name = 'InsufficientFundsError';
  }
}

export class InvalidStateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidStateError';
  }
}

export class BetExposureError extends Error {
  constructor(reason: string) {
    super(reason);
    this.name = 'BetExposureError';
  }
}

/**
 * Translates a RiskEngine bet-gate rejection into the error class that keeps
 * the client-facing error code contract: insufficient funds stays
 * `insufficient_funds`, an oversized stake stays `bet_too_large`, and only
 * genuine exposure rejections surface as `bet_exposure`.
 */
export function betGateError(result: BetGateDecision): Error {
  if (result.code === 'insufficient_funds') {
    return new InsufficientFundsError();
  }
  if (result.code === 'bet_too_large') {
    return new BetTooLargeError();
  }
  return new BetExposureError(result.reason ?? 'Bet rejected by the risk engine.');
}

// ---------------------------------------------------------------------------
// Error → HTTP response mapper
// ---------------------------------------------------------------------------

export function mapGameError(err: unknown): NextResponse {
  if (err instanceof GameDisabledError) {
    return NextResponse.json({ error: 'game_disabled', message: err.message }, { status: 403 });
  }

  if (err instanceof BetTooSmallError) {
    return NextResponse.json({ error: 'bet_too_small', message: err.message }, { status: 400 });
  }

  if (err instanceof BetTooLargeError) {
    return NextResponse.json({ error: 'bet_too_large', message: err.message }, { status: 400 });
  }

  if (err instanceof InsufficientFundsError) {
    return NextResponse.json({ error: 'insufficient_funds', message: err.message }, { status: 400 });
  }

  if (err instanceof InvalidStateError) {
    return NextResponse.json({ error: 'invalid_state', message: err.message }, { status: 409 });
  }

  if (err instanceof BetExposureError) {
    return NextResponse.json({ error: 'bet_exposure', message: err.message }, { status: 400 });
  }

  if (err instanceof CreditError) {
    if (err.code === 'INSUFFICIENT_FUNDS') {
      return NextResponse.json({ error: 'insufficient_funds', message: err.message }, { status: 400 });
    }
    if (err.code === 'DUPLICATE_IDEMPOTENCY_KEY') {
      return NextResponse.json({ error: 'duplicate_request', message: err.message }, { status: 409 });
    }
    return NextResponse.json({ error: 'credit_error', code: err.code, message: err.message }, { status: 400 });
  }

  console.error('[GameError]', err);
  return NextResponse.json({ error: 'internal_error' }, { status: 500 });
}
