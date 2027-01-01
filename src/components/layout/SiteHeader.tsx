'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { signOut } from 'next-auth/react';
import clsx from 'clsx';

import {
  Bell, ChevronDown, Cherry, Circle, Club, Coins, Dices, LayoutDashboard, LogOut,
  Menu, Receipt, Settings, ShieldCheck, Spade, Trophy, User,
} from '@/components/ui/Icons';
import { Badge } from '@/components/ui/Badge';
import { useBalance } from '@/hooks/use-balance';
import { MobileDrawer } from './MobileDrawer';

interface SiteHeaderProps {
  initialBalance: number;
  username: string;
  avatarUrl?: string | null;
  isAdmin?: boolean;
  initialUnread?: number;
}

const NAV_ITEMS = [
  { href: '/casino',           label: 'Lobby',       Icon: LayoutDashboard },
  { href: '/casino/roulette',  label: 'Roulette',    Icon: Circle   },
  { href: '/casino/blackjack', label: 'Blackjack',    Icon: Club    },
  { href: '/casino/slots',     label: 'Slots',       Icon: Cherry  },
  { href: '/casino/dice',      label: 'Dice',        Icon: Dices   },
  { href: '/casino/coinflip',  label: 'Coin Flip',   Icon: Coins   },
  { href: '/casino/poker',     label: 'Poker',       Icon: Spade   },
  { href: '/leaderboard',      label: 'Leaderboard', Icon: Trophy  },
];

const ACCOUNT_MENU = [
  { href: '/profile',      label: 'Profile',      Icon: User     },
  { href: '/transactions', label: 'Transactions', Icon: Receipt  },
  { href: '/profile',      label: 'Settings',    Icon: Settings },
];

