import { NextResponse } from 'next/server';
import type { User } from '@prisma/client';

import { auth } from './auth';
import { prisma } from './prisma';

export type GuardSuccess = { user: User; response?: undefined };
export type GuardFailure = { user?: undefined; response: NextResponse };

export type GuardResult = GuardSuccess | GuardFailure;

function unauthenticated(): NextResponse {
  return NextResponse.json({ error: 'unauthenticated' }, { status: 401 });
}

function forbidden(message: string): NextResponse {
  return NextResponse.json({ error: message }, { status: 403 });
}

/**
 * Returns the authenticated ADMIN user row, or a 401/403 JSON response the
 * route handler should return directly.
 */
export async function requireAdmin(): Promise<GuardResult> {
  const session = await auth();
  const id = session?.user?.id;
  if (!id) {
    return { response: unauthenticated() };
  }

  const user = await prisma.user.findUnique({ where: { id } });
  if (!user) {
    return { response: unauthenticated() };
  }
  if (user.role !== 'ADMIN') {
    return { response: forbidden('admin_role_required') };
  }
  return { user };
}

/**
 * Returns the authenticated user row for any signed-in ADMIN or APPROVED
 * player, or a 401/403 JSON response the route handler should return
 * directly. Re-checks the database so suspended/banned users lose access
 * immediately even with a still-valid JWT.
 */
export async function requirePlayer(): Promise<GuardResult> {
  const session = await auth();
  const id = session?.user?.id;
  if (!id) {
    return { response: unauthenticated() };
  }

  const user = await prisma.user.findUnique({ where: { id } });
  if (!user) {
    return { response: unauthenticated() };
  }
  if (user.role !== 'ADMIN' && user.status !== 'APPROVED') {
    return { response: forbidden('account_not_approved') };
  }
  return { user };
}

/**
 * True when the given user is the single seeded owner account that must never
 * be suspended, banned, rejected or demoted.
 */
export function isPrimaryOwner(user: User): boolean {
  if (user.role !== 'ADMIN') return false;
  const ownerUsername = process.env.ADMIN_USERNAME;
  if (ownerUsername) return user.username === ownerUsername;
  return true;
}
