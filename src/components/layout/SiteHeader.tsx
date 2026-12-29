'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import clsx from 'clsx';

import { BalanceBadge } from '@/components/games/BalanceBadge';

interface SiteHeaderProps {
  balance: number;
  isAdmin?: boolean;
}

const NAV_LINKS = [
  { href: '/casino', label: 'Lobby' },
  { href: '/profile', label: 'Profile' },
  { href: '/transactions', label: 'Transactions' },
  { href: '/leaderboard', label: 'Leaderboard' },
];

export function SiteHeader({ balance, isAdmin }: SiteHeaderProps) {
  const pathname = usePathname();

  return (
    <header className="sticky top-0 z-50 border-b border-white/10 bg-background/80 backdrop-blur-xl">
      <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3">
        <Link href="/casino" className="text-xl font-bold tracking-widest text-gold">
          PARLAMENTUM
        </Link>

        <nav className="hidden items-center gap-6 md:flex">
          {NAV_LINKS.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className={clsx(
                'text-sm font-medium transition-colors hover:text-gold',
                pathname === link.href ? 'text-gold' : 'text-white/70',
              )}
            >
              {link.label}
            </Link>
          ))}
          {isAdmin && (
            <Link
              href="/admin"
              className={clsx(
                'text-sm font-medium transition-colors hover:text-gold',
                pathname?.startsWith('/admin') ? 'text-gold' : 'text-white/70',
              )}
            >
              Admin
            </Link>
          )}
        </nav>

        <BalanceBadge balance={balance} />
      </div>
    </header>
  );
}
