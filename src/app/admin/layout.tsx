import Link from 'next/link';
import { redirect } from 'next/navigation';

import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { ThemeSwitcher } from '@/components/ui/ThemeSwitcher';

const NAV_LINKS = [
  { href: '/admin', label: 'Overview', exact: true },
  { href: '/admin/players', label: 'Players' },
  { href: '/admin/games', label: 'Games' },
  { href: '/admin/financials', label: 'Financials' },
  { href: '/admin/analytics', label: 'Analytics' },
  { href: '/admin/audit', label: 'Audit Log' },
  { href: '/admin/credits/requests', label: 'Credit Requests' },
];

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const session = await auth();
  if (!session?.user?.id) redirect('/login');

  const user = await prisma.user.findUnique({
    where: { id: session.user.id },
    select: { id: true, username: true, role: true },
  });

  if (!user || user.role !== 'ADMIN') redirect('/casino');

  return (
    <div className="flex min-h-screen" style={{ background: 'var(--bg)' }}>
      {/* Sidebar */}
      <aside className="w-56 shrink-0 border-r border-[color:var(--border)] flex flex-col" style={{ background: 'var(--bg-secondary)' }}>
        <div className="px-6 py-5 border-b border-[color:var(--border)]">
          <span className="text-lg font-bold tracking-widest" style={{ color: 'var(--accent)' }}>
            ADMIN
          </span>
        </div>
        <nav className="flex-1 py-4">
          {NAV_LINKS.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="flex items-center px-6 py-3 text-sm font-medium text-[color:var(--text-muted)] hover:text-[color:var(--text)] hover:bg-[rgb(var(--surface-rgb)/0.6)] transition-colors"
            >
              {link.label}
            </Link>
          ))}
        </nav>
        <div className="px-6 py-4 border-t border-[color:var(--border)]">
          <Link
            href="/casino"
            className="text-xs text-[color:var(--text-muted)] hover:text-[color:var(--text)] transition-colors"
          >
            ← Back to Casino
          </Link>
        </div>
      </aside>

      {/* Main area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top bar */}
        <header className="sticky top-0 z-30 border-b border-[color:var(--border)] bg-[rgb(var(--bg-rgb)/0.7)] backdrop-blur-xl px-6 py-3 flex items-center justify-between">
          <span className="text-sm font-bold tracking-widest" style={{ color: 'var(--accent)' }}>
            PARLAMENTUM CASINO
          </span>
          <span className="text-sm text-[color:var(--text-muted)]">
            Signed in as{' '}
            <span className="font-semibold" style={{ color: 'var(--accent)' }}>
              {user.username}
            </span>
          </span>
        </header>

        <main className="flex-1 p-8 overflow-auto">{children}</main>
        <ThemeSwitcher />
      </div>
    </div>
  );
}
