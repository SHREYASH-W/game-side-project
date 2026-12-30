import { NextResponse } from 'next/server';

import { dayKey } from '@/lib/analytics';
import { prisma } from '@/lib/prisma';
import { requireAdmin } from '@/lib/session-guards';

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Daily house performance for the last 30 days, bucketed by UTC calendar day
 * of the ledger row's createdAt. Poker stack-refund flows are excluded so a
 * refund never shows up as a paid-out day. Days without any ledger activity
 * are zero-filled so chart series stay continuous.
 */
export async function GET() {
  const guard = await requireAdmin();
  if (guard.response) return guard.response;

  const since = new Date(Date.now() - 29 * DAY_MS);

  const rows = await prisma.creditTransaction.findMany({
    where: {
      createdAt: { gte: since },
      type: { in: ['BET', 'WIN'] },
      reason: { not: { startsWith: 'poker' } },
    },
    select: { amount: true, type: true, createdAt: true },
    orderBy: { createdAt: 'asc' },
  });

  const dailyMap = new Map<string, { wagered: number; paidOut: number }>();
  for (let offset = 29; offset >= 0; offset -= 1) {
    dailyMap.set(dayKey(new Date(Date.now() - offset * DAY_MS)), {
      wagered: 0,
      paidOut: 0,
    });
  }

  for (const row of rows) {
    const bucket = dailyMap.get(dayKey(row.createdAt));
    if (!bucket) continue;
    if (row.type === 'BET') {
      bucket.wagered += Math.abs(row.amount);
    } else {
      bucket.paidOut += Math.abs(row.amount);
    }
  }

  const daily = Array.from(dailyMap.entries()).map(([date, data]) => ({
    date,
    wagered: data.wagered,
    paidOut: data.paidOut,
  }));

  return NextResponse.json({ daily });
}
