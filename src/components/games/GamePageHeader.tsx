import Link from 'next/link';
import clsx from 'clsx';
import type { ReactNode } from 'react';

interface GamePageHeaderProps {
  emoji: string;
  title: string;
  breadcrumb: string;
  children?: ReactNode;
  className?: string;
}

/**
 * Shared page header for game pages: themed emoji square, game name in accent
 * caps and a muted breadcrumb back to the lobby. `children` renders on the
 * right-hand side (sound toggles, extra actions, subtitles).
 */
export function GamePageHeader({ emoji, title, breadcrumb, children, className }: GamePageHeaderProps) {
  return (
    <div className={clsx('flex flex-wrap items-center justify-between gap-4', className)}>
      <div className="flex items-center gap-4">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-[rgb(var(--accent-rgb)/0.4)] bg-[color:var(--surface)] text-2xl shadow-inner">
          {emoji}
        </span>
        <div>
          <h1 className="text-2xl font-extrabold uppercase tracking-[0.2em] text-[color:var(--accent)] sm:text-3xl">
            {title}
          </h1>
          <Link
            href="/casino"
            className="text-[11px] uppercase tracking-[0.25em] text-[color:var(--text-muted)] transition-colors hover:text-[color:var(--accent)]"
          >
            Casino / {breadcrumb}
          </Link>
        </div>
      </div>
      {children ? <div className="flex flex-wrap items-center gap-2">{children}</div> : null}
    </div>
  );
}
