'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import clsx from 'clsx';

import { Coins, DollarSign, Gift, LayoutDashboard, Receipt, ShieldCheck, User, Volume2, VolumeX, X } from '@/components/ui/Icons';

interface MobileDrawerProps {
  open: boolean;
  onClose: () => void;
  nav: Array<{ href: string; label: string; icon: React.ComponentType<{ size?: number }> }>;
  isAdmin?: boolean;
  balance?: number;
  username?: string;
  soundMuted?: boolean;
  onOpenSoundSettings?: () => void;
}

interface NavRow {
  href: string;
  label: string;
  Icon: React.ComponentType<{ size?: number }>;
}

const ACCOUNT_LINKS: NavRow[] = [
  { href: '/casino/withdraw', label: 'Withdraw', Icon: DollarSign },
  { href: '/casino/buy-credits', label: 'Buy credits', Icon: Gift },
  { href: '/profile', label: 'My profile', Icon: User },
  { href: '/transactions', label: 'Transaction history', Icon: Receipt },
];

export function MobileDrawer({
  open,
  onClose,
  nav,
  isAdmin = false,
  balance,
  username,
  soundMuted = false,
  onOpenSoundSettings,
}: MobileDrawerProps) {
  const pathname = usePathname();

  const isActive = (href: string) =>
    href === '/casino'
      ? pathname === href
      : pathname === href || pathname?.startsWith(`${href}/`);

  const gameRows: NavRow[] = [
    ...nav.map(({ href, label, icon: Icon }) => ({ href, label, Icon })),
    ...(isAdmin && !nav.some((item) => item.href === '/admin')
      ? [{ href: '/admin', label: 'Admin', Icon: ShieldCheck }]
      : []),
  ];
  const accountRows = ACCOUNT_LINKS.filter((item) => !nav.some((link) => link.href === item.href));

  useEffect(() => {
    if (!open) return;

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, onClose]);

  const renderLink = ({ href, label, Icon }: NavRow) => (
    <Link
      key={href}
      href={href}
      onClick={onClose}
      aria-current={isActive(href) ? 'page' : undefined}
      className={clsx(
        'group flex items-center gap-3 rounded-xl border px-3.5 py-3 text-sm font-medium transition-all duration-200',
        isActive(href)
          ? 'border-[rgb(var(--accent-rgb)/0.3)] bg-[linear-gradient(100deg,rgb(var(--accent-rgb)/0.14),rgb(var(--accent-rgb)/0.04))] text-[color:var(--accent)] shadow-[inset_3px_0_0_rgb(var(--accent-rgb)/0.9)]'
          : 'border-transparent text-[color:var(--text-muted)] hover:border-[color:var(--border)] hover:bg-[rgb(var(--surface-rgb)/0.7)] hover:text-[color:var(--text)]',
      )}
    >
      <span className={clsx(
        'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg transition-colors',
        isActive(href)
          ? 'bg-[rgb(var(--accent-rgb)/0.13)] text-[color:var(--accent)]'
          : 'bg-[rgb(var(--surface-rgb)/0.72)] text-[color:var(--text-muted)] group-hover:text-[color:var(--accent)]',
      )}>
        <Icon size={16} />
      </span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {isActive(href) && <span className="h-1.5 w-1.5 rounded-full bg-[color:var(--accent)] shadow-[0_0_10px_rgb(var(--accent-rgb)/0.8)]" />}
    </Link>
  );

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.button
            key="drawer-backdrop"
            type="button"
            aria-label="Close navigation menu"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.22 }}
            onClick={onClose}
            className="fixed inset-0 z-[60] cursor-default bg-black/65 backdrop-blur-[3px]"
          />
          <motion.aside
            key="drawer-panel"
            id="casino-navigation-drawer"
            role="dialog"
            aria-modal="true"
            aria-labelledby="drawer-title"
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', stiffness: 340, damping: 34 }}
            className="texture-damask fixed right-0 top-0 z-[70] flex h-[100dvh] w-[min(24rem,92vw)] flex-col overflow-hidden border-l border-[color:var(--border)] bg-[color:var(--bg-secondary)] shadow-[-24px_0_80px_rgb(0_0_0/0.48)]"
          >
            <div className="relative flex items-center justify-between border-b border-[color:var(--border)] px-5 py-4">
              <div className="flex min-w-0 items-center gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[rgb(var(--accent-rgb)/0.32)] bg-[linear-gradient(145deg,rgb(var(--accent-rgb)/0.2),rgb(var(--surface-rgb)/0.75))] text-[color:var(--accent)] shadow-[0_4px_18px_rgb(var(--accent-rgb)/0.1)]">
                  <LayoutDashboard size={18} />
                </span>
                <span className="min-w-0">
                  <span id="drawer-title" className="block truncate text-xs font-extrabold tracking-[0.24em] text-[color:var(--accent)]">
                    PARLAMENTUM
                  </span>
                  <span className="mt-1 block text-[10px] font-medium uppercase tracking-[0.18em] text-[color:var(--text-muted)]">
                    Casino floor
                  </span>
                </span>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close menu"
                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[color:var(--border)] bg-[rgb(var(--surface-rgb)/0.72)] text-[color:var(--text-muted)] transition hover:border-[rgb(var(--accent-rgb)/0.4)] hover:text-[color:var(--accent)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent)]"
              >
                <X size={18} />
              </button>
            </div>

            <div className="relative z-[1] flex min-h-0 flex-1 flex-col overflow-y-auto px-4 pb-4">
              {balance !== undefined && (
                <div className="bokeh-overlay relative mt-4 overflow-hidden rounded-2xl border border-[rgb(var(--accent-rgb)/0.24)] bg-[linear-gradient(125deg,rgb(var(--accent-rgb)/0.12),rgb(var(--surface-rgb)/0.86)_62%)] p-4 shadow-[0_12px_34px_rgb(0_0_0/0.18)]">
                  <div className="relative z-[1] flex items-center gap-3">
                    <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-[rgb(var(--accent-rgb)/0.25)] bg-[rgb(var(--accent-rgb)/0.12)] text-[color:var(--accent)]">
                      <Coins size={18} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[10px] font-semibold uppercase tracking-[0.2em] text-[color:var(--text-muted)]">Available balance</p>
                      <p className="mt-1 truncate text-xl font-bold tabular-nums tracking-tight text-[color:var(--text)]">
                        {balance.toLocaleString('en-US')} <span className="text-sm font-semibold text-[color:var(--accent)]">credits</span>
                      </p>
                    </div>
                  </div>
                  {username && (
                    <p className="relative z-[1] mt-3 border-t border-[rgb(var(--border-rgb)/0.7)] pt-3 text-xs text-[color:var(--text-muted)]">
                      Signed in as <span className="font-semibold text-[color:var(--text)]">{username}</span>
                    </p>
                  )}
                </div>
              )}

              <nav aria-label="Casino navigation" className="mt-5">
                <p className="mb-2 px-2 text-[10px] font-semibold uppercase tracking-[0.2em] text-[color:var(--text-muted)]">Explore</p>
                <div className="space-y-1">{gameRows.map(renderLink)}</div>
              </nav>

              {accountRows.length > 0 && (
                <nav aria-label="Account navigation" className="mt-6 border-t border-[color:var(--border)] pt-5">
                  <p className="mb-2 px-2 text-[10px] font-semibold uppercase tracking-[0.2em] text-[color:var(--text-muted)]">Your account</p>
                  <div className="space-y-1">
                    {accountRows.map(renderLink)}
                    {onOpenSoundSettings && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenSoundSettings();
                        }}
                        className="group flex w-full items-center gap-3 rounded-xl border border-transparent px-3.5 py-3 text-left text-sm font-medium text-[color:var(--text-muted)] transition-all duration-200 hover:border-[color:var(--border)] hover:bg-[rgb(var(--surface-rgb)/0.7)] hover:text-[color:var(--text)]"
                      >
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[rgb(var(--surface-rgb)/0.72)] text-[color:var(--text-muted)] group-hover:text-[color:var(--accent)]">
                          {soundMuted ? <VolumeX size={16} /> : <Volume2 size={16} />}
                        </span>
                        <span className="min-w-0 flex-1 truncate">Sound settings</span>
                      </button>
                    )}
                  </div>
                </nav>
              )}
            </div>

            <div className="relative z-[1] border-t border-[color:var(--border)] bg-[rgb(var(--bg-rgb)/0.48)] px-5 py-4">
              <p className="flex items-center gap-2 text-[10px] font-medium uppercase tracking-[0.16em] text-[color:var(--text-muted)]">
                <span className="h-1.5 w-1.5 rounded-full bg-[color:var(--accent-secondary)] shadow-[0_0_8px_rgb(var(--accent-secondary-rgb)/0.8)]" />
                Virtual credits · For entertainment
              </p>
            </div>
          </motion.aside>
        </>
      )}
    </AnimatePresence>
  );
}
