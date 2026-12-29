import clsx from 'clsx';
import type { InputHTMLAttributes, ReactNode } from 'react';

type InputProps = InputHTMLAttributes<HTMLInputElement> & {
  label: string;
  hint?: string;
  error?: string | null;
  trailing?: ReactNode;
};

export function Input({ label, hint, error, trailing, className, id, ...props }: InputProps) {
  const inputId = id ?? props.name;
  return (
    <div className="space-y-1.5">
      <label htmlFor={inputId} className="block text-xs font-semibold uppercase tracking-wider text-neutral-400">
        {label}
      </label>
      <div className="relative">
        <input
          id={inputId}
          className={clsx(
            'w-full rounded-xl border bg-black/40 px-4 py-3 text-sm text-neutral-100 outline-none transition placeholder:text-neutral-600',
            error
              ? 'border-red-500/60 focus:border-red-400'
              : 'border-white/10 focus:border-gold/60 focus:ring-2 focus:ring-gold/20',
            trailing && 'pr-28',
            className,
          )}
          {...props}
        />
        {trailing ? (
          <div className="absolute right-3 top-1/2 -translate-y-1/2">{trailing}</div>
        ) : null}
      </div>
      {hint && !error ? <p className="text-xs text-neutral-500">{hint}</p> : null}
      {error ? <p className="text-xs text-red-400">{error}</p> : null}
    </div>
  );
}
