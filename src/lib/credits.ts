import type { TxType } from '@prisma/client';

import { prisma } from './prisma';

// ---------------------------------------------------------------------------
// Error types
// ---------------------------------------------------------------------------

export type CreditErrorCode =
  | 'INSUFFICIENT_FUNDS'
  | 'EXCEEDS_MAXIMUM'
  | 'BELOW_MINIMUM'
  | 'DUPLICATE_IDEMPOTENCY_KEY'
  | 'ZERO_AMOUNT'
  | 'USER_NOT_FOUND';

export class CreditError extends Error {
  constructor(
    public readonly code: CreditErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'CreditError';
  }
}

// ---------------------------------------------------------------------------
// Pure helper (testable without DB)
// ---------------------------------------------------------------------------

export function computeNewBalance(
  balance: number,
  delta: number,
  min: number,
  max: number,
  bypassMinimum = false,
): { ok: true; newBalance: number } | { ok: false; code: CreditErrorCode; message: string } {
  if (delta === 0) {
    return { ok: false, code: 'ZERO_AMOUNT', message: 'Amount must not be zero.' };
  }
  const newBalance = balance + delta;
  if (!bypassMinimum && newBalance < min) {
    return {
      ok: false,
      code: 'INSUFFICIENT_FUNDS',
      message: `Balance would drop below minimum (${min}). Current: ${balance}, delta: ${delta}.`,
    };
  }
  if (newBalance > max) {
    return {
      ok: false,
      code: 'EXCEEDS_MAXIMUM',
      message: `Balance would exceed maximum (${max}). Current: ${balance}, delta: ${delta}.`,
    };
  }
  return { ok: true, newBalance };
}

// ---------------------------------------------------------------------------
// Adjust options
// ---------------------------------------------------------------------------

export interface AdjustOptions {
  userId: string;
  amount: number; // non-zero signed integer
  type: TxType;
  reason: string;
  adminId?: string;
  idempotencyKey?: string;
  bypassMinimum?: boolean;
}

export interface AdjustResult {
  transactionId: string;
  previousBalance: number;
  newBalance: number;
  duplicate?: boolean;
}

// ---------------------------------------------------------------------------
// Platform settings helpers
// ---------------------------------------------------------------------------

async function getSetting(key: string, fallback: number): Promise<number> {
  const row = await prisma.platformSetting.findUnique({ where: { key } });
  if (!row) return fallback;
  const val = row.value;
  if (typeof val === 'number') return val;
  if (typeof val === 'string') return parseInt(val, 10) || fallback;
  return fallback;
}

// ---------------------------------------------------------------------------
// Core CreditService
// ---------------------------------------------------------------------------

