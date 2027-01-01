'use client';

import { useState } from 'react';

import { maskEmail } from '@/lib/format';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
} from 'recharts';

import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Stat } from '@/components/ui/Stat';
import {
  Coins,
  Dices,
  Gift,
  TrendingDown,
  TrendingUp,
  UserCheck,
  Users,
  Zap,
} from '@/components/ui/Icons';

interface Stats {
  totalUsers: number;
  approvedPlayers: number;
  pendingRegistrations: number;
  activePlayers: number;
  creditsAllocated: number;
  creditsInCirculation: number;
  creditsWagered: number;
  creditsPaidOut: number;
  netMovement: number;
}

interface ChartPoint {
  day: string;
  bets: number;
}

interface PendingUser {
  id: string;
  username: string;
  email: string;
  createdAt: string;
}

interface Props {
  stats: Stats;
  chartData: ChartPoint[];
  pendingUsers: PendingUser[];
}

export function OverviewClient({ stats, chartData, pendingUsers }: Props) {
  const [pendingList, setPendingList] = useState(pendingUsers);
  const [actionMsg, setActionMsg] = useState('');

  async function handleStatus(userId: string, action: 'approve' | 'reject') {
    const res = await fetch(`/api/admin/users/${userId}/status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action }),
    });
    if (res.ok) {
      setPendingList((prev) => prev.filter((u) => u.id !== userId));
      setActionMsg(`User ${action}d successfully.`);
    } else {
      setActionMsg('Action failed.');
    }
    setTimeout(() => setActionMsg(''), 3000);
  }

  const netMovementLabel =
    stats.netMovement >= 0
      ? `+${stats.netMovement.toLocaleString('en-US')}`
      : stats.netMovement.toLocaleString('en-US');

  return (
    <div className="space-y-8">
      <h1 className="text-3xl font-bold tracking-widest text-[color:var(--accent)]">OVERVIEW</h1>

      {/* Stat cards */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-4">
        <Stat icon={<Users size={18} />} label="Total Users" value={stats.totalUsers.toLocaleString('en-US')} />
        <Stat icon={<UserCheck size={18} />} label="Approved Players" value={stats.approvedPlayers.toLocaleString('en-US')} />
        <Stat icon={<Zap size={18} />} label="Pending Registrations" value={stats.pendingRegistrations.toLocaleString('en-US')} />
        <Stat icon={<Dices size={18} />} label="Active (24h)" value={stats.activePlayers.toLocaleString('en-US')} />
        <Stat icon={<Gift size={18} />} label="Credits Allocated" value={stats.creditsAllocated.toLocaleString('en-US')} />
        <Stat icon={<Coins size={18} />} label="Credits in Circulation" value={stats.creditsInCirculation.toLocaleString('en-US')} />
        <Stat icon={<TrendingUp size={18} />} label="Credits Wagered" value={stats.creditsWagered.toLocaleString('en-US')} />
        <Stat icon={<TrendingDown size={18} />} label="Credits Paid Out" value={stats.creditsPaidOut.toLocaleString('en-US')} />
        <Stat
          icon={stats.netMovement >= 0 ? <TrendingUp size={18} /> : <TrendingDown size={18} />}
          label="Net Movement"
          value={netMovementLabel}
        />
      </div>

      {/* Chart */}
      <Card className="p-6">
        <h2 className="mb-4 text-sm font-semibold uppercase tracking-wider text-[color:var(--text-muted)]">
          Bets Per Day (Last 30 Days)
        </h2>
        {chartData.length === 0 ? (
          <p className="text-sm text-[color:var(--text-muted)]">No betting activity in the last 30 days.</p>
        ) : (
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={chartData} margin={{ top: 0, right: 0, left: 0, bottom: 0 }}>
              <XAxis
                dataKey="day"
                tick={{ fill: 'var(--text-muted)', fontSize: 10 }}
                tickFormatter={(v: string) => v.slice(5)}
              />
              <YAxis tick={{ fill: 'var(--text-muted)', fontSize: 10 }} />
              <Tooltip
                contentStyle={{ background: 'var(--surface)', border: '1px solid var(--border)' }}
                labelStyle={{ color: 'var(--accent)' }}
                itemStyle={{ color: 'var(--text)' }}
              />
              <Bar dataKey="bets" fill="var(--accent)" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        )}
      </Card>

      {/* Pending registrations */}
      <Card className="p-6">
        <h2 className="mb-4 text-sm font-semibold uppercase tracking-wider text-[color:var(--text-muted)]">
          Pending Registrations
        </h2>
        {actionMsg && (
          <div className="mb-3 text-sm font-medium text-[color:var(--success)]">{actionMsg}</div>
        )}
        {pendingList.length === 0 ? (
          <p className="text-sm text-[color:var(--text-muted)]">No pending registrations.</p>
        ) : (
          <ul className="space-y-2">
            {pendingList.map((u) => (
              <li
                key={u.id}
                className="flex items-center justify-between gap-4 rounded-xl bg-[rgb(var(--bg-rgb)/0.4)] px-4 py-3"
              >
                <div>
                  <span className="font-medium text-[color:var(--text)]">{u.username}</span>
                  <span className="ml-2 text-sm text-[color:var(--text-muted)]">{maskEmail(u.email)}</span>
                  <span className="ml-2 text-xs text-[color:var(--text-muted)]">
                    {new Date(u.createdAt).toLocaleDateString()}
                  </span>
                </div>
                <div className="flex gap-2">
                  <Button size="sm" variant="success" onClick={() => handleStatus(u.id, 'approve')}>
                    Approve
                  </Button>
                  <Button size="sm" variant="danger" onClick={() => handleStatus(u.id, 'reject')}>
                    Reject
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
