import clsx from 'clsx';

type AlertProps = {
  tone?: 'error' | 'success' | 'info';
  children: React.ReactNode;
};

const TONES: Record<NonNullable<AlertProps['tone']>, string> = {
  error: 'border-red-500/40 bg-red-500/10 text-red-200',
  success: 'border-emerald/40 bg-emerald/10 text-emerald-200',
  info: 'border-gold/30 bg-gold/10 text-gold-light',
};

export function Alert({ tone = 'info', children }: AlertProps) {
  return (
    <div className={clsx('rounded-xl border px-4 py-3 text-sm', TONES[tone])}>{children}</div>
  );
}
