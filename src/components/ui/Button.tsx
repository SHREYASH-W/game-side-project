import clsx from 'clsx';
import type { ButtonHTMLAttributes, ReactNode } from 'react';

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'danger';
  loading?: boolean;
  children: ReactNode;
};

const VARIANTS: Record<NonNullable<ButtonProps['variant']>, string> = {
  primary:
    'bg-gradient-to-b from-gold-light to-gold text-black font-semibold hover:brightness-110 disabled:opacity-50',
  secondary:
    'border border-white/15 bg-white/5 text-neutral-200 hover:border-gold/50 hover:text-gold-light',
  danger:
    'border border-red-500/40 bg-red-500/10 text-red-300 hover:border-red-400',
};

export function Button({
  variant = 'primary',
  loading = false,
  className,
  children,
  disabled,
  ...props
}: ButtonProps) {
  return (
    <button
      className={clsx(
        'inline-flex items-center justify-center gap-2 rounded-xl px-5 py-3 text-sm tracking-wide transition disabled:cursor-not-allowed',
        VARIANTS[variant],
        className,
      )}
      disabled={disabled || loading}
      {...props}
    >
      {loading ? <span className="animate-pulse">Working…</span> : children}
    </button>
  );
}
