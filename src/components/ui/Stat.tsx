import type { ReactNode } from 'react';

import { Card } from './Card';
import { Badge } from './Badge';

interface StatProps {
  icon?: ReactNode;
  label: string;
  value: string | number;
  delta?: { value: string; positive?: boolean };
}

export function Stat({ icon, label, value, delta }: StatProps) {
  return (
    <Card className="p-5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-widest text-[color:var(--text-muted)]">
            {label}
          </p>
          <p className="mt-2 text-2xl font-bold tabular-nums text-[color:var(--text)]">{value}</p>
        </div>
        {icon ? (
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[rgb(var(--accent-rgb)/0.12)] text-[color:var(--accent)]">
            {icon}
          </div>
        ) : null}
      </div>
      {delta ? (
        <div className="mt-3">
          <Badge variant={delta.positive ? 'success' : 'danger'}>{delta.value}</Badge>
        </div>
      ) : null}
    </Card>
  );
}
