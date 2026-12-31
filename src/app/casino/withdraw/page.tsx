'use client';

import { useEffect, useState } from 'react';

import { DollarSign } from '@/components/ui/Icons';

const MIN_WITHDRAW = 500;
const MAX_WITHDRAW = 10_000;

export default function WithdrawPage() {
  const [credits, setCredits] = useState('');
  const [balance, setBalance] = useState<number | null>(null);
  const [lastWithdrawalAt, setLastWithdrawalAt] = useState<string | null>(null);
  const [status, setStatus] = useState<'idle' | 'loading' | 'success' | 'error'>('idle');
  const [statusMsg, setStatusMsg] = useState('');

  useEffect(() => {
    void (async () => {
      const res = await fetch('/api/credits/balance');
      if (res.ok) {
        const data = await res.json();
        setBalance(data.balance ?? null);
        setLastWithdrawalAt(data.lastWithdrawalAt ?? null);
      }
    })();
  }, []);

  const gold = Math.floor(Number(credits) / 10);
  const validCredits = Number(credits) % 10 === 0;
  const inRange = Number(credits) >= MIN_WITHDRAW && Number(credits) <= MAX_WITHDRAW;

  // Cooldown calculation (24 hours from last withdrawal).
  let remainingMs = 0;
  let inCooldown = false;
  if (lastWithdrawalAt) {
    remainingMs =
      24 * 60 * 60 * 1000 - (Date.now() - new Date(lastWithdrawalAt).getTime());
    if (remainingMs > 0) {
      inCooldown = true;
    }
  }
  const remainingHours = Math.ceil(remainingMs / (60 * 60 * 1000));

  const canSubmit =
    !inCooldown &&
    validCredits &&
    inRange &&
    status !== 'loading' &&
    balance !== null &&
    Number(credits) <= balance;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatus('loading');
    setStatusMsg('');

    try {
      const res = await fetch('/api/credits/withdraw', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ credits: Number(credits) }),
      });
      const data = await res.json();

      if (!res.ok) {
        setStatus('error');
        setStatusMsg(data?.message ?? 'Withdrawal request failed.');
        return;
      }

      setStatus('success');
      setStatusMsg(data.message ?? 'Withdrawal request sent to admin.');
      setCredits('');
    } catch {
      setStatus('error');
      setStatusMsg('Network error. Please try again.');
    }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-3xl font-bold text-gold">Withdraw Credits</h1>
        <span className="text-xs text-white/40 uppercase tracking-wider">
          {MIN_WITHDRAW.toLocaleString()}–{MAX_WITHDRAW.toLocaleString()} credits
        </span>
      </div>

      <div className="rounded-xl border border-gold/15 bg-white/5 p-6 shadow-inner">
        <div className="mb-6">
          <p className="text-xs text-white/40 uppercase tracking-wider mb-2">
            Your balance
          </p>
          <p className="text-2xl font-bold text-white tabular-nums" id="withdraw-balance">
            {balance === null ? '—' : balance.toLocaleString('en-US')}
          </p>
        </div>

        {/* Cooldown notice */}
        {inCooldown && (
          <div className="mb-6 rounded-lg border border-orange/30 bg-orange/10 p-4">
            <div className="flex items-start gap-3">
              <span className="text-orange-400 mt-0.5">⏳</span>
              <div>
                <p className="text-sm font-semibold text-orange-300">
                  Cooldown active
                </p>
                <p className="text-xs text-orange-200">
                  You last withdrew less than 24 hours ago. Try again in about{' '}
                  <span className="font-mono text-orange-400">{remainingHours}h</span>.
                </p>
              </div>
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="mb-2 block text-sm text-white/60">
              Credits to withdraw
            </label>
            <input
              type="number"
              value={credits}
              onChange={(e) => setCredits(e.target.value)}
              min={MIN_WITHDRAW}
              max={MAX_WITHDRAW}
              step="10"
              placeholder="e.g. 500"
              className="w-full rounded-lg border border-white/20 bg-white/5 px-4 py-3 text-white focus:border-gold focus:outline-none"
              disabled={status === 'loading' || inCooldown}
            />
            <p className="mt-1 text-xs text-white/40">
              {validCredits
                ? `≈ ${gold.toLocaleString()} gold (10 credits = 1 gold)`
                : 'Enter a multiple of 10 credits'}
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
            {status === 'loading' ? 'Sending request…' : 'Request Withdrawal'}
          </button>

          <p className="text-xs text-white/40">
            10 credits = 1 gold · Min {MIN_WITHDRAW.toLocaleString()} credits ·
            Max {MAX_WITHDRAW.toLocaleString()} credits · 24h cooldown between withdrawals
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

      <div className="rounded-lg border border-white/10 bg-white/5 p-4">
        <p className="text-xs text-white/60 mb-2">
          How it works:
        </p>
        <ul className="text-sm text-white/50 space-y-1 list-disc list-inside">
          <li>Submit a withdrawal request for credits you want to convert to gold.</li>
          <li>An admin is alerted and will complete the payout manually.</li>
          <li>Your credits are deducted only when the admin processes the request.</li>
          <li>One withdrawal per 24 hours (admin can override the cooldown).</li>
        </ul>
      </div>
    </div>
  );
}
