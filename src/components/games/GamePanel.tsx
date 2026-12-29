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
      'glass-panel border-gold/15 p-6 shadow-inner',
      className,
    )}>
      <div className="mb-5 flex items-center gap-2 border-b border-white/[0.06] pb-4">
        {icon && <span className="text-gold/70">{icon}</span>}
        <h2 className="text-sm font-bold uppercase tracking-[0.2em] text-gold/70">{title}</h2>
      </div>
      {children}
    </div>
  );
}
