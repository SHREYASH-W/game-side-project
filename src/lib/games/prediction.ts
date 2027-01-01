/**
 * Pure mathematics for the Parlamentum Prediction pari-mutuel game.
 *
 * All pools and stakes are whole gold integers. House commission is converted
 * to millionths so the fee calculation uses exact integer arithmetic instead of
 * binary floating point:
 *
 *   HOUSE_FEE          = floor(TOTAL_POOL × COMMISSION_RATE)
 *   DISTRIBUTABLE_POOL = TOTAL_POOL − HOUSE_FEE
 *   winning payout_i   = DISTRIBUTABLE_POOL × STAKE_i / TOTAL_WINNING_POOL
 *
 * Payouts are rounded DOWN to whole gold, then any leftover gold from the
 * integer division is distributed one gold at a time by largest fractional
 * remainder (ties broken deterministically by bet id). This guarantees the
 * entire distributable pool is paid out while each payout differs from exact
 * proportional mathematics by less than one gold.
 */

export type PredictionSide = 'YES' | 'NO';
export type PredictionEventStatus =
  | 'DRAFT'
  | 'OPEN'
  | 'PAUSED'
  | 'CLOSED'
  | 'RESOLVING'
  | 'SETTLED'
  | 'VOID';

export const PREDICTION_SIDES: readonly PredictionSide[] = ['YES', 'NO'];

export const MIN_COMMISSION_RATE = 0.02;
export const MAX_COMMISSION_RATE = 0.08;
export const DEFAULT_COMMISSION_RATE = 0.04;

const RATE_SCALE = 1_000_000n;

export class PredictionMathError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PredictionMathError';
  }
}

function assertNonNegativeInteger(value: number, label: string): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new PredictionMathError(`${label} must be a non-negative integer.`);
  }
}

export function isValidCommissionRate(rate: number): boolean {
  return Number.isFinite(rate) && rate >= MIN_COMMISSION_RATE && rate <= MAX_COMMISSION_RATE;
}

export function assertValidCommissionRate(rate: number): void {
  if (!isValidCommissionRate(rate)) {
    throw new PredictionMathError(
      `Commission rate must be between ${MIN_COMMISSION_RATE * 100}% and ${MAX_COMMISSION_RATE * 100}%.`,
    );
  }
}

export function commissionRateToMicros(rate: number): bigint {
  assertValidCommissionRate(rate);
  return BigInt(Math.round(rate * 1_000_000));
}

/** HOUSE_FEE = floor(TOTAL_POOL × COMMISSION_RATE), in whole gold. */
export function calculateHouseFee(totalPool: number, commissionRate: number): number {
  assertNonNegativeInteger(totalPool, 'Total pool');
  const micros = commissionRateToMicros(commissionRate);
  const fee = (BigInt(totalPool) * micros) / RATE_SCALE;
  return Number(fee);
}

export interface PoolBreakdown {
  yesPool: number;
  noPool: number;
  totalPool: number;
  houseFee: number;
  distributablePool: number;
  commissionRate: number;
}

/** Current pool totals and the disclosed commission split. */
export function computePoolBreakdown(
  yesPool: number,
  noPool: number,
  commissionRate: number,
): PoolBreakdown {
  assertNonNegativeInteger(yesPool, 'YES pool');
  assertNonNegativeInteger(noPool, 'NO pool');
  assertValidCommissionRate(commissionRate);
  const totalPool = yesPool + noPool;
  const houseFee = calculateHouseFee(totalPool, commissionRate);
  return {
    yesPool,
    noPool,
    totalPool,
    houseFee,
    distributablePool: totalPool - houseFee,
    commissionRate,
  };
}

/**
 * Gross return per 1 gold wagered on a side if that side wins, including the
 * returned stake. Returns null when the side has no stake yet.
 */
export function sideMultiplier(sidePool: number, distributablePool: number): number | null {
  assertNonNegativeInteger(sidePool, 'Side pool');
  assertNonNegativeInteger(distributablePool, 'Distributable pool');
  if (sidePool <= 0) return null;
  return distributablePool / sidePool;
}

export interface StakeEstimateInput {
  stake: number;
  sidePool: number;
  otherPool: number;
  commissionRate: number;
}

export interface StakeEstimate {
  stake: number;
  yesPoolAfter: number;
  noPoolAfter: number;
  totalPool: number;
  houseFee: number;
  distributablePool: number;
  sidePoolAfter: number;
  /** Gross return per gold if the chosen side wins (includes stake). */
  multiplier: number;
  /** Whole-gold gross payout estimate, including the returned stake. */
  estimatedPayout: number;
}

/**
 * Estimate the gross payout for a prospective YES/NO stake using the current
 * pools plus the new stake. Estimates naturally change as other bets arrive.
 */
export function estimateStakePayout(
  input: StakeEstimateInput,
  side: PredictionSide,
): StakeEstimate {
  assertNonNegativeInteger(input.stake, 'Stake');
  assertNonNegativeInteger(input.sidePool, 'Side pool');
  assertNonNegativeInteger(input.otherPool, 'Other pool');
  assertValidCommissionRate(input.commissionRate);
  if (input.stake <= 0) throw new PredictionMathError('Stake must be greater than zero.');

  const totalPool = input.sidePool + input.otherPool + input.stake;
  const houseFee = calculateHouseFee(totalPool, input.commissionRate);
  const distributablePool = totalPool - houseFee;
  const sidePoolAfter = input.sidePool + input.stake;
  const estimatedPayout = Number(
    (BigInt(distributablePool) * BigInt(input.stake)) / BigInt(sidePoolAfter),
  );

  return {
    stake: input.stake,
    yesPoolAfter: side === 'YES' ? sidePoolAfter : input.otherPool,
    noPoolAfter: side === 'NO' ? sidePoolAfter : input.otherPool,
    totalPool,
    houseFee,
    distributablePool,
    sidePoolAfter,
    multiplier: distributablePool / sidePoolAfter,
    estimatedPayout,
  };
}

