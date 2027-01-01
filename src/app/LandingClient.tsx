'use client';

import Link from 'next/link';
import { motion } from 'framer-motion';

import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Stat } from '@/components/ui/Stat';
import { BarChart3, ChevronRight, Dices, Zap } from '@/components/ui/Icons';

interface LeaderRow {
  username: string;
  displayName: string | null;
  avatar: string | null;
  totalWon: number;
}

interface LandingClientProps {
  top3: Array<LeaderRow>;
  isMember: boolean;
}

const FEATURED_GAMES = [
  { slug: 'roulette',  emoji: '🎡', name: 'Roulette',  tagline: 'European wheel — red, black, dozens, singles.' },
  { slug: 'blackjack', emoji: '🃏', name: 'Blackjack', tagline: 'Beat the dealer to 21. Split and double.' },
  { slug: 'slots',     emoji: '🎰', name: 'Slots',     tagline: 'Three reels, jackpot symbols, instant spin.' },
  { slug: 'dice',      emoji: '🎲', name: 'Dice',      tagline: 'Over or under — pick your own odds.' },
  { slug: 'coinflip',  emoji: '🪙', name: 'Coin Flip', tagline: 'Heads or tails. The purest 50/50.' },
  { slug: 'poker',     emoji: '♠️', name: 'Poker',     tagline: 'Live Texas Hold\u2019em tables, up to 6 seats.' },
];

const MEDALS = ['🥇', '🥈', '🥉'];