export const CreditService = {
  /**
   * Adjust a user's credit balance atomically.
   * Uses a serializable transaction to prevent races.
   */
  async adjust(opts: AdjustOptions): Promise<AdjustResult> {
    const { userId, amount, type, reason, adminId, idempotencyKey, bypassMinimum } = opts;

    if (amount === 0) {
      throw new CreditError('ZERO_AMOUNT', 'Amount must not be zero.');
    }

    return prisma.$transaction(
      async (tx) => {
        // --- idempotency check ---
        if (idempotencyKey) {
          const existing = await tx.creditTransaction.findUnique({
            where: { idempotencyKey },
          });
          if (existing) {
            return {
              transactionId: existing.id,
              previousBalance: existing.previousBalance,
              newBalance: existing.newBalance,
              duplicate: true,
            };
          }
        }

        // --- row-level lock via SELECT ... FOR UPDATE ---
        const rows = await tx.$queryRaw<{ balance: number }[]>`
          SELECT balance FROM "CreditBalance"
          WHERE "userId" = ${userId}
          FOR UPDATE
        `;

        if (rows.length === 0) {
          throw new CreditError('USER_NOT_FOUND', `No CreditBalance found for user ${userId}.`);
        }

        const previousBalance = rows[0].balance;

        // --- fetch platform limits ---
        const minBalance = await getSetting('minimumBalance', 0);
        const maxBalance = await getSetting('maximumBalance', 10_000_000);

        // --- bounds check ---
        const check = computeNewBalance(previousBalance, amount, minBalance, maxBalance, bypassMinimum);
        if (!check.ok) {
          throw new CreditError(check.code, check.message);
        }
        const { newBalance } = check;

        // --- update balance ---
        await tx.creditBalance.update({
          where: { userId },
          data: { balance: newBalance },
        });

        // --- update PlayerProfile stats ---
        if (type === 'BET') {
          await tx.playerProfile.update({
            where: { userId },
            data: { totalWagered: { increment: Math.abs(amount) } },
          });
        } else if (type === 'WIN') {
          // Poker-prefixed WIN rows are stack-refund flows (reasons carrying
          // the 'poker' prefix are excluded from the bankroll profit base and
          // from player win statistics), so they must not inflate totalWon.
          const isPokerLedgerRow = (reason ?? '').startsWith('poker');
          if (!isPokerLedgerRow) {
            await tx.playerProfile.update({
              where: { userId },
              data: { totalWon: { increment: Math.abs(amount) } },
            });
          }
        }

        // --- write ledger row ---
        const ledger = await tx.creditTransaction.create({
          data: {
            userId,
            amount,
            type,
            previousBalance,
            newBalance,
            adminId: adminId ?? null,
            reason,
            idempotencyKey: idempotencyKey ?? null,
          },
        });

        return { transactionId: ledger.id, previousBalance, newBalance };
      },
      { isolationLevel: 'Serializable' },
    );
  },

  // -------------------------------------------------------------------------
  // Convenience wrappers
  // -------------------------------------------------------------------------

  async allocate(opts: Omit<AdjustOptions, 'type'>): Promise<AdjustResult> {
    return CreditService.adjust({ ...opts, type: 'ALLOCATION' });
  },

  async deduct(opts: Omit<AdjustOptions, 'type'>): Promise<AdjustResult> {
    // amount should be negative for a deduction; normalise if caller passes positive
    const amount = opts.amount > 0 ? -opts.amount : opts.amount;
    return CreditService.adjust({ ...opts, amount, type: 'DEDUCTION' });
  },

  async resetBalance(userId: string, adminId: string, reason: string): Promise<AdjustResult> {
    const initial = await getSetting('initialRegistrationCredits', 1000);

    return prisma.$transaction(
      async (tx) => {
        const rows = await tx.$queryRaw<{ balance: number }[]>`
          SELECT balance FROM "CreditBalance"
          WHERE "userId" = ${userId}
          FOR UPDATE
        `;
        if (rows.length === 0) {
          throw new CreditError('USER_NOT_FOUND', `No CreditBalance found for user ${userId}.`);
        }
        const previousBalance = rows[0].balance;
        const delta = initial - previousBalance;

        await tx.creditBalance.update({
          where: { userId },
          data: { balance: initial },
        });

        const ledger = await tx.creditTransaction.create({
          data: {
            userId,
            amount: delta,
            type: 'RESET',
            previousBalance,
            newBalance: initial,
            adminId,
            reason,
          },
        });

        return { transactionId: ledger.id, previousBalance, newBalance: initial };
      },
      { isolationLevel: 'Serializable' },
    );
  },

  /**
   * Apply the same signed delta to every APPROVED player in a single DB
   * transaction. Returns the count of affected players.
   */
  async platformAdjust(opts: {
    amount: number;
    reason: string;
    adminId: string;
  }): Promise<{ affected: number }> {
    const { amount, reason, adminId } = opts;

    if (amount === 0) {
      throw new CreditError('ZERO_AMOUNT', 'Amount must not be zero.');
    }

    const minBalance = await getSetting('minimumBalance', 0);
    const maxBalance = await getSetting('maximumBalance', 10_000_000);

    const players = await prisma.user.findMany({
      where: { status: 'APPROVED', role: 'PLAYER' },
      select: { id: true },
    });

    if (players.length === 0) return { affected: 0 };

    await prisma.$transaction(
      async (tx) => {
        for (const player of players) {
          const rows = await tx.$queryRaw<{ balance: number }[]>`
            SELECT balance FROM "CreditBalance"
            WHERE "userId" = ${player.id}
            FOR UPDATE
          `;
          if (rows.length === 0) continue;

          const previousBalance = rows[0].balance;
          const check = computeNewBalance(previousBalance, amount, minBalance, maxBalance);
          if (!check.ok) continue; // skip players who would violate bounds

          const { newBalance } = check;

          await tx.creditBalance.update({
            where: { userId: player.id },
            data: { balance: newBalance },
          });

          await tx.creditTransaction.create({
            data: {
              userId: player.id,
              amount,
              type: amount > 0 ? 'ALLOCATION' : 'DEDUCTION',
              previousBalance,
              newBalance,
              adminId,
              reason,
            },
          });
        }
      },
      { isolationLevel: 'Serializable' },
    );

    return { affected: players.length };
  },
};
