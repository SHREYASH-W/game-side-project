'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { signOut } from 'next-auth/react';
import clsx from 'clsx';

import {
  BarChart3, Bell, ChevronDown, Cherry, Circle, Club, Coins, Dices, LayoutDashboard, LogOut,
  Menu, Receipt, Settings, ShieldCheck, Spade, Trophy, User, Volume2, VolumeX, Zap,
} from '@/components/ui/Icons';
import { Badge } from '@/components/ui/Badge';
import { useBalance } from '@/hooks/use-balance';
import { useAudio } from '@/components/audio/AudioProvider';
import { MobileDrawer } from './MobileDrawer';

interface NotificationItem {
  id: string;
  message: string;
  read: boolean;
  createdAt: string;
}

interface SiteHeaderProps {
  initialBalance: number;
  username: string;
  avatarUrl?: string | null;
  isAdmin?: boolean;
  initialUnread?: number;
}

interface NotificationsResponse {
  items: NotificationItem[];
  unreadCount: number;
}

// All games — used only in the mobile drawer.
const ALL_NAV_ITEMS = [
  { href: '/casino',           label: 'Lobby',       Icon: LayoutDashboard },
  { href: '/casino/roulette',  label: 'Roulette',    Icon: Circle   },
  { href: '/casino/blackjack', label: 'Blackjack',   Icon: Club     },
  { href: '/casino/slots',     label: 'Slots',       Icon: Cherry   },
  { href: '/casino/dice',      label: 'Dice',        Icon: Dices    },
  { href: '/casino/coinflip',  label: 'Coin Flip',   Icon: Coins    },
  { href: '/casino/poker',     label: 'Poker',       Icon: Spade    },
  { href: '/casino/crash',      label: 'Flightline',   Icon: Zap     },
  { href: '/casino/prediction', label: 'Prediction', Icon: BarChart3 },
  { href: '/leaderboard',      label: 'Leaderboard', Icon: Trophy   },
];

