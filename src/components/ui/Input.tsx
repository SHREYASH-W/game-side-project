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
      <label htmlFor={inputId} className="block text-xs font-semibold uppercase tracking-wider text-[color:var(--text-muted)]">
        {label}
      </label>
      <div className="relative">
        <input
          id={inputId}
          className={clsx(
            'w-full rounded-xl border bg-[color:var(--surface)] px-4 py-3 text-sm text-[color:var(--text)] outline-none transition placeholder:text-[rgb(var(--text-muted-rgb)/0.7)]',
            error
              ? 'border-[color:var(--danger)] focus:border-[color:var(--danger)]'
              : 'border-[color:var(--border)] focus:border-[color:var(--accent)] focus:ring-2 focus:ring-[rgb(var(--accent-rgb)/0.2)]',
            trailing && 'pr-28',
            className,
          )}
          {...props}
        />
        {trailing ? (
          <div className="absolute right-3 top-1/2 -translate-y-1/2">{trailing}</div>
        ) : null}
      </div>
      {hint && !error ? <p className="text-xs text-[color:var(--text-muted)]">{hint}</p> : null}
      {error ? <p className="text-xs text-[color:var(--danger)]">{error}</p> : null}
    </div>
  );
}
