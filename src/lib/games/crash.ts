import { createHash, createHmac, randomBytes } from 'crypto';

export function createCrashSeed(): string {
  return randomBytes(32).toString('hex');
}

export function crashSeedCommitment(seed: string): string {
  return createHash('sha256').update(seed, 'hex').digest('hex');
}

/**
 * HMAC-SHA256 commit/reveal point. The result is generated before betting
 * opens, remains private server-side during play, and is capped downward.
 */
export function deriveCrashPoint(
  seed: string,
  roundId: string,
  houseEdge = 0.02,
  maxMultiplier = 1000,
): number {
  if (!Number.isFinite(houseEdge) || houseEdge < 0 || houseEdge >= 1) throw new Error('Invalid crash house edge.');
  if (!Number.isFinite(maxMultiplier) || maxMultiplier < 1) throw new Error('Invalid maximum multiplier.');
  const digest = createHmac('sha256', Buffer.from(seed, 'hex'))
    .update(`flightline:v1:${roundId}:0`)
    .digest();
  const random53 = digest.readBigUInt64BE(0) >> 11n;
  const uniform = Number(random53) / 0x20_0000_0000_0000;
  const point = (1 - houseEdge) / (1 - uniform);
  return Math.min(point, maxMultiplier);
}

export function multiplierAt(startedAt: Date, now: Date, growthRate: number): number {
  if (!Number.isFinite(growthRate) || growthRate <= 0) throw new Error('Growth rate must be positive.');
  const elapsedSeconds = Math.max(0, (now.getTime() - startedAt.getTime()) / 1000);
  const raw = Math.exp(growthRate * elapsedSeconds);
  return Math.floor(raw * 100) / 100;
}

export function secondsUntilCrash(crashPoint: number, growthRate: number): number {
  if (crashPoint < 1) return 0;
  return Math.max(0, Math.log(crashPoint) / growthRate);
}

export function probabilityToReach(targetMultiplier: number, houseEdge = 0.02): number {
  if (!Number.isFinite(targetMultiplier) || targetMultiplier < 1) throw new Error('Target must be at least 1.00x.');
  if (!Number.isFinite(houseEdge) || houseEdge < 0 || houseEdge >= 1) throw new Error('Invalid house edge.');
  return (1 - houseEdge) / targetMultiplier;
}

export function crashCashoutPayout(stake: number, multiplier: number): number {
  if (!Number.isSafeInteger(stake) || stake <= 0) throw new Error('Stake must be a positive integer.');
  if (!Number.isFinite(multiplier) || multiplier < 1) throw new Error('Cashout multiplier must be at least 1.00x.');
  return Math.floor(stake * multiplier);
}