// Only these two links appear in the top bar — everything else is in the drawer.
const NAV_ITEMS = [
  { href: '/casino',      label: 'Lobby',       Icon: LayoutDashboard },
  { href: '/leaderboard', label: 'Leaderboard', Icon: Trophy          },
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
  const { settings: audioSettings, openSettings: openSoundSettings } = useAudio();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [bellOpen, setBellOpen] = useState(false);
  const [unread, setUnread] = useState(initialUnread);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const bellRef = useRef<HTMLDivElement>(null);

  // Keep the credits balance fresh without any polling inside the hook itself.
  useEffect(() => {
    const id = setInterval(() => {
      void refetch();
    }, 30000);
    return () => clearInterval(id);
  }, [refetch]);

  // Fetch notifications (count + items) on mount.
  const fetchNotifications = () => {
    fetch('/api/notifications')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: NotificationsResponse | null) => {
        if (data) {
          setUnread(data.unreadCount);
          setNotifications(data.items ?? []);
        }
      })
      .catch(() => {});
  };

  useEffect(() => {
    fetchNotifications();
  }, []);

  // Mark all as read and refresh count when the bell panel opens.
  const handleBellOpen = async () => {
    setBellOpen((v) => !v);
    setMenuOpen(false);
    if (!bellOpen && unread > 0) {
      try {
        await fetch('/api/notifications/read', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) });
        setUnread(0);
        setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
      } catch {
        // ignore
      }
    }
  };

  // Close bell when clicking outside.
  useEffect(() => {
    if (!bellOpen) return;
    const handler = (e: MouseEvent) => {
      if (bellRef.current && !bellRef.current.contains(e.target as Node)) {
        setBellOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [bellOpen]);

  // Close any open menus when the route changes.
  useEffect(() => {
    setMenuOpen(false);
    setDrawerOpen(false);
    setBellOpen(false);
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
    <header className="texture-damask sticky top-0 z-50 border-b border-[color:var(--border)] bg-[linear-gradient(100deg,rgb(var(--bg-rgb)/0.94),rgb(var(--bg-secondary-rgb)/0.86)_55%,rgb(var(--bg-rgb)/0.94))] shadow-[0_8px_32px_rgb(0_0_0/0.18)] backdrop-blur-2xl">
      <div className="mx-auto flex h-[4.25rem] max-w-7xl items-center justify-between gap-2 px-3 sm:gap-3 sm:px-4">

        {/* Logo */}
        <Link href="/casino" className="flex shrink-0 items-center gap-2.5 group">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-[color:var(--accent)] to-[rgb(var(--accent-rgb)/0.6)] text-[color:var(--bg)] shadow-md transition group-hover:shadow-[0_0_24px_-4px_rgb(var(--accent-rgb)/0.35)]">
            <Dices size={17} />
          </span>
          <span className="hidden text-sm font-extrabold tracking-[0.24em] text-[color:var(--accent)] md:block">
            PARLAMENTUM
          </span>
        </Link>

        {/* Top-bar nav — Lobby + Leaderboard only */}
        <nav aria-label="Primary navigation" className="hidden items-center gap-1 md:flex">
          {navRows.map((item) => navLink(item))}
        </nav>

        {/* Right cluster */}
        <div className="flex shrink-0 items-center gap-2">

          {/* Sound settings */}
          <button
            type="button"
            title="Sound settings"
            aria-label="Sound settings"
            aria-haspopup="dialog"
            onClick={openSoundSettings}
            className={clsx(
              'flex h-9 w-9 items-center justify-center rounded-full border transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[rgb(var(--accent-rgb)/0.65)]',
              audioSettings.muted
                ? 'border-[rgb(var(--danger-rgb)/0.35)] bg-[rgb(var(--danger-rgb)/0.08)] text-[color:var(--danger)] hover:border-[rgb(var(--danger-rgb)/0.6)]'
                : 'border-[color:var(--border)] bg-[rgb(var(--surface-rgb)/0.6)] text-[color:var(--text-muted)] hover:border-[rgb(var(--accent-rgb)/0.5)] hover:text-[color:var(--accent)]',
            )}
          >
            {audioSettings.muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
          </button>

          {/* Notification bell */}
          <div className="relative" ref={bellRef}>
            <button
              type="button"
              title="Notifications"
              aria-label="Notifications"
              onClick={handleBellOpen}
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

            <AnimatePresence>
              {bellOpen && (
                <motion.div
                  initial={{ opacity: 0, y: -6 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -6 }}
                  transition={{ duration: 0.15 }}
                  className="absolute right-0 top-full z-50 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-2xl border border-[color:var(--border)] bg-[color:var(--bg-secondary)] p-1.5 shadow-xl"
                >
                  <p className="px-3 py-2 text-[10px] font-semibold uppercase tracking-widest text-[color:var(--text-muted)]">
                    Notifications
                  </p>
                  {notifications.length === 0 ? (
                    <p className="px-3 py-4 text-center text-sm text-[color:var(--text-muted)]">
                      No notifications yet.
                    </p>
                  ) : (
                    <ul className="max-h-72 overflow-y-auto">
                      {notifications.map((n) => (
                        <li
                          key={n.id}
                          className={clsx(
                            'rounded-xl px-3 py-2.5 text-sm',
                            n.read
                              ? 'text-[color:var(--text-muted)]'
                              : 'font-medium text-[color:var(--text)]',
                          )}
                        >
                          {n.message}
                          <span className="mt-0.5 block text-[10px] text-[color:var(--text-muted)]">
                            {new Date(n.createdAt).toLocaleString()}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Credits balance chip */}
          <div className="hidden items-center gap-2 rounded-full border border-[rgb(var(--accent-rgb)/0.24)] bg-[linear-gradient(110deg,rgb(var(--accent-rgb)/0.09),rgb(var(--surface-rgb)/0.72))] px-3.5 py-2 shadow-[inset_0_1px_rgb(255_255_255/0.04)] lg:flex">
            <Coins size={14} className="text-[color:var(--accent)]" />
            <span className="text-[10px] font-semibold uppercase tracking-widest text-[color:var(--text-muted)]">
              Credits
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
              className="flex items-center gap-2 rounded-full border border-[color:var(--border)] bg-[rgb(var(--surface-rgb)/0.7)] py-1.5 pl-1.5 pr-2 transition hover:border-[rgb(var(--accent-rgb)/0.45)] hover:bg-[rgb(var(--surface-rgb)/0.92)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[rgb(var(--accent-rgb)/0.65)] sm:pr-2.5"
            >
              {avatarUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={avatarUrl} alt="" className="h-6 w-6 rounded-full object-cover" />
              ) : (
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-[rgb(var(--accent-rgb)/0.2)] text-xs font-bold text-[color:var(--accent)]">
                  {username.charAt(0).toUpperCase()}
                </span>
              )}
              <span className="hidden max-w-[10rem] truncate text-sm font-medium text-[color:var(--text)] xl:block">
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

          {/* Hamburger — always visible */}
          <button
            type="button"
            onClick={() => {
              setDrawerOpen((open) => !open);
              setMenuOpen(false);
              setBellOpen(false);
            }}
            aria-label={drawerOpen ? 'Close menu' : 'Open menu'}
            aria-controls="casino-navigation-drawer"
            aria-expanded={drawerOpen}
            className={clsx(
              'relative flex h-10 w-10 items-center justify-center rounded-xl border transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[rgb(var(--accent-rgb)/0.7)]',
              drawerOpen
                ? 'border-[rgb(var(--accent-rgb)/0.45)] bg-[rgb(var(--accent-rgb)/0.12)] text-[color:var(--accent)] shadow-[0_0_22px_rgb(var(--accent-rgb)/0.12)]'
                : 'border-[color:var(--border)] bg-[rgb(var(--surface-rgb)/0.72)] text-[color:var(--text-muted)] hover:border-[rgb(var(--accent-rgb)/0.4)] hover:bg-[rgb(var(--accent-rgb)/0.08)] hover:text-[color:var(--accent)]',
            )}
          >
            <Menu size={19} strokeWidth={1.8} />
            <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full border-2 border-[color:var(--bg-secondary)] bg-[color:var(--accent)]" />
          </button>
        </div>
      </div>

      <MobileDrawer
        open={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        nav={ALL_NAV_ITEMS.map(({ href, label, Icon }) => ({ href, label, icon: Icon }))}
        isAdmin={isAdmin}
        balance={balance}
        username={username}
        soundMuted={audioSettings.muted}
        onOpenSoundSettings={openSoundSettings}
      />
    </header>
  );
}
