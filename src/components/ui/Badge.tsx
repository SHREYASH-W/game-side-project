import clsx from 'clsx';
import type { ReactNode } from 'react';

interface BadgeProps {
  variant?: 'success' | 'warning' | 'danger' | 'info' | 'gold';
  className?: string;
  children: ReactNode;
}

const VARIANTS: Record<NonNullable<BadgeProps['variant']>, string> = {
  success: 'bg-[rgb(var(--success-rgb)/0.15)] text-[color:var(--success)]',
  warning: 'bg-[rgb(var(--warning-rgb)/0.15)] text-[color:var(--warning)]',
  danger: 'bg-[rgb(var(--danger-rgb)/0.15)] text-[color:var(--danger)]',
  info: 'bg-[rgb(var(--info-rgb)/0.15)] text-[color:var(--info)]',
  gold: 'bg-[rgb(var(--accent-rgb)/0.15)] text-[color:var(--accent)]',
};

export function Badge({ variant = 'gold', className, children }: BadgeProps) {
  return (
    <span
      className={clsx(
        'inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold',
        VARIANTS[variant],
        className,
      )}
    >
      {children}
    </span>
  );
}
