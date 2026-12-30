import { NextResponse } from 'next/server';

import { CreditError } from '@/lib/credits';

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
  constructor(max: number) {
    super(`Bet amount exceeds the maximum of ${max}.`);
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
