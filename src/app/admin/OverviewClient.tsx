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

function StatCard({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-xl border border-white/10 bg-white/5 p-5">
      <div className="text-xs text-white/40 uppercase tracking-wider mb-1">{label}</div>
      <div className="text-2xl font-bold" style={{ color: '#c9a84c' }}>
        {typeof value === 'number' ? value.toLocaleString('en-US') : value}
      </div>
    </div>
  );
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

  return (
    <div className="space-y-8">
      <h1 className="text-3xl font-bold tracking-widest" style={{ color: '#c9a84c' }}>
        OVERVIEW
      </h1>

      {/* Stat cards */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
        <StatCard label="Total Users" value={stats.totalUsers} />
        <StatCard label="Approved Players" value={stats.approvedPlayers} />
        <StatCard label="Pending Registrations" value={stats.pendingRegistrations} />
        <StatCard label="Active (24h)" value={stats.activePlayers} />
        <StatCard label="Credits Allocated" value={stats.creditsAllocated} />
        <StatCard label="Credits in Circulation" value={stats.creditsInCirculation} />
        <StatCard label="Credits Wagered" value={stats.creditsWagered} />
        <StatCard label="Credits Paid Out" value={stats.creditsPaidOut} />
        <StatCard
          label="Net Movement"
          value={stats.netMovement >= 0 ? `+${stats.netMovement.toLocaleString('en-US')}` : stats.netMovement.toLocaleString('en-US')}
        />
      </div>

      {/* Chart */}
      <div className="rounded-xl border border-white/10 bg-white/5 p-6">
        <h2 className="text-sm font-semibold text-white/60 uppercase tracking-wider mb-4">
          Bets Per Day (Last 30 Days)
        </h2>
        {chartData.length === 0 ? (
          <p className="text-white/40 text-sm">No betting activity in the last 30 days.</p>
        ) : (
          <ResponsiveContainer width="100%" height={220}>
            <BarChart data={chartData} margin={{ top: 0, right: 0, left: 0, bottom: 0 }}>
              <XAxis
                dataKey="day"
                tick={{ fill: 'rgba(255,255,255,0.4)', fontSize: 10 }}
                tickFormatter={(v: string) => v.slice(5)}
              />
              <YAxis tick={{ fill: 'rgba(255,255,255,0.4)', fontSize: 10 }} />
              <Tooltip
                contentStyle={{ background: '#1a1a2e', border: '1px solid rgba(201,168,76,0.3)' }}
                labelStyle={{ color: '#c9a84c' }}
                itemStyle={{ color: '#fff' }}
              />
              <Bar dataKey="bets" fill="#c9a84c" radius={[4, 4, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        )}
      </div>

      {/* Pending registrations */}
      <div className="rounded-xl border border-white/10 bg-white/5 p-6">
        <h2 className="text-sm font-semibold text-white/60 uppercase tracking-wider mb-4">
          Pending Registrations
        </h2>
        {actionMsg && (
          <div className="mb-3 text-sm font-medium" style={{ color: '#10b981' }}>
            {actionMsg}
          </div>
        )}
        {pendingList.length === 0 ? (
          <p className="text-white/40 text-sm">No pending registrations.</p>
        ) : (
          <ul className="space-y-2">
            {pendingList.map((u) => (
              <li
                key={u.id}
                className="flex items-center justify-between gap-4 rounded-lg bg-white/5 px-4 py-3"
              >
                <div>
                  <span className="font-medium text-white">{u.username}</span>
                  <span className="ml-2 text-sm text-white/40">{maskEmail(u.email)}</span>
                  <span className="ml-2 text-xs text-white/30">
                    {new Date(u.createdAt).toLocaleDateString()}
                  </span>
                </div>
                <div className="flex gap-2">
                  <button
                    onClick={() => handleStatus(u.id, 'approve')}
                    className="rounded px-3 py-1 text-xs font-semibold transition-colors hover:opacity-90"
                    style={{ background: '#10b981', color: '#fff' }}
                  >
                    Approve
                  </button>
                  <button
                    onClick={() => handleStatus(u.id, 'reject')}
                    className="rounded px-3 py-1 text-xs font-semibold transition-colors hover:opacity-90"
                    style={{ background: '#ef4444', color: '#fff' }}
                  >
                    Reject
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
