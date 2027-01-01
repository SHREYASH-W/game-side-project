import clsx from 'clsx';

type AlertProps = {
  tone?: 'error' | 'success' | 'info';
  children: React.ReactNode;
};

const TONES: Record<NonNullable<AlertProps['tone']>, string> = {
  error: 'border-[rgb(var(--danger-rgb)/0.4)] bg-[rgb(var(--danger-rgb)/0.1)] text-[color:var(--danger)]',
  success: 'border-[rgb(var(--success-rgb)/0.4)] bg-[rgb(var(--success-rgb)/0.1)] text-[color:var(--success)]',
  info: 'border-[rgb(var(--accent-rgb)/0.3)] bg-[rgb(var(--accent-rgb)/0.1)] text-[color:var(--accent)]',
};

export function Alert({ tone = 'info', children }: AlertProps) {
  return (
    <div className={clsx('rounded-xl border px-4 py-3 text-sm', TONES[tone])}>{children}</div>
  );
}
