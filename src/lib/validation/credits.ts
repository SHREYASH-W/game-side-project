import { z } from 'zod';

export const adminCreditSchema = z.object({
  userId: z.string().cuid('userId must be a valid cuid'),
  amount: z
    .number()
    .int('Amount must be an integer')
    .refine((v) => v !== 0, 'Amount must not be zero')
    .refine((v) => Math.abs(v) <= 1_000_000, 'Amount must not exceed 1,000,000'),
  reason: z.string().min(3, 'Reason must be at least 3 characters'),
  idempotencyKey: z.string().max(64, 'Idempotency key must not exceed 64 characters').optional(),
});

export const platformAdjustSchema = z.object({
  amount: z
    .number()
    .int('Amount must be an integer')
    .refine((v) => v !== 0, 'Amount must not be zero'),
  reason: z.string().min(3, 'Reason must be at least 3 characters'),
});

export const resetSchema = z.object({
  userId: z.string().cuid('userId must be a valid cuid'),
  reason: z.string().min(3, 'Reason must be at least 3 characters'),
});

export const playerPagedSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export type AdminCreditInput = z.infer<typeof adminCreditSchema>;
export type PlatformAdjustInput = z.infer<typeof platformAdjustSchema>;
export type ResetInput = z.infer<typeof resetSchema>;
export type PlayerPagedInput = z.infer<typeof playerPagedSchema>;
