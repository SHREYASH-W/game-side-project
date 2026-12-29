'use client';

import Link from 'next/link';
import { motion } from 'framer-motion';

const features = [
  {
    icon: '🎰',
    title: 'Slot Machine',
    desc: 'Three-reel slots with animated spins, configurable symbols, and a progressive jackpot.',
  },
  {
    icon: '🃏',
    title: 'Blackjack',
    desc: 'Classic 21 with hit, stand, double down, and split. Dealer stands on 17.',
  },
  {
    icon: '🎡',
    title: 'Roulette',
    desc: 'European roulette with red/black, odds/evens, dozens, columns, and single-number bets.',
  },
  {
    icon: '🎲',
    title: 'Dice',
    desc: 'Over/under betting with configurable dice and probability-driven multipliers.',
  },
  {
    icon: '🪙',
    title: 'Coin Flip',
    desc: 'Heads or tails — the simplest bet on the floor with configurable payouts.',
  },
  {
    icon: '♠️',
    title: 'Poker',
    desc: 'Multiplayer Texas Hold\'em over live WebSockets. Up to 6 players per table.',
  },
];

const container = {
  hidden: {},
  show: { transition: { staggerChildren: 0.08 } },
};

const item = {
  hidden: { opacity: 0, y: 24 },
  show: { opacity: 1, y: 0, transition: { duration: 0.45, ease: 'easeOut' } },
};

export default function LandingPage() {
  return (
    <main className="min-h-screen flex flex-col">
      {/* ── Nav ── */}
      <nav className="sticky top-0 z-50 border-b border-white/5 bg-background/80 backdrop-blur-xl">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <span className="text-sm font-bold tracking-[0.3em] text-gold-light">
            PARLAMENTUM CASINO
          </span>
          <div className="flex items-center gap-3">
            <Link
              href="/login"
              className="rounded-lg border border-white/10 px-4 py-1.5 text-sm text-neutral-300 transition hover:border-gold/40 hover:text-gold-light"
            >
              Sign in
            </Link>
            <Link
              href="/register"
              className="rounded-lg bg-gold px-4 py-1.5 text-sm font-semibold text-background transition hover:bg-gold-light"
            >
              Request access
            </Link>
          </div>
        </div>
      </nav>

      {/* ── Hero ── */}
      <section className="flex flex-1 flex-col items-center justify-center px-6 py-24 text-center">
        <motion.div
          initial={{ opacity: 0, y: 32 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.7, ease: 'easeOut' }}
          className="max-w-3xl"
        >
          <p className="mb-4 text-xs font-semibold uppercase tracking-[0.4em] text-gold/70">
            Private · Members only
          </p>
          <h1 className="text-5xl font-extrabold leading-tight tracking-tight text-white sm:text-6xl">
            The{' '}
            <span className="bg-gradient-to-r from-gold to-gold-light bg-clip-text text-transparent">
              Parlamentum
            </span>{' '}
            Casino
          </h1>
          <p className="mx-auto mt-6 max-w-xl text-base text-neutral-400">
            A premium virtual casino for the Parlamentum community. Play with
            casino credits — no real money, full house rules.
          </p>

          <div className="mt-10 flex flex-wrap items-center justify-center gap-4">
            <Link
              href="/register"
              className="rounded-xl bg-gold px-8 py-3 text-sm font-bold tracking-wide text-background transition hover:bg-gold-light"
            >
              Request access
            </Link>
            <Link
              href="/login"
              className="rounded-xl border border-white/10 px-8 py-3 text-sm font-semibold text-neutral-300 transition hover:border-gold/40 hover:text-gold-light"
            >
              Sign in
            </Link>
          </div>
        </motion.div>

        {/* stat strip */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ delay: 0.5, duration: 0.6 }}
          className="mt-16 flex flex-wrap justify-center gap-10 text-center"
        >
          {[
            { label: 'Games available', value: '6' },
            { label: 'Platform credits', value: 'Virtual' },
            { label: 'Admin controlled', value: '100%' },
          ].map((s) => (
            <div key={s.label}>
              <div className="text-3xl font-bold text-gold-light">{s.value}</div>
              <div className="mt-1 text-xs uppercase tracking-widest text-neutral-500">
                {s.label}
              </div>
            </div>
          ))}
        </motion.div>
      </section>

      {/* ── Divider ── */}
      <div className="mx-auto w-full max-w-6xl px-6">
        <div className="h-px bg-gradient-to-r from-transparent via-gold/20 to-transparent" />
      </div>

      {/* ── Games grid ── */}
      <section className="mx-auto w-full max-w-6xl px-6 py-20">
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.5 }}
          className="mb-12 text-center"
        >
          <h2 className="text-2xl font-bold tracking-wide text-white">
            What&apos;s on the floor
          </h2>
          <p className="mt-2 text-sm text-neutral-500">
            All games run server-side with cryptographic randomness.
          </p>
        </motion.div>

        <motion.div
          variants={container}
          initial="hidden"
          whileInView="show"
          viewport={{ once: true }}
          className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
        >
          {features.map((f) => (
            <motion.div
              key={f.title}
              variants={item}
              className="glass-panel p-6 transition hover:border-gold/20"
            >
              <div className="mb-3 text-3xl">{f.icon}</div>
              <h3 className="mb-1 font-semibold text-gold-light">{f.title}</h3>
              <p className="text-sm text-neutral-400">{f.desc}</p>
            </motion.div>
          ))}
        </motion.div>
      </section>

      {/* ── CTA banner ── */}
      <section className="mx-auto w-full max-w-6xl px-6 pb-20">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.5 }}
          className="glass-panel flex flex-col items-center gap-6 p-12 text-center sm:flex-row sm:justify-between sm:text-left"
        >
          <div>
            <h3 className="text-xl font-bold text-white">
              Ready to play?
            </h3>
            <p className="mt-1 text-sm text-neutral-400">
              Register and wait for administrator approval to access the casino.
            </p>
          </div>
          <Link
            href="/register"
            className="shrink-0 rounded-xl bg-gold px-8 py-3 text-sm font-bold text-background transition hover:bg-gold-light"
          >
            Request access →
          </Link>
        </motion.div>
      </section>

      {/* ── Footer ── */}
      <footer className="border-t border-white/5 py-6 text-center text-xs text-neutral-600">
        PARLAMENTUM CASINO · Virtual credits only · No real-money gambling
      </footer>
    </main>
  );
}
