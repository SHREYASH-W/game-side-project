import clsx from 'clsx';

interface SkeletonProps {
  className?: string;
}

export function Skeleton({ className }: SkeletonProps) {
  return (
    <div
      aria-hidden
      className={clsx('shimmer h-4 w-full rounded-xl bg-[rgb(var(--surface-rgb)/0.6)]', className)}
    />
  );
}
