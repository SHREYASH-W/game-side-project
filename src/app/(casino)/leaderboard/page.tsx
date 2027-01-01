'use client';

import { useState, useEffect } from 'react';
import clsx from 'clsx';

interface LeaderboardEntry {
  rank: number;
  userId: string;
  username: string;
  displayName: string;
  avatar: string | null;
  totalWon: number;
  totalWagered: number;
  gamesPlayed: number;
}

export default function LeaderboardPage() {
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch('/api/leaderboard')
      .then((r) => r.json())
      .then((d) => setEntries(d.leaderboard ?? []))
      .finally(() => setLoading(false));
  }, []);

  const rankStyle = (rank: number) => {
    if (rank === 1) return 'text-gold text-xl';
    if (rank === 2) return 'text-[color:var(--text-muted)] text-lg';
    if (rank === 3) return 'text-warning text-lg';
    return 'text-[color:var(--text-muted)]';
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <h1 className="text-3xl font-bold text-gold">LEADERBOARD</h1>
      <p className="text-sm text-[color:var(--text-muted)]">Top 50 players by total winnings</p>

      <div className="glass-panel border-gold/20 overflow-hidden">
        {loading ? (
          <p className="p-6 text-[color:var(--text-muted)]">Loading...</p>
        ) : entries.length === 0 ? (
          <p className="p-6 text-[color:var(--text-muted)]">No players yet.</p>
        ) : (
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[color:var(--border)] text-left text-[color:var(--text-muted)]">
                <th className="px-4 py-3">#</th>
                <th className="px-4 py-3">Player</th>
                <th className="px-4 py-3 text-right">Total Won</th>
                <th className="px-4 py-3 text-right">Games</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((entry) => (
                <tr
                  key={entry.userId}
                  className={clsx(
                    'border-b border-[rgb(var(--border-rgb)/0.5)]',
                    entry.rank <= 3 ? 'bg-gold/5' : 'hover:bg-[rgb(var(--surface-rgb)/0.5)]',
                  )}
                >
                  <td className={clsx('px-4 py-3 font-bold', rankStyle(entry.rank))}>
                    {entry.rank === 1 ? '🥇' : entry.rank === 2 ? '🥈' : entry.rank === 3 ? '🥉' : entry.rank}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      {entry.avatar ? (
                        <img src={entry.avatar} alt="" className="h-7 w-7 rounded-full object-cover" />
                      ) : (
                        <div className="flex h-7 w-7 items-center justify-center rounded-full bg-gold/20 text-xs font-bold text-gold">
                          {(entry.displayName ?? entry.username).charAt(0).toUpperCase()}
                        </div>
                      )}
                      <div>
                        <p className="font-medium text-[color:var(--text)]">{entry.displayName || entry.username}</p>
                        <p className="text-xs text-[color:var(--text-muted)]">@{entry.username}</p>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right font-bold text-gold">
                    {entry.totalWon.toLocaleString('en-US')}
                  </td>
                  <td className="px-4 py-3 text-right text-[color:var(--text-muted)]">
                    {entry.gamesPlayed}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
