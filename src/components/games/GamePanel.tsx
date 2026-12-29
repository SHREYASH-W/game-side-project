'use client';

import clsx from 'clsx';

interface GamePanelProps {
  title: string;
  children: React.ReactNode;
  className?: string;
}

export function GamePanel({ title, children, className }: GamePanelProps) {
  return (
    <div className={clsx('glass-panel border-gold/20 p-6', className)}>
      <h2 className="mb-4 text-lg font-bold tracking-wide text-gold">{title}</h2>
      {children}
    </div>
  );
}
