import clsx from 'clsx';
import type { ButtonHTMLAttributes, ReactNode } from 'react';

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'success' | 'warning';
  size?: 'sm' | 'md' | 'lg';
  loading?: boolean;
  children: ReactNode;
};

const VARIANTS: Record<NonNullable<ButtonProps['variant']>, string> = {
  primary:
    'bg-[color:var(--accent)] text-[color:var(--bg)] font-semibold hover:brightness-110',
  secondary:
    'border border-[color:var(--accent)] bg-[color:var(--surface)] text-[color:var(--text)] font-medium hover:border-[rgb(var(--accent-rgb)/0.7)] hover:text-[color:var(--accent)]',
  ghost:
    'text-[color:var(--accent)] font-medium hover:bg-[rgb(var(--accent-rgb)/0.08)]',
  danger:
    'bg-[color:var(--danger)] text-[color:var(--text)] font-semibold hover:brightness-110',
  success:
    'bg-[color:var(--success)] text-[color:var(--text)] font-semibold hover:brightness-110',
  warning:
    'bg-[color:var(--warning)] text-[color:var(--bg)] font-semibold hover:brightness-110',
};

const SIZES: Record<NonNullable<ButtonProps['size']>, string> = {
  sm: 'px-3 py-1.5 text-xs',
  md: 'px-5 py-2.5 text-sm',
  lg: 'px-7 py-3.5 text-base',
};

export function Button({
  variant = 'primary',
  size = 'md',
  loading = false,
  className,
  children,
  disabled,
  ...props
}: ButtonProps) {
  return (
    <button
      className={clsx(
        'group relative inline-flex items-center justify-center gap-2 overflow-hidden rounded-xl tracking-wide transition disabled:cursor-not-allowed disabled:opacity-50',
        SIZES[size],
        VARIANTS[variant],
        className,
      )}
      disabled={disabled || loading}
      {...props}
    >
      {variant === 'primary' && (
        <span
          aria-hidden
          className="pointer-events-none absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/25 to-transparent transition-transform duration-700 ease-out group-hover:translate-x-full"
        />
      )}
      {loading && (
        <span
          aria-hidden
          className="h-4 w-4 shrink-0 animate-spin rounded-full border-2 border-current border-t-transparent"
        />
      )}
      <span className="relative inline-flex items-center gap-2">{children}</span>
    </button>
  );
}
