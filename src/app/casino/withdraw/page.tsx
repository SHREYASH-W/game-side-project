'use client';

import { useEffect, useState } from 'react';

import { Alert } from '@/components/ui/Alert';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import dynamic from 'next/dynamic';

const CashierCage3D = dynamic(
  () => import('@/components/games/cashier/CashierCage3D').then((m) => m.CashierCage3DScene),
  { ssr: false, loading: () => <div className="h-[300px] sm:h-[420px] flex items-center justify-center rounded-2xl border border-[color:var(--border)] bg-[color:var(--surface)] text-sm text-[color:var(--text-muted)]">Preparing the cashier cage…</div> },
);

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
    } finally {
      void (async () => {
        const res = await fetch('/api/credits/balance');
        if (res.ok) {
          const data = await res.json();
          setBalance(data.balance ?? null);
          setLastWithdrawalAt(data.lastWithdrawalAt ?? null);
        }
      })();
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-extrabold uppercase tracking-[0.2em] text-[color:var(--accent)] sm:text-3xl">
          Withdraw Credits
        </h1>
        <Badge variant="gold">
          {MIN_WITHDRAW.toLocaleString('en-US')}–{MAX_WITHDRAW.toLocaleString('en-US')} credits
        </Badge>
      </div>

      {/* Cashier cage scene + balance side by side */}
      <div className="grid gap-5 sm:grid-cols-[1fr_320px] items-start">
        <div className="h-[300px] sm:h-[460px] rounded-2xl border border-[color:var(--border)] bg-[#141018] overflow-hidden">
          <CashierCage3D />
        </div>
        <Card className="p-5 sm:p-6">
          <div className="space-y-3">
            <p className="mb-2 text-xs uppercase tracking-wider text-[color:var(--text-muted)]">
              Available balance
            </p>
            <div className="flex items-baseline gap-1">
              <span className="text-2xl font-bold tabular-nums text-[color:var(--text)]">
                {balance === null ? '—' : balance.toLocaleString('en-US')}
              </span>
              <span className="text-sm font-semibold text-[color:var(--accent)]">credits</span>
            </div>
            <p className="text-[10px] text-[color:var(--text-muted)]">
              Your available credits. One withdrawal per 24 hours.
            </p>
          </div>
        </Card>
      </div>

      <Card className="p-6">
        <div className="mb-6">
          <p className="mb-2 text-xs uppercase tracking-wider text-[color:var(--text-muted)]">
            Your balance
          </p>
          <p className="text-2xl font-bold tabular-nums text-[color:var(--text)]" id="withdraw-balance">
             {balance === null ? '—' : `${balance.toLocaleString('en-US')} credits`}
          </p>
        </div>

        {/* Cooldown notice */}
        {inCooldown && (
          <div className="mb-6 rounded-lg border border-warning/30 bg-warning/10 p-4">
            <div className="flex items-start gap-3">
              <span className="mt-0.5 text-[color:var(--warning)]">⏳</span>
              <div>
                <p className="text-sm font-semibold text-[color:var(--warning)]">
                  Cooldown active
                </p>
                <p className="text-xs text-[rgb(var(--warning-rgb)/0.85)]">
                  You last withdrew less than 24 hours ago. Try again in about{' '}
                  <span className="font-mono text-[color:var(--warning)]">{remainingHours}h</span>.
                </p>
              </div>
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <Input
              label="Credits to withdraw"
              name="credits"
              type="number"
              value={credits}
              onChange={(e) => setCredits(e.target.value)}
              min={MIN_WITHDRAW}
              max={MAX_WITHDRAW}
              step="10"
              placeholder="e.g. 500"
              disabled={status === 'loading' || inCooldown}
            />
            <p className="mt-1 text-xs text-[color:var(--text-muted)]">
               {validCredits
                 ? `≈ ${Number(credits).toLocaleString('en-US')} credits`
                 : 'Enter a multiple of 10 credits'}
            </p>
          </div>

          <Button type="submit" variant="primary" size="lg" className="w-full" disabled={!canSubmit}>
            {status === 'loading' ? 'Sending request…' : 'Request Withdrawal'}
          </Button>

          <p className="text-xs text-[color:var(--text-muted)]">
             Min {MIN_WITHDRAW.toLocaleString('en-US')} credits ·
             Max {MAX_WITHDRAW.toLocaleString('en-US')} credits · 24h cooldown between withdrawals
          </p>
        </form>
      </Card>

      {status !== 'idle' && (
        <Alert tone={status === 'success' ? 'success' : 'error'}>{statusMsg}</Alert>
      )}

      <Card className="p-4">
        <p className="mb-2 text-xs text-[color:var(--text-muted)]">
          How it works:
        </p>
        <ul className="list-inside list-disc space-y-1 text-sm text-[color:var(--text-muted)]">
           <li>Submit a withdrawal request for credits you want to convert.</li>
          <li>An admin is alerted and will complete the payout manually.</li>
          <li>Your credits are deducted only when the admin processes the request.</li>
          <li>One withdrawal per 24 hours (admin can override the cooldown).</li>
        </ul>
      </Card>
    </div>
  );
}
