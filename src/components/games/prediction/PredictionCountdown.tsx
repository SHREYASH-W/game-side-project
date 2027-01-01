'use client';

import { useEffect, useState } from 'react';

/** Returns the current timestamp, refreshed on an interval after mount. */
export function useNow(intervalMs = 1000): number | null {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(timer);
  }, [intervalMs]);
  return now;
}

export function formatCountdown(targetMs: number, nowMs: number): string {
  const diff = targetMs - nowMs;
  if (diff <= 0) return '0s';
  const totalSeconds = Math.floor(diff / 1000);
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor((totalSeconds % 86400) / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (days > 0) return `${days}d ${hours}h ${minutes}m`;
  if (hours > 0) return `${hours}h ${minutes}m ${seconds}s`;
  if (minutes > 0) return `${minutes}m ${seconds}s`;
  return `${seconds}s`;
}

export function PredictionCountdown({
  target,
  prefix,
  expiredLabel = 'Ended',
  className,
}: {
  target: string;
  prefix?: string;
  expiredLabel?: string;
  className?: string;
}) {
  const now = useNow();
  const targetMs = new Date(target).getTime();
  if (now === null) {
    return (
      <span className={className} suppressHydrationWarning>
        {prefix ? `${prefix} …` : '…'}
      </span>
    );
  }
  const ended = targetMs <= now;
  return (
    <span className={className} suppressHydrationWarning>
      {ended ? expiredLabel : `${prefix ? `${prefix} ` : ''}${formatCountdown(targetMs, now)}`}
    </span>
  );
}
