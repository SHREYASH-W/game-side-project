'use client';

import { useState } from 'react';

import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';

interface ProfileEditorProps {
  username: string;
  initialDisplayName: string;
  initialAvatar: string;
}

export default function ProfileEditor({ username, initialDisplayName, initialAvatar }: ProfileEditorProps) {
  const [displayName, setDisplayName] = useState(initialDisplayName);
  const [avatar, setAvatar] = useState(initialAvatar);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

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

  return (
    <Card className="p-6">
      <div className="mb-5 border-b border-[color:var(--border)] pb-4">
        <h2 className="text-sm font-bold uppercase tracking-[0.2em] text-[color:var(--accent)]">
          Edit Profile
        </h2>
      </div>
      <div className="space-y-4">
        <div>
          <span className="mb-1 block text-xs font-semibold uppercase tracking-wider text-[color:var(--text-muted)]">
            Username
          </span>
          <p className="text-[color:var(--text)]">{username}</p>
        </div>

        <Input
          label="Display Name"
          name="displayName"
          type="text"
          value={displayName}
          onChange={(e) => setDisplayName(e.target.value)}
          maxLength={32}
          placeholder="Your display name"
        />

        <Input
          label="Avatar URL"
          name="avatar"
          type="url"
          value={avatar}
          onChange={(e) => setAvatar(e.target.value)}
          placeholder="https://..."
        />

        <Button variant="primary" onClick={save} disabled={saving}>
          {saved ? '✓ Saved' : saving ? 'Saving...' : 'Save Changes'}
        </Button>
      </div>
    </Card>
  );
}
