'use client';

import { useState } from 'react';

import { DollarSign, User } from '@/components/ui/Icons';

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
      <div className="flex items-center justify-between">
        <h1 className="text-3xl font-bold text-gold">Buy Credits</h1>
        <span className="text-xs text-white/40 uppercase tracking-wider">
          Max {MAX_BUY.toLocaleString()} credits
        </span>
      </div>

      <div className="rounded-xl border border-gold/15 bg-white/5 p-6 shadow-inner">
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="mb-2 block text-sm text-white/60">
              Your in-game username
            </label>
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              maxLength={64}
              placeholder="Enter your username"
              className="w-full rounded-lg border border-white/20 bg-white/5 px-4 py-3 text-white focus:border-gold focus:outline-none"
              disabled={status === 'loading'}
            />
          </div>

          <div>
            <label className="mb-2 block text-sm text-white/60">
              Credits to buy
            </label>
            <input
              type="number"
              value={credits}
              onChange={(e) => setCredits(e.target.value)}
              min="10"
              max={String(MAX_BUY)}
              step="10"
              placeholder="e.g. 1000"
              className="w-full rounded-lg border border-white/20 bg-white/5 px-4 py-3 text-white focus:border-gold focus:outline-none"
              disabled={status === 'loading'}
            />
            <p className="mt-1 text-xs text-white/40">
              {validCredits ? `Cost: ${gold.toLocaleString()} gold` : 'Enter a multiple of 10 credits'}
            </p>
          </div>

          <button
            type="submit"
            disabled={!canSubmit}
            className={`
              w-full rounded-xl px-6 py-3 font-bold text-center transition-all
              ${canSubmit
                ? 'bg-gold text-background shadow-[0_0_20px_rgba(201,168,76,0.4)] hover:bg-gold-light'
                : 'bg-white/5 border border-white/10 text-white/40 cursor-not-allowed'}
            `}
          >
            {status === 'loading' ? 'Sending request…' : 'Request Purchase'}
          </button>

          <p className="text-xs text-white/40">
            10 credits = 1 gold · Max {MAX_BUY.toLocaleString()} credits ({(MAX_BUY / 10).toLocaleString()} gold)
          </p>
        </form>
      </div>

      {status !== 'idle' && (
        <div className={`rounded-lg p-4 ${status === 'success'
          ? 'border border-emerald/30 bg-emerald/10 text-emerald-300'
          : 'border border-red/30 bg-red/10 text-red-300'}`}>
          {statusMsg}
        </div>
      )}

      <div className="rounded-lg border border-gold/20 bg-gold/[0.05] p-4">
        <div className="flex items-start gap-3 mb-3">
          <User size={18} className="text-gold mt-0.5" />
          <div>
            <p className="text-sm font-semibold text-white">Important</p>
            <p className="text-xs text-white/50">
              After submitting, message <b>shreyash</b> in the game to offer him a
              contract and arrange payment. An admin will allocate your credits once the
              contract is confirmed.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
