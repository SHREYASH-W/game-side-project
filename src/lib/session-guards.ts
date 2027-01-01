import { NextResponse } from 'next/server';
import type { Role, User } from '@prisma/client';

import { auth } from './auth';
import { prisma } from './prisma';

export type GuardSuccess = { user: User; response?: undefined };
export type GuardFailure = { user?: undefined; response: NextResponse };

export type GuardResult = GuardSuccess | GuardFailure;

export function isAdminRole(role: Role | string | null | undefined): boolean {
  return role === 'OWNER' || role === 'ADMIN';
}

export function isOwnerRole(role: Role | string | null | undefined): boolean {
  return role === 'OWNER';
}

function unauthenticated(): NextResponse {
  return NextResponse.json({ error: 'unauthenticated' }, { status: 401 });
}

function forbidden(message: string): NextResponse {
  return NextResponse.json({ error: message }, { status: 403 });
}

async function currentUser(): Promise<{ user?: User; response?: NextResponse }> {
  const session = await auth();
  const id = session?.user?.id;
  if (!id) return { response: unauthenticated() };
  const user = await prisma.user.findUnique({ where: { id } });
  if (!user) return { response: unauthenticated() };
  return { user };
}

/**
 * Returns the authenticated OWNER or ADMIN user row, or a 401/403 JSON
 * response the route handler should return directly. Always re-checks the
 * database so a revoked administrator loses API access immediately.
 */
export async function requireAdmin(): Promise<GuardResult> {
  const { user, response } = await currentUser();
  if (!user) return { response: response! };
  if (!isAdminRole(user.role)) {
    return { response: forbidden('admin_role_required') };
  }
  return { user };
}

/**
 * Returns the authenticated OWNER user row. Used for owner-only operations
 * such as administrator promotion/revocation. ADMIN and PLAYER are rejected.
 */
export async function requireOwner(): Promise<GuardResult> {
  const { user, response } = await currentUser();
  if (!user) return { response: response! };
  if (!isOwnerRole(user.role)) {
    return { response: forbidden('owner_role_required') };
  }
  return { user };
}

/**
 * Returns the authenticated user row for any signed-in OWNER, ADMIN or
 * APPROVED player, or a 401/403 JSON response the route handler should return
 * directly. Re-checks the database so suspended/banned users lose access
 * immediately even with a still-valid JWT.
 */
export async function requirePlayer(): Promise<GuardResult> {
  const { user, response } = await currentUser();
  if (!user) return { response: response! };
  if (!isAdminRole(user.role) && user.status !== 'APPROVED') {
    return { response: forbidden('account_not_approved') };
  }
  return { user };
}

/**
 * True when the given user is the single protected OWNER account that must
 * never be suspended, banned, rejected or demoted through normal dashboards.
 */
export function isPrimaryOwner(user: Pick<User, 'role' | 'username'>): boolean {
  if (user.role === 'OWNER') return true;
  // Defensive fallback for any deployment that has not promoted the seeded
  // admin account yet: the configured ADMIN_USERNAME remains protected.
  const ownerUsername = process.env.ADMIN_USERNAME;
  return Boolean(ownerUsername && user.role === 'ADMIN' && user.username === ownerUsername);
}
