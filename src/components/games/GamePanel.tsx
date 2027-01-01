'use client';

import clsx from 'clsx';

interface GamePanelProps {
  title: string;
  children: React.ReactNode;
  className?: string;
  icon?: React.ReactNode;
}

export function GamePanel({ title, children, className, icon }: GamePanelProps) {
  return (
    <div className={clsx(
      'glass-panel p-6 shadow-inner',
      className,
    )}>
      <div className="mb-5 flex items-center gap-2 border-b border-[color:var(--border)] pb-4">
        {icon && <span className="text-[color:var(--accent)]">{icon}</span>}
        <h2 className="text-sm font-bold uppercase tracking-[0.2em] text-[color:var(--accent)]">{title}</h2>
      </div>
      {children}
    </div>
  );
}