export interface StakeEntry {
  id: string;
  stake: number;
}

/**
 * Largest-remainder proportional allocation. The sum of returned payouts is
 * always exactly `distributablePool`.
 */
export function allocateProportionalPayouts(
  entries: readonly StakeEntry[],
  distributablePool: number,
): Map<string, number> {
  assertNonNegativeInteger(distributablePool, 'Distributable pool');
  if (entries.length === 0) return new Map();

  const seen = new Set<string>();
  let totalStake = 0;
  for (const entry of entries) {
    if (!entry.id) throw new PredictionMathError('Stake entry requires an id.');
    if (seen.has(entry.id)) throw new PredictionMathError(`Duplicate stake entry id: ${entry.id}`);
    seen.add(entry.id);
    if (!Number.isSafeInteger(entry.stake) || entry.stake <= 0) {
      throw new PredictionMathError('Winning stake must be a positive integer.');
    }
    totalStake += entry.stake;
  }
  if (!Number.isSafeInteger(totalStake) || totalStake <= 0) {
    throw new PredictionMathError('Total winning stake must be a positive safe integer.');
  }

  const bigPool = BigInt(distributablePool);
  const bigTotal = BigInt(totalStake);

  const rows = entries.map((entry, index) => {
    const product = bigPool * BigInt(entry.stake);
    return {
      id: entry.id,
      index,
      base: Number(product / bigTotal),
      remainder: product % bigTotal,
    };
  });

  const leftover = distributablePool - rows.reduce((sum, row) => sum + row.base, 0);
  const order = [...rows].sort((a, b) => {
    if (a.remainder !== b.remainder) return a.remainder > b.remainder ? -1 : 1;
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
  });

  for (let i = 0; i < leftover; i += 1) {
    order[i % order.length].base += 1;
  }

  const result = new Map<string, number>();
  for (const row of rows) result.set(row.id, row.base);
  return result;
}

export interface SettlementCalculation {
  outcome: PredictionSide | 'VOID';
  refunded: boolean;
  yesPool: number;
  noPool: number;
  totalPool: number;
  commissionRate: number;
  houseFee: number;
  distributablePool: number;
  totalWinningStake: number;
  paidOutTotal: number;
  refundedTotal: number;
  /** Payout per accepted bet id. Void/refund settlements pay each stake back. */
  payouts: Map<string, number>;
}

export interface SettlementInput {
  yesBets: readonly StakeEntry[];
  noBets: readonly StakeEntry[];
  commissionRate: number;
  resolution: PredictionSide | 'VOID';
}

function sumStakes(entries: readonly StakeEntry[]): number {
  return entries.reduce((sum, entry) => sum + entry.stake, 0);
}

/**
 * Full pari-mutuel settlement math for a resolved YES/NO event or a void
 * event. Void events and events with no winning positions refund every
 * accepted stake and charge zero commission.
 */
export function calculateSettlement(input: SettlementInput): SettlementCalculation {
  assertValidCommissionRate(input.commissionRate);
  if (input.resolution !== 'YES' && input.resolution !== 'NO' && input.resolution !== 'VOID') {
    throw new PredictionMathError('Resolution must be YES, NO or VOID.');
  }

  const yesPool = sumStakes(input.yesBets);
  const noPool = sumStakes(input.noBets);
  const totalPool = yesPool + noPool;
  const allEntries = [...input.yesBets, ...input.noBets];
  const payouts = new Map<string, number>();

  const refundAll = (): SettlementCalculation => {
    for (const entry of allEntries) payouts.set(entry.id, entry.stake);
    return {
      outcome: input.resolution,
      refunded: true,
      yesPool,
      noPool,
      totalPool,
      commissionRate: input.commissionRate,
      houseFee: 0,
      distributablePool: totalPool,
      totalWinningStake: 0,
      paidOutTotal: 0,
      refundedTotal: totalPool,
      payouts,
    };
  };

  if (input.resolution === 'VOID') return refundAll();

  const winningEntries = input.resolution === 'YES' ? input.yesBets : input.noBets;
  const totalWinningStake = sumStakes(winningEntries);
  if (totalWinningStake === 0) return refundAll();

  const houseFee = calculateHouseFee(totalPool, input.commissionRate);
  const distributablePool = totalPool - houseFee;
  const winningPayouts = allocateProportionalPayouts(winningEntries, distributablePool);

  for (const entry of allEntries) {
    payouts.set(entry.id, winningPayouts.get(entry.id) ?? 0);
  }
  const paidOutTotal = [...winningPayouts.values()].reduce((sum, value) => sum + value, 0);

  return {
    outcome: input.resolution,
    refunded: false,
    yesPool,
    noPool,
    totalPool,
    commissionRate: input.commissionRate,
    houseFee,
    distributablePool,
    totalWinningStake,
    paidOutTotal,
    refundedTotal: 0,
    payouts,
  };
}

/** Format the disclosed commission as a compact percentage string. */
export function formatCommissionPercent(rate: number): string {
  return `${Number((rate * 100).toFixed(2))}%`;
}
