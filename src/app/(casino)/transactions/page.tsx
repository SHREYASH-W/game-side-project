import Link from 'next/link';
import { redirect } from 'next/navigation';

import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { formatDateTime } from '@/lib/format';
import { Badge } from '@/components/ui/Badge';
import { Card } from '@/components/ui/Card';

const PAGE_SIZE = 20;

const TX_TYPES = ['ALLOCATION', 'DEDUCTION', 'BET', 'WIN', 'LOSS', 'BONUS', 'RESET'] as const;

const TX_BADGE: Record<string, 'success' | 'warning' | 'danger' | 'info' | 'gold'> = {
  BET: 'danger',
  WIN: 'success',
  LOSS: 'danger',
  ALLOCATION: 'info',
  DEDUCTION: 'warning',
  BONUS: 'gold',
  RESET: 'info',
};

interface TransactionsPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

export default async function TransactionsPage({ searchParams }: TransactionsPageProps) {
  const session = await auth();
  if (!session?.user?.id) redirect('/login');
  const userId = session.user.id;

  const sp = await searchParams;
  const type =
    typeof sp.type === 'string' && sp.type !== '' && (TX_TYPES as readonly string[]).includes(sp.type)
      ? sp.type
      : undefined;
  const from = typeof sp.from === 'string' && sp.from !== '' ? sp.from : undefined;
  const to = typeof sp.to === 'string' && sp.to !== '' ? sp.to : undefined;
  const page = Math.max(1, Number.parseInt(typeof sp.page === 'string' ? sp.page : '1', 10) || 1);

  const where = {
    userId,
    ...(type ? { type: type as never } : {}),
    ...(from || to
      ? {
          createdAt: {
            ...(from ? { gte: new Date(from) } : {}),
            ...(to ? { lte: new Date(`${to}T23:59:59`) } : {}),
          },
        }
      : {}),
  };

  const [items, total] = await Promise.all([
    prisma.creditTransaction.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
    }),
    prisma.creditTransaction.count({ where }),
  ]);

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const pageHref = (target: number) => {
    const params = new URLSearchParams();
    if (type) params.set('type', type);
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    params.set('page', String(target));
    return `/transactions?${params.toString()}`;
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <h1 className="text-2xl font-extrabold uppercase tracking-[0.2em] text-[color:var(--accent)] sm:text-3xl">
          Transactions
        </h1>
        <p className="mt-1 text-xs uppercase tracking-[0.25em] text-[color:var(--text-muted)]">
          Casino / Transaction History
        </p>
      </div>

      {/* Filter bar */}
      <Card className="p-4">
        <form method="GET" action="/transactions" className="flex flex-wrap items-end gap-3">
          <div>
            <label
              htmlFor="tx-type"
              className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-[color:var(--text-muted)]"
            >
              Type
            </label>
            <select
              id="tx-type"
              name="type"
              defaultValue={type ?? ''}
              className="rounded-xl border border-[color:var(--border)] bg-[color:var(--surface)] px-4 py-3 text-sm text-[color:var(--text)] outline-none focus:border-[color:var(--accent)]"
            >
              <option value="">All types</option>
              {TX_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label
              htmlFor="tx-from"
              className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-[color:var(--text-muted)]"
            >
              From
            </label>
            <input
              id="tx-from"
              type="date"
              name="from"
              defaultValue={from ?? ''}
              className="rounded-xl border border-[color:var(--border)] bg-[color:var(--surface)] px-4 py-3 text-sm text-[color:var(--text)] [color-scheme:dark] outline-none focus:border-[color:var(--accent)]"
            />
          </div>
          <div>
            <label
              htmlFor="tx-to"
              className="mb-1.5 block text-xs font-semibold uppercase tracking-wider text-[color:var(--text-muted)]"
            >
              To
            </label>
            <input
              id="tx-to"
              type="date"
              name="to"
              defaultValue={to ?? ''}
              className="rounded-xl border border-[color:var(--border)] bg-[color:var(--surface)] px-4 py-3 text-sm text-[color:var(--text)] [color-scheme:dark] outline-none focus:border-[color:var(--accent)]"
            />
          </div>
          <button
            type="submit"
            className="rounded-xl border border-[color:var(--accent)] bg-[color:var(--surface)] px-5 py-3 text-sm font-medium text-[color:var(--text)] transition hover:border-[rgb(var(--accent-rgb)/0.7)] hover:text-[color:var(--accent)]"
          >
            Apply filters
          </button>
          <Link
            href="/transactions"
            className="px-2 py-3 text-sm font-medium text-[color:var(--accent)] transition hover:bg-[rgb(var(--accent-rgb)/0.08)]"
          >
            Clear
          </Link>
        </form>
      </Card>

      {/* Ledger */}
      <Card className="overflow-hidden">
        {items.length === 0 ? (
          <p className="p-6 text-sm text-[color:var(--text-muted)]">
            No transactions match the current filters.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-[color:var(--border)] text-left text-xs uppercase tracking-wider text-[color:var(--text-muted)]">
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Amount</th>
                  <th className="px-4 py-3">Before</th>
                  <th className="px-4 py-3">After</th>
                  <th className="px-4 py-3">Reason</th>
                  <th className="px-4 py-3">Date</th>
                </tr>
              </thead>
              <tbody>
                {items.map((tx) => (
                  <tr
                    key={tx.id}
                    className="border-b border-[rgb(var(--border-rgb)/0.5)] transition-colors hover:bg-[rgb(var(--surface-rgb)/0.5)]"
                  >
                    <td className="px-4 py-3">
                      <Badge variant={TX_BADGE[tx.type] ?? 'info'}>{tx.type}</Badge>
                    </td>
                    <td
                      className={`px-4 py-3 font-mono font-bold tabular-nums ${
                        tx.amount >= 0 ? 'text-success' : 'text-danger'
                      }`}
                    >
                      {tx.amount >= 0 ? '+' : ''}
                      {tx.amount.toLocaleString('en-US')}
                    </td>
                    <td className="px-4 py-3 font-mono tabular-nums text-[color:var(--text-muted)]">
                      {tx.previousBalance.toLocaleString('en-US')}
                    </td>
                    <td className="px-4 py-3 font-mono tabular-nums text-[color:var(--text)]">
                      {tx.newBalance.toLocaleString('en-US')}
                    </td>
                    <td className="max-w-[180px] truncate px-4 py-3 text-[color:var(--text-muted)]">
                      {tx.reason ?? '—'}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-[color:var(--text-muted)]">
                      {formatDateTime(tx.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <span className="text-sm text-[color:var(--text-muted)]">
          {total.toLocaleString('en-US')} transactions · page {page} / {totalPages}
        </span>
        {totalPages > 1 && (
          <div className="flex items-center gap-3">
            {page > 1 ? (
              <Link
                href={pageHref(page - 1)}
                className="rounded-xl border border-[color:var(--accent)] bg-[color:var(--surface)] px-4 py-2 text-sm font-medium text-[color:var(--text)] transition hover:border-[rgb(var(--accent-rgb)/0.7)] hover:text-[color:var(--accent)]"
              >
                ← Prev
              </Link>
            ) : (
              <span className="rounded-xl border border-[color:var(--border)] px-4 py-2 text-sm text-[rgb(var(--text-muted-rgb)/0.5)]">
                ← Prev
              </span>
            )}
            {page < totalPages ? (
              <Link
                href={pageHref(page + 1)}
                className="rounded-xl border border-[color:var(--accent)] bg-[color:var(--surface)] px-4 py-2 text-sm font-medium text-[color:var(--text)] transition hover:border-[rgb(var(--accent-rgb)/0.7)] hover:text-[color:var(--accent)]"
              >
                Next →
              </Link>
            ) : (
              <span className="rounded-xl border border-[color:var(--border)] px-4 py-2 text-sm text-[rgb(var(--text-muted-rgb)/0.5)]">
                Next →
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
