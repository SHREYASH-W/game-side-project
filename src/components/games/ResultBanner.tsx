'use client';

import { motion, AnimatePresence } from 'framer-motion';
import { Trophy, XCircle } from '@/components/ui/Icons';

interface ResultBannerProps {
  won: boolean | null;
  message: string;
  payout?: number;
}

export function ResultBanner({ won, message, payout }: ResultBannerProps) {
  return (
    <AnimatePresence mode="wait">
      {won !== null && (
        <motion.div
          key={String(won) + message}
          initial={{ opacity: 0, scale: 0.95, y: 10 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: -10 }}
          transition={{ type: 'spring', stiffness: 300, damping: 24 }}
          className={`relative overflow-hidden rounded-2xl border px-6 py-5 text-center ${
            won
              ? 'border-emerald/30 bg-gradient-to-br from-emerald/15 via-emerald/5 to-transparent shadow-lg shadow-emerald/10'
              : 'border-red-500/20 bg-gradient-to-br from-red-500/10 via-red-500/5 to-transparent'
          }`}
        >
          {/* Background shimmer on win */}
          {won && (
            <motion.div
              className="pointer-events-none absolute inset-0 bg-gradient-to-r from-transparent via-white/5 to-transparent"
              animate={{ x: ['-100%', '100%'] }}
              transition={{ duration: 1.2, ease: 'easeInOut' }}
            />
          )}

          <div className="relative flex flex-col items-center gap-2">
            <span className={`flex h-10 w-10 items-center justify-center rounded-full ${
              won ? 'bg-emerald/20 text-emerald' : 'bg-red-500/20 text-red-400'
            }`}>
              {won ? <Trophy size={20} /> : <XCircle size={20} />}
            </span>
            <p className={`text-lg font-bold ${won ? 'text-emerald' : 'text-red-400'}`}>
              {message}
            </p>
            {payout !== undefined && payout > 0 && (
              <motion.p
                initial={{ scale: 0.8, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ delay: 0.15 }}
                className="text-sm font-semibold text-white/60"
              >
                +{payout.toLocaleString('en-US')} credits
              </motion.p>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
