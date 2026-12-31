'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Dices, User, Receipt, Trophy, ShieldCheck, Menu, X, Coins, DollarSign,
} from '@/components/ui/Icons';
import clsx from 'clsx';

interface SiteHeaderProps {
  balance: number;
  isAdmin?: boolean;
}

const NAV_LINKS = [
  { href: '/casino',       label: 'Lobby',        Icon: Dices   },
  { href: '/casino/withdraw', label: 'Withdraw',  Icon: DollarSign },
  { href: '/casino/buy-credits', label: 'Buy Credits', Icon: Coins },
  { href: '/profile',      label: 'Profile',       Icon: User    },
  { href: '/transactions', label: 'Transactions',  Icon: Receipt },
  { href: '/leaderboard',  label: 'Leaderboard',   Icon: Trophy  },
];

export function SiteHeader({ balance, isAdmin }: SiteHeaderProps) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  const isActive = (href: string) =>
    href === '/casino' ? pathname === href || pathname?.startsWith('/casino/') : pathname === href;

  return (
    <header className="sticky top-0 z-50 border-b border-white/[0.07] bg-[#07070d]/85 backdrop-blur-2xl">
      <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3">

        {/* Logo */}
        <Link href="/casino" className="flex items-center gap-2 group">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-gold to-gold/50 text-background shadow-md group-hover:glow-gold transition">
            <Dices size={16} />
          </span>
          <span className="hidden text-sm font-extrabold tracking-[0.25em] text-gradient-gold sm:block">
            PARLAMENTUM
          </span>
        </Link>

        {/* Desktop nav */}
        <nav className="hidden items-center gap-1 md:flex">
          {NAV_LINKS.map(({ href, label, Icon }) => (
            <Link
              key={href}
              href={href}
              className={clsx(
                'relative flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                isActive(href)
                  ? 'text-gold'
                  : 'text-white/50 hover:text-white/90',
              )}
            >
              <Icon size={15} />
              {label}
              {isActive(href) && (
                <motion.span
                  layoutId="nav-indicator"
                  className="absolute inset-0 rounded-lg bg-gold/10 ring-1 ring-gold/20"
                  transition={{ type: 'spring', stiffness: 380, damping: 30 }}
                />
              )}
            </Link>
          ))}
          {isAdmin && (
            <Link
              href="/admin"
              className={clsx(
                'relative flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                pathname?.startsWith('/admin') ? 'text-gold' : 'text-white/50 hover:text-white/90',
              )}
            >
              <ShieldCheck size={15} />
              Admin
              {pathname?.startsWith('/admin') && (
                <motion.span
                  layoutId="nav-indicator"
                  className="absolute inset-0 rounded-lg bg-gold/10 ring-1 ring-gold/20"
                  transition={{ type: 'spring', stiffness: 380, damping: 30 }}
                />
              )}
            </Link>
          )}
        </nav>

        {/* Right: balance + mobile toggle */}
        <div className="flex items-center gap-3">
          {/* Balance badge */}
          <div className="flex items-center gap-2 rounded-full border border-gold/25 bg-gold/[0.08] px-3 py-1.5 shadow-inner">
            <Coins size={14} className="text-gold/70" />
            <span className="text-xs font-semibold tracking-wide text-gold/70">CREDITS</span>
            <span className="font-bold text-gold tabular-nums">{balance.toLocaleString('en-US')}</span>
          </div>

          {/* Mobile menu button */}
          <button
            onClick={() => setOpen((v) => !v)}
            className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-white/60 md:hidden"
          >
            {open ? <X size={16} /> : <Menu size={16} />}
          </button>
        </div>
      </div>

      {/* Mobile menu */}
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="overflow-hidden border-t border-white/[0.07] md:hidden"
          >
            <nav className="flex flex-col gap-1 p-3">
              {NAV_LINKS.map(({ href, label, Icon }) => (
                <Link
                  key={href}
                  href={href}
                  onClick={() => setOpen(false)}
                  className={clsx(
                    'flex items-center gap-3 rounded-xl px-4 py-3 text-sm font-medium transition-colors',
                    isActive(href)
                      ? 'bg-gold/10 text-gold ring-1 ring-gold/20'
                      : 'text-white/60 hover:bg-white/5 hover:text-white',
                  )}
                >
                  <Icon size={16} />
                  {label}
                </Link>
              ))}
              {isAdmin && (
                <Link
                  href="/admin"
                  onClick={() => setOpen(false)}
                  className={clsx(
                    'flex items-center gap-3 rounded-xl px-4 py-3 text-sm font-medium transition-colors',
                    pathname?.startsWith('/admin')
                      ? 'bg-gold/10 text-gold ring-1 ring-gold/20'
                      : 'text-white/60 hover:bg-white/5 hover:text-white',
                  )}
                >
                  <ShieldCheck size={16} />
                  Admin
                </Link>
              )}
            </nav>
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
}
