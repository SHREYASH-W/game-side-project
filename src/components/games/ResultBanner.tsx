'use client';

import { motion, AnimatePresence } from 'framer-motion';
import clsx from 'clsx';

interface ResultBannerProps {
  won: boolean | null;
  message: string;
  payout?: number;
}

export function ResultBanner({ won, message, payout }: ResultBannerProps) {
  return (
    <AnimatePresence>
      {won !== null && (
        <motion.div
          initial={{ opacity: 0, y: -20 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -20 }}
          className={clsx(
            'rounded-xl border px-6 py-4 text-center',
            won
              ? 'border-emerald/40 bg-emerald/10 text-emerald'
              : 'border-red-500/40 bg-red-500/10 text-red-400',
          )}
        >
          <p className="text-xl font-bold">{message}</p>
          {payout !== undefined && payout > 0 && (
            <p className="mt-1 text-sm opacity-80">+{payout.toLocaleString()} credits</p>
          )}
        </motion.div>
      )}
    </AnimatePresence>
  );
}
