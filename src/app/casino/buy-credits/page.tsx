'use client';

import { useState } from 'react';

import { User } from '@/components/ui/Icons';
import { Alert } from '@/components/ui/Alert';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';

const MAX_BUY = 50_000;

export default function BuyCreditsPage() {
  const [username, setUsername] = useState('');
  const [credits, setCredits] = useState('');
  const [status, setStatus] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');
  const [statusMsg, setStatusMsg] = useState('');

  const gold = Math.floor(Number(credits) / 10);
  const validCredits = Number(credits) % 10 === 0;
  const inRange = Number(credits) > 0 && Number(credits) <= MAX_BUY;
  const canSubmit = validCredits && inRange && status !== 'loading';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatus('loading');
    setStatusMsg('');

    try {
      const res = await fetch('/api/credits/buy', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, credits: Number(credits) }),
      });
      const data = await res.json();

      if (!res.ok) {
        setStatus('error');
        setStatusMsg(data?.message ?? 'Purchase request failed.');
        return;
      }

      setStatus('success');
      setStatusMsg(data.message ?? 'Purchase request sent to admin.');
    } catch {
      setStatus('error');
      setStatusMsg('Network error. Please try again.');
    }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-extrabold uppercase tracking-[0.2em] text-[color:var(--accent)] sm:text-3xl">
          Buy Credits
        </h1>
        <Badge variant="gold">Max {MAX_BUY.toLocaleString('en-US')} credits</Badge>
      </div>

      <Card className="p-6">
        <form onSubmit={handleSubmit} className="space-y-4">
          <Input
            label="Your in-game username"
            name="username"
            type="text"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            maxLength={64}
            placeholder="Enter your username"
            disabled={status === 'loading'}
          />

          <div>
            <Input
              label="Credits to buy"
              name="credits"
              type="number"
              value={credits}
              onChange={(e) => setCredits(e.target.value)}
              min="10"
              max={String(MAX_BUY)}
              step="10"
              placeholder="e.g. 1000"
              disabled={status === 'loading'}
            />
            <p className="mt-1 text-xs text-[color:var(--text-muted)]">
              {validCredits ? `Cost: ${gold.toLocaleString('en-US')} gold` : 'Enter a multiple of 10 credits'}
            </p>
          </div>

          <Button type="submit" variant="primary" size="lg" className="w-full" disabled={!canSubmit}>
            {status === 'loading' ? 'Sending request…' : 'Request Purchase'}
          </Button>

          <p className="text-xs text-[color:var(--text-muted)]">
            10 credits = 1 gold · Max {MAX_BUY.toLocaleString('en-US')} credits ({(MAX_BUY / 10).toLocaleString('en-US')} gold)
          </p>
        </form>
      </Card>

      {status !== 'idle' && (
        <Alert tone={status === 'success' ? 'success' : 'error'}>{statusMsg}</Alert>
      )}

      <Card className="border-[rgb(var(--accent-rgb)/0.25)] bg-[rgb(var(--accent-rgb)/0.05)] p-4">
        <div className="mb-3 flex items-start gap-3">
          <User size={18} className="mt-0.5 text-gold" />
          <div>
            <p className="text-sm font-semibold text-[color:var(--text)]">Important</p>
            <p className="text-xs text-[color:var(--text-muted)]">
              After submitting, message <b>shreyash</b> in the game to offer him a
              contract and arrange payment. An admin will allocate your credits once the
              contract is confirmed.
            </p>
          </div>
        </div>
      </Card>
    </div>
  );
}