export function LandingClient({ top3, isMember }: LandingClientProps) {
  return (
    <main className="flex min-h-screen flex-col">

      {/* ── Minimal top bar ── */}
      <nav className="sticky top-0 z-50 border-b border-[color:var(--border)] bg-[rgb(var(--bg-rgb)/0.8)] backdrop-blur-xl">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <span className="text-sm font-bold tracking-[0.3em] text-[color:var(--accent)]">
            PARLAMENTUM CASINO
          </span>
          <div className="flex items-center gap-3">
            {!isMember && (
              <Link
                href="/login"
                className="rounded-lg border border-[color:var(--border)] px-4 py-1.5 text-sm text-[color:var(--text-muted)] transition hover:border-[rgb(var(--accent-rgb)/0.5)] hover:text-[color:var(--accent)]"
              >
                Sign in
              </Link>
            )}
            <Link
              href={isMember ? '/casino' : '/register'}
              className="rounded-lg bg-[color:var(--accent)] px-4 py-1.5 text-sm font-semibold text-[color:var(--bg)] transition hover:brightness-110"
            >
              {isMember ? 'Enter casino' : 'Request access'}
            </Link>
          </div>
        </div>
      </nav>

      {/* ── Hero ── */}
      <section className="relative mx-auto grid w-full max-w-6xl flex-1 items-center gap-12 px-6 py-20 md:grid-cols-2 md:py-28">
        {/* Ambient orb behind the emoji composition */}
        <div className="pointer-events-none absolute right-[-6rem] top-10 hidden h-96 w-96 rounded-full bg-[rgb(var(--accent-rgb)/0.14)] blur-3xl md:block" />

        <motion.div
          initial={{ opacity: 0, y: 32 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.7, ease: 'easeOut' }}
          className="relative"
        >
          <p className="mb-4 text-xs font-semibold uppercase tracking-[0.4em] text-[color:var(--text-muted)]">
            Private · Members only
          </p>
          <h1 className="text-5xl font-extrabold leading-tight tracking-tight text-[color:var(--text)] sm:text-6xl">
            The{' '}
            <span className="text-gradient-gold">Private Casino</span>
          </h1>
          <p className="mt-6 max-w-xl text-base text-[color:var(--text-muted)]">
            A premium virtual casino for the Parlamentum community. Play with
            casino credits — no real money, full house rules.
          </p>

          <div className="mt-10 flex flex-wrap items-center gap-4">
            <Link href="/casino">
              <Button variant="primary" size="lg">Enter Casino</Button>
            </Link>
            <Link href={isMember ? '/leaderboard' : '/register'}>
              <Button variant="secondary" size="lg">
                {isMember ? 'Leaderboard' : 'Request Access'}
              </Button>
            </Link>
          </div>
        </motion.div>

        {/* Floating game composition */}
        <div className="relative hidden h-[22rem] select-none md:block" aria-hidden>
          {[
            { emoji: '🎡', className: 'left-6 top-2 text-7xl',     delay: 0 },
            { emoji: '🃏', className: 'right-10 top-14 text-6xl',   delay: 0.6 },
            { emoji: '🎲', className: 'left-24 bottom-6 text-6xl',  delay: 1.2 },
            { emoji: '🪙', className: 'right-24 bottom-0 text-5xl',  delay: 0.3 },
            { emoji: '🎰', className: 'right-0 bottom-24 text-5xl',  delay: 0.9 },
          ].map(({ emoji, className, delay }) => (
            <motion.span
              key={emoji}
              initial={{ opacity: 0, scale: 0.8 }}
              animate={{ opacity: 1, scale: 1, y: [0, -16, 0], rotate: [-4, 4, -4] }}
              transition={{
                opacity: { duration: 0.6, delay },
                scale: { duration: 0.6, delay },
                y: { duration: 6, repeat: Infinity, ease: 'easeInOut', delay },
                rotate: { duration: 6, repeat: Infinity, ease: 'easeInOut', delay },
              }}
              className={`absolute ${className}`}
            >
              {emoji}
            </motion.span>
          ))}
        </div>
      </section>

      {/* ── Featured games strip ── */}
      <section className="mx-auto w-full max-w-6xl px-6 py-14">
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.5 }}
          className="mb-6"
        >
          <h2 className="text-2xl font-bold tracking-wide text-[color:var(--text)]">
            What&apos;s on the floor
          </h2>
          <p className="mt-2 text-sm text-[color:var(--text-muted)]">
            All games run server-side with cryptographic randomness.
          </p>
        </motion.div>

        <div className="flex snap-x gap-4 overflow-x-auto pb-4">
          {FEATURED_GAMES.map((game) => (
            <Card
              key={game.slug}
              variant="game"
              href={`/casino/${game.slug}`}
              className="group min-w-[15rem] max-w-[15rem] flex-1 snap-start"
            >
              <div className="p-6">
                <div className="mb-5 flex h-16 w-16 items-center justify-center rounded-2xl border border-[color:var(--border)] bg-[color:var(--bg-secondary)] text-4xl shadow-inner">
                  {game.emoji}
                </div>
                <h3 className="text-lg font-bold tracking-wide text-[color:var(--text)]">
                  {game.name}
                </h3>
                <p className="mt-1.5 text-sm text-[color:var(--text-muted)]">{game.tagline}</p>
                <span className="mt-5 inline-flex items-center gap-1 text-sm font-semibold text-[color:var(--accent)]">
                  Play <ChevronRight size={14} />
                </span>
              </div>
            </Card>
          ))}
        </div>
      </section>

      {/* ── Stats bar ── */}
      <section className="mx-auto grid w-full max-w-6xl gap-4 px-6 py-6 sm:grid-cols-3">
        <Stat icon={<Dices size={18} />} label="Games" value="6" />
        <Stat icon={<BarChart3 size={18} />} label="Odds" value="Provably fair" />
        <Stat icon={<Zap size={18} />} label="Play" value="Instant" />
      </section>

      {/* ── Leaderboard preview ── */}
      <section className="mx-auto w-full max-w-6xl px-6 py-14">
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.5 }}
          className="mb-6"
        >
          <h2 className="text-2xl font-bold tracking-wide text-[color:var(--text)]">
            Top of the leaderboard
          </h2>
          <p className="mt-2 text-sm text-[color:var(--text-muted)]">
            Live standings from real player results.
          </p>
        </motion.div>

        <Card className="p-6">
          {top3.length === 0 ? (
            <p className="text-sm text-[color:var(--text-muted)]">
              Leaderboard fills as players win.
            </p>
          ) : (
            <ul className="divide-y divide-[color:var(--border)]">
              {top3.map((row, i) => (
                <li key={row.username} className="flex items-center gap-4 py-3 first:pt-0 last:pb-0">
                  <span className="text-2xl" aria-hidden>{MEDALS[i]}</span>
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[rgb(var(--accent-rgb)/0.2)] text-sm font-bold text-[color:var(--accent)]">
                    {(row.displayName || row.username).charAt(0).toUpperCase()}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-sm font-semibold text-[color:var(--text)]">
                    {row.displayName || row.username}
                  </span>
                  <span className="text-sm font-bold tabular-nums text-[color:var(--accent)]">
                    {row.totalWon.toLocaleString('en-US')} gold
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </section>

      {/* ── CTA banner ── */}
      <section className="mx-auto w-full max-w-6xl px-6 pb-20">
        <Card variant="elevated" className="flex flex-col items-center gap-6 p-10 text-center sm:flex-row sm:justify-between sm:text-left">
          <div>
            <h3 className="text-xl font-bold text-[color:var(--text)]">Ready to play?</h3>
            <p className="mt-1 text-sm text-[color:var(--text-muted)]">
              Register and wait for administrator approval to access the casino.
            </p>
          </div>
          <Link
            href="/register"
            className="shrink-0 rounded-xl bg-[color:var(--accent)] px-7 py-3 text-sm font-bold text-[color:var(--bg)] transition hover:brightness-110"
          >
            Ready to play? Request access →
          </Link>
        </Card>
      </section>

      {/* ── Footer ── */}
      <footer className="border-t border-[color:var(--border)] py-6 text-center text-xs text-[color:var(--text-muted)]">
        PARLAMENTUM CASINO · Virtual credits only · No real-money gambling
      </footer>
    </main>
  );
}
