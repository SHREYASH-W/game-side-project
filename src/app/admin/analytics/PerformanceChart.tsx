'use client';

import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from 'recharts';

interface DailyEntry {
  date: string;
  wagered: number;
  paidOut: number;
}

interface Props {
  data: DailyEntry[];
}

function shortDate(iso: string): string {
  // "2024-07-15" → "Jul 15"
  const d = new Date(iso + 'T00:00:00Z');
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });
}

export function PerformanceChart({ data }: Props) {
  const chartData = data.map((d) => ({
    label: shortDate(d.date),
    Wagered: d.wagered,
    'Paid Out': d.paidOut,
  }));

  return (
    <ResponsiveContainer width="100%" height={300}>
      <BarChart data={chartData} margin={{ top: 4, right: 8, left: 8, bottom: 4 }}>
        <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
        <XAxis
          dataKey="label"
          tick={{ fill: 'var(--text-muted)', fontSize: 11 }}
          interval={4}
          axisLine={false}
          tickLine={false}
        />
        <YAxis
          tick={{ fill: 'var(--text-muted)', fontSize: 11 }}
          axisLine={false}
          tickLine={false}
          width={60}
          tickFormatter={(v: number) =>
            v >= 1000 ? `${(v / 1000).toFixed(0)}k` : String(v)
          }
        />
        <Tooltip
          contentStyle={{
            background: 'var(--surface)',
            border: '1px solid var(--border)',
            borderRadius: 8,
            color: 'var(--text)',
          }}
          itemStyle={{ color: 'var(--text)' }}
          labelStyle={{ color: 'var(--accent)' }}
        />
        <Legend wrapperStyle={{ color: 'var(--text-muted)', fontSize: 12 }} />
        <Bar dataKey="Wagered" fill="var(--accent)" radius={[3, 3, 0, 0]} maxBarSize={16} />
        <Bar dataKey="Paid Out" fill="var(--accent-secondary)" radius={[3, 3, 0, 0]} maxBarSize={16} />
      </BarChart>
    </ResponsiveContainer>
  );
}
