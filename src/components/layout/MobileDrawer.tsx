'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { AnimatePresence, motion } from 'framer-motion';
import clsx from 'clsx';

import { DollarSign, Gift, Receipt, ShieldCheck, User, Trophy, X, Coins } from '@/components/ui/Icons';

interface MobileDrawerProps {
  open: boolean;
  onClose: () => void;
  nav: Array<{ href: string; label: string; icon: React.ComponentType<{ size?: number }> }>;
  isAdmin?: boolean;
  balance?: number;
  username?: string;
}

interface NavRow {
  href: string;
  label: string;
  Icon: React.ComponentType<{ size?: number }>;
}

// Extra destinations so no existing route loses a mobile entry point.
const EXTRA_LINKS: NavRow[] = [
  { href: '/casino/withdraw', label: 'Withdraw', Icon: DollarSign },
  { href: '/casino/buy-credits', label: 'Buy Credits', Icon: Gift },
  { href: '/profile', label: 'My Profile', Icon: User },
  { href: '/transactions', label: 'Transaction History', Icon: Receipt },
  { href: '/leaderboard', label: 'Leaderboard', Icon: Trophy },
];

export function MobileDrawer({ open, onClose, nav, isAdmin = false, balance, username }: MobileDrawerProps) {
  const pathname = usePathname();

  const isActive = (href: string) =>
    href === '/casino'
      ? pathname === href
      : pathname === href || pathname?.startsWith(`${href}/`);

  const rows: NavRow[] = [
    ...nav.map(({ href, label, icon }) => ({ href, label, Icon: icon })),
    ...EXTRA_LINKS.filter((extra) => !nav.some((n) => n.href === extra.href)),
    ...(isAdmin ? [{ href: '/admin', label: 'Admin', Icon: ShieldCheck }] : []),
  ];

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            key="drawer-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={onClose}
            className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-sm md:hidden"
          />
          <motion.aside
            key="drawer-panel"
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', stiffness: 320, damping: 32 }}
            className="fixed right-0 top-0 z-[70] flex h-full w-72 max-w-[85vw] flex-col border-l border-[color:var(--border)] bg-[color:var(--bg-secondary)] shadow-2xl md:hidden"
          >
            <div className="flex items-center justify-between border-b border-[color:var(--border)] px-4 py-4">
              <span className="text-xs font-extrabold tracking-[0.3em] text-[color:var(--accent)]">
                PARLAMENTUM
              </span>
              <button
                onClick={onClose}
                aria-label="Close menu"
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-[color:var(--border)] bg-[rgb(var(--surface-rgb)/0.6)] text-[color:var(--text-muted)] transition hover:text-[color:var(--accent)]"
              >
                <X size={16} />
              </button>
            </div>

            {/* Balance chip for mobile */}
            {balance !== undefined && (
              <div className="mx-3 mt-3 flex items-center gap-2 rounded-xl border border-[rgb(var(--accent-rgb)/0.3)] bg-[rgb(var(--accent-rgb)/0.08)] px-4 py-3">
                <Coins size={14} className="text-[color:var(--accent)]" />
                <span className="text-xs font-semibold uppercase tracking-widest text-[color:var(--text-muted)]">
                  Gold
                </span>
                <span className="ml-auto text-sm font-bold tabular-nums text-[color:var(--accent)]">
                  {balance.toLocaleString('en-US')}
                </span>
              </div>
            )}

            <nav className="flex flex-1 flex-col gap-1 overflow-y-auto p-3">
              {rows.map(({ href, label, Icon }) => (
                <Link
                  key={href}
                  href={href}
                  onClick={onClose}
                  className={clsx(
                    'flex items-center gap-3 rounded-xl px-4 py-3 text-sm font-medium transition-colors',
                    isActive(href)
                      ? 'bg-[rgb(var(--accent-rgb)/0.12)] text-[color:var(--accent)] ring-1 ring-[rgb(var(--accent-rgb)/0.3)]'
                      : 'text-[color:var(--text-muted)] hover:bg-[rgb(var(--surface-rgb)/0.6)] hover:text-[color:var(--text)]',
                  )}
                >
                  <Icon size={16} />
                  {label}
                </Link>
              ))}
            </nav>

            <p className="border-t border-[color:var(--border)] px-4 py-3 text-[10px] uppercase tracking-widest text-[color:var(--text-muted)]">
              Virtual credits only
            </p>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}
