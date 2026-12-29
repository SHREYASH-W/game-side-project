'use client';

import { useState, useEffect } from 'react';
import { motion } from 'framer-motion';

import { GamePanel } from '@/components/games/GamePanel';
import { BalanceBadge } from '@/components/games/BalanceBadge';

interface ProfileData {
  user: { username: string; email: string; role: string; createdAt: string };
  profile: { displayName: string; avatar: string | null; totalWagered: number; totalWon: number; gamesPlayed: number } | null;
  balance: number;
}

export default function ProfilePage() {
  const [data, setData] = useState<ProfileData | null>(null);
  const [displayName, setDisplayName] = useState('');
  const [avatar, setAvatar] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    fetch('/api/users/me')
      .then((r) => r.json())
      .then((d: ProfileData) => {
        setData(d);
        setDisplayName(d.profile?.displayName ?? '');
        setAvatar(d.profile?.avatar ?? '');
      });
  }, []);

  const save = async () => {
    setSaving(true);
    setSaved(false);
    const res = await fetch('/api/users/me', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ displayName: displayName || undefined, avatar: avatar || undefined }),
    });
    if (res.ok) {
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    }
    setSaving(false);
  };

  if (!data) {
    return <div className="text-white/50">Loading...</div>;
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-3xl font-bold text-gold">PROFILE</h1>
        <BalanceBadge balance={data.balance} />
      </div>

      {/* Stats */}
      <div className="grid grid-cols-3 gap-4">
        {[
          { label: 'Games Played', value: data.profile?.gamesPlayed ?? 0 },
          { label: 'Total Wagered', value: data.profile?.totalWagered ?? 0 },
          { label: 'Total Won', value: data.profile?.totalWon ?? 0 },
        ].map((stat) => (
          <motion.div
            key={stat.label}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className="glass-panel border-gold/20 p-4 text-center"
          >
            <p className="text-2xl font-bold text-gold">{stat.value.toLocaleString('en-US')}</p>
            <p className="mt-1 text-xs text-white/50">{stat.label}</p>
          </motion.div>
        ))}
      </div>

      {/* Edit form */}
      <GamePanel title="Edit Profile">
        <div className="space-y-4">
          <div>
            <label className="mb-1 block text-sm text-white/60">Username</label>
            <p className="text-white">{data.user.username}</p>
          </div>

          <div>
            <label className="mb-1 block text-sm text-white/60">Display Name</label>
            <input
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              maxLength={32}
              className="w-full rounded-lg border border-white/20 bg-white/5 px-3 py-2 text-white focus:border-gold focus:outline-none"
              placeholder="Your display name"
            />
          </div>

          <div>
            <label className="mb-1 block text-sm text-white/60">Avatar URL</label>
            <input
              type="url"
              value={avatar}
              onChange={(e) => setAvatar(e.target.value)}
              className="w-full rounded-lg border border-white/20 bg-white/5 px-3 py-2 text-white focus:border-gold focus:outline-none"
              placeholder="https://..."
            />
          </div>

          <button
            onClick={save}
            disabled={saving}
            className="rounded-xl bg-gold px-6 py-2.5 font-bold text-background transition-colors hover:bg-gold-light disabled:opacity-40"
          >
            {saved ? '✓ Saved' : saving ? 'Saving...' : 'Save Changes'}
          </button>
        </div>
      </GamePanel>
    </div>
  );
}
