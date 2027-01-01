import Link from 'next/link';
import clsx from 'clsx';
import type { ReactNode } from 'react';

interface CardProps {
  variant?: 'default' | 'elevated' | 'game';
  className?: string;
  children: ReactNode;
  onClick?: () => void;
  href?: string;
}

const VARIANTS: Record<NonNullable<CardProps['variant']>, string> = {
  default: 'shadow-sm',
  elevated: 'shadow-xl shadow-black/30',
  game: clsx(
    'cursor-pointer transition-all duration-300',
    'hover:-translate-y-1.5 hover:border-[color:var(--accent)]',
    'hover:shadow-[0_0_30px_-6px_rgb(var(--accent-rgb)/0.35)]',
  ),
};

export function Card({ variant = 'default', className, children, onClick, href }: CardProps) {
  const card = (
    <div
      onClick={onClick}
      className={clsx(
        'texture-damask rounded-2xl border border-[color:var(--border)] bg-[rgb(var(--surface-rgb)/0.72)] backdrop-blur-md',
        VARIANTS[variant],
        className,
      )}
    >
      {children}
    </div>
  );

  if (href) {
    return (
      <Link href={href} className="block">
        {card}
      </Link>
    );
  }
  return card;
}