export function SiteHeader({
  initialBalance,
  username,
  avatarUrl = null,
  isAdmin = false,
  initialUnread = 0,
}: SiteHeaderProps) {
  const pathname = usePathname();
  const router = useRouter();
  const { balance, refetch, loading } = useBalance(initialBalance);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [unread, setUnread] = useState(initialUnread);

  // Keep the gold balance fresh without any polling inside the hook itself.
  useEffect(() => {
    const id = setInterval(() => {
      void refetch();
    }, 30000);
    return () => clearInterval(id);
  }, [refetch]);

  // Unread notification count (server passes an initial value as a fallback).
  useEffect(() => {
    let cancelled = false;
    fetch('/api/notifications')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { unreadCount?: number } | null) => {
        if (!cancelled && data && typeof data.unreadCount === 'number') {
          setUnread(data.unreadCount);
        }
      })
      .catch(() => {
        // silently ignore
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // Close any open menus when the route changes.
  useEffect(() => {
    setMenuOpen(false);
    setDrawerOpen(false);
  }, [pathname]);

  const isActive = (href: string) =>
    href === '/casino'
      ? pathname === href
      : pathname === href || pathname?.startsWith(`${href}/`);

  const handleSignOut = async () => {
    setMenuOpen(false);
    await signOut({ redirectTo: '/login' }).catch(() => {
      router.push('/login');
    });
  };

  const navRows = isAdmin
    ? [...NAV_ITEMS, { href: '/admin', label: 'Admin', Icon: ShieldCheck }]
    : NAV_ITEMS;

  const navLink = ({ href, label, Icon }: (typeof NAV_ITEMS)[number] & { href: string }) => (
    <Link
      key={href}
      href={href}
      className={clsx(
        'relative flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
        isActive(href)
          ? 'text-[color:var(--accent)]'
          : 'text-[color:var(--text-muted)] hover:text-[color:var(--text)]',
      )}
    >
      <Icon size={15} />
      <span className="hidden lg:inline">{label}</span>
      {isActive(href) && (
        <motion.span
          layoutId="nav-underline"
          className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-[color:var(--accent)]"
          transition={{ type: 'spring', stiffness: 380, damping: 30 }}
        />
      )}
    </Link>
  );

  return (
    <header className="sticky top-0 z-50 border-b border-[color:var(--border)] bg-[rgb(var(--bg-rgb)/0.85)] backdrop-blur-2xl">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-3 px-4">

        {/* Logo */}
        <Link href="/casino" className="flex shrink-0 items-center gap-2.5 group">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-[color:var(--accent)] to-[rgb(var(--accent-rgb)/0.6)] text-[color:var(--bg)] shadow-md transition group-hover:shadow-[0_0_24px_-4px_rgb(var(--accent-rgb)/0.35)]">
            <Dices size={17} />
          </span>
          <span className="hidden text-sm font-extrabold tracking-[0.3em] text-[color:var(--accent)] sm:block">
            PARLAMENTUM
          </span>
        </Link>

        {/* Desktop nav */}
        <nav className="hidden items-center gap-0.5 md:flex">
          {navRows.map((item) => navLink(item))}
        </nav>

        {/* Right cluster */}
        <div className="flex shrink-0 items-center gap-2">

          {/* Notification bell */}
          <button
            type="button"
            title="Notifications"
            aria-label="Notifications"
            className="relative flex h-9 w-9 items-center justify-center rounded-full border border-[color:var(--border)] bg-[rgb(var(--surface-rgb)/0.6)] text-[color:var(--text-muted)] transition hover:border-[rgb(var(--accent-rgb)/0.5)] hover:text-[color:var(--accent)]"
          >
            <Bell size={16} />
            {unread > 0 && (
              <span className="absolute -right-1.5 -top-1.5">
                <Badge variant="gold" className="px-1.5 py-0 text-[10px] leading-4">
                  {unread > 9 ? '9+' : unread}
                </Badge>
              </span>
            )}
          </button>

          {/* Gold balance chip */}
          <div className="hidden items-center gap-2 rounded-full border border-[rgb(var(--accent-rgb)/0.3)] bg-[rgb(var(--accent-rgb)/0.08)] px-3 py-1.5 sm:flex">
            <Coins size={14} className="text-[color:var(--accent)]" />
            <span className="text-[10px] font-semibold uppercase tracking-widest text-[color:var(--text-muted)]">
              Gold
            </span>
            <span
              className={clsx(
                'text-sm font-bold tabular-nums text-[color:var(--accent)]',
                loading && 'opacity-60',
              )}
            >
              {balance.toLocaleString('en-US')}
            </span>
          </div>

          {/* Account dropdown */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              className="flex items-center gap-2 rounded-full border border-[color:var(--border)] bg-[rgb(var(--surface-rgb)/0.6)] py-1.5 pl-1.5 pr-2.5 transition hover:border-[rgb(var(--accent-rgb)/0.5)]"
            >
              {avatarUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={avatarUrl} alt="" className="h-6 w-6 rounded-full object-cover" />
              ) : (
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[rgb(var(--accent-rgb)/0.2)] text-xs font-bold text-[color:var(--accent)]">
                  {username.charAt(0).toUpperCase()}
                </span>
              )}
              <span className="hidden max-w-[10rem] truncate text-sm font-medium text-[color:var(--text)] lg:block">
                {username}
              </span>
              <ChevronDown size={14} className="text-[color:var(--text-muted)]" />
            </button>

            <AnimatePresence>
              {menuOpen && (
                <motion.div
                  initial={{ opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.15 }}
                  role="menu"
                  className="absolute right-0 top-full z-50 mt-2 w-52 rounded-2xl border border-[color:var(--border)] bg-[color:var(--bg-secondary)] p-1.5 shadow-xl"
                >
                  {ACCOUNT_MENU.map(({ href, label, Icon }) => (
                    <Link
                      key={label}
                      href={href}
                      onClick={() => setMenuOpen(false)}
                      className="flex items-center gap-2.5 rounded-xl px-3 py-2 text-sm text-[color:var(--text-muted)] transition hover:bg-[rgb(var(--accent-rgb)/0.1)] hover:text-[color:var(--accent)]"
                    >
                      <Icon size={15} />
                      {label}
                    </Link>
                  ))}
                  <button
                    type="button"
                    onClick={handleSignOut}
                    role="menuitem"
                    className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm text-[color:var(--text-muted)] transition hover:bg-[rgb(var(--danger-rgb)/0.1)] hover:text-[color:var(--danger)]"
                  >
                    <LogOut size={15} />
                    Sign out
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Mobile menu */}
          <button
            onClick={() => setDrawerOpen(true)}
            aria-label="Open menu"
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-[color:var(--border)] bg-[rgb(var(--surface-rgb)/0.6)] text-[color:var(--text-muted)] transition hover:text-[color:var(--accent)] md:hidden"
          >
            <Menu size={16} />
          </button>
        </div>
      </div>

      <MobileDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        nav={NAV_ITEMS.map(({ href, label, Icon }) => ({ href, label, icon: Icon }))}
        isAdmin={isAdmin}
      />
    </header>
  );
}
