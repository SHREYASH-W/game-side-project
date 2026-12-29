import clsx from 'clsx';
import type { HTMLAttributes } from 'react';

export function GlassCard({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={clsx('glass-panel border-gold/20 p-8 shadow-2xl shadow-black/60', className)}
      {...props}
    />
  );
}
