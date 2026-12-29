import { z } from 'zod';

export const passwordSchema = z
  .string()
  .min(10, 'Password must be at least 10 characters long')
  .regex(/[A-Za-z]/, 'Password must contain at least one letter')
  .regex(/[0-9]/, 'Password must contain at least one digit');

export const usernameSchema = z
  .string()
  .min(3, 'Username must be at least 3 characters long')
  .max(32, 'Username must be at most 32 characters long')
  .regex(/^[a-zA-Z0-9_]+$/, 'Username may only contain letters, digits and underscores');

export const registerSchema = z.object({
  username: usernameSchema,
  email: z.string().email('A valid email address is required'),
  password: passwordSchema,
});

export const loginSchema = z.object({
  identifier: z.string().min(1, 'Username or email is required'),
  password: z.string().min(1, 'Password is required'),
});

export const passwordResetSchema = z.object({
  identifier: z.string().min(1, 'Username or email is required'),
});

export const passwordResetConfirmSchema = z.object({
  token: z.string().min(20, 'Reset token is required'),
  newPassword: passwordSchema,
});

export const adminSetPasswordSchema = z.object({
  newPassword: passwordSchema,
});

export const profileUpdateSchema = z.object({
  displayName: z.string().min(2, 'Display name must be at least 2 characters').max(32).optional(),
  avatar: z.string().max(2048).optional(),
});

export const statusActionSchema = z.object({
  action: z.enum(['approve', 'reject', 'suspend', 'ban', 'reactivate']),
});

export const bulkStatusActionSchema = z.object({
  userIds: z.array(z.string().min(1)).min(1).max(200),
  action: z.enum(['approve', 'reject', 'suspend', 'ban', 'reactivate']),
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type PasswordResetInput = z.infer<typeof passwordResetSchema>;
export type PasswordResetConfirmInput = z.infer<typeof passwordResetConfirmSchema>;
export type AdminSetPasswordInput = z.infer<typeof adminSetPasswordSchema>;
export type ProfileUpdateInput = z.infer<typeof profileUpdateSchema>;
export type StatusActionInput = z.infer<typeof statusActionSchema>;
export type BulkStatusActionInput = z.infer<typeof bulkStatusActionSchema>;
