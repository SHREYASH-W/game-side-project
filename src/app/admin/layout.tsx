import Link from 'next/link';
import { redirect } from 'next/navigation';

import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';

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
    <div className="flex min-h-screen" style={{ background: '#0a0a0f' }}>
      {/* Sidebar */}
      <aside className="w-56 shrink-0 border-r border-white/10 flex flex-col">
        <div className="px-6 py-5 border-b border-white/10">
          <span className="text-lg font-bold tracking-widest" style={{ color: '#c9a84c' }}>
            ADMIN
          </span>
        </div>
        <nav className="flex-1 py-4">
          {NAV_LINKS.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="flex items-center px-6 py-3 text-sm font-medium text-white/70 hover:text-white hover:bg-white/5 transition-colors"
            >
              {link.label}
            </Link>
          ))}
        </nav>
        <div className="px-6 py-4 border-t border-white/10">
          <Link
            href="/casino"
            className="text-xs text-white/40 hover:text-white/70 transition-colors"
          >
            ← Back to Casino
          </Link>
        </div>
      </aside>

      {/* Main area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top bar */}
        <header className="sticky top-0 z-30 border-b border-white/10 bg-black/40 backdrop-blur-xl px-6 py-3 flex items-center justify-between">
          <span className="text-sm font-bold tracking-widest" style={{ color: '#c9a84c' }}>
            PARLAMENTUM CASINO
          </span>
          <span className="text-sm text-white/50">
            Signed in as{' '}
            <span className="font-semibold" style={{ color: '#c9a84c' }}>
              {user.username}
            </span>
          </span>
        </header>

        <main className="flex-1 p-8 overflow-auto">{children}</main>
      </div>
    </div>
  );
}
