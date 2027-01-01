'use client';

import { useEffect, useMemo, useState } from 'react';
import { computeSlotsRtp } from '@/lib/games/slots-rtp';

import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';

interface GameConfig {
  id: string;
  gameSlug: string;
  name: string;
  isEnabled: boolean;
  entryFee: number;
  minBet: number;
  maxBet: number;
  payoutMultiplier: number;
  customConfig: unknown;
  updatedByAdminId: string | null;
  updatedAt: string;
}

function tryJson(val: unknown): string {
  try {
    return JSON.stringify(val, null, 2);
  } catch {
    return '{}';
  }
}

// ---------------------------------------------------------------------------
// Slots RTP badge
// ---------------------------------------------------------------------------

type BadgeVariant = 'success' | 'warning' | 'danger';

function SlotsRtpBadge({ jsonText }: { jsonText: string }) {
  const result = useMemo(() => computeSlotsRtp(jsonText), [jsonText]);

  if (!result.ok) {
    return (
      <div className="mt-2 flex items-center gap-2">
        <span className="text-xs text-[color:var(--text-muted)]">Theoretical RTP:</span>
        <Badge variant="danger">Error — {result.error}</Badge>
      </div>
    );
  }

  const rtp = result.rtp;
  let variant: BadgeVariant;
  if (rtp > 100) {
    variant = 'danger'; // above 100%
  } else if (rtp >= 95) {
    variant = 'success'; // 95–100%
  } else if (rtp >= 90) {
    variant = 'warning'; // 90–95%
  } else {
    variant = 'danger'; // below 90%
  }

  return (
    <div className="mt-2 flex items-center gap-2">
      <span className="text-xs text-[color:var(--text-muted)]">Theoretical RTP:</span>
      <Badge variant={variant}>{rtp.toFixed(1)}%</Badge>
    </div>
  );
}

function GameCard({ config, onSaved }: { config: GameConfig; onSaved: () => void }) {
  const [form, setForm] = useState({
    isEnabled: config.isEnabled,
    entryFee: String(config.entryFee),
    minBet: String(config.minBet),
    maxBet: String(config.maxBet),
    payoutMultiplier: String(config.payoutMultiplier),
    customConfig: tryJson(config.customConfig),
  });
  const [toast, setToast] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  function showToast(msg: string, isError = false) {
    if (isError) setError(msg);
    else setToast(msg);
    setTimeout(() => { setToast(''); setError(''); }, 4000);
  }

  async function handleSave() {
    let parsedCustom: unknown;
    try {
      parsedCustom = JSON.parse(form.customConfig);
    } catch {
      showToast('Invalid JSON in customConfig.', true);
      return;
    }

    const patch: Record<string, unknown> = {
      isEnabled: form.isEnabled,
      entryFee: parseInt(form.entryFee, 10),
      minBet: parseInt(form.minBet, 10),
      maxBet: parseInt(form.maxBet, 10),
      payoutMultiplier: parseFloat(form.payoutMultiplier),
      customConfig: parsedCustom,
    };

    if ([patch.entryFee, patch.minBet, patch.maxBet].some((v) => isNaN(v as number) || (v as number) < 0)) {
      showToast('entryFee, minBet, maxBet must be non-negative integers.', true);
      return;
    }
    const pm = patch.payoutMultiplier as number;
    if (isNaN(pm) || pm < 0.1 || pm > 100) {
      showToast('payoutMultiplier must be between 0.1 and 100.', true);
      return;
    }

    setSaving(true);
    const res = await fetch('/api/admin/games', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ gameSlug: config.gameSlug, patch }),
    });
    setSaving(false);

    if (res.ok) {
      showToast('Saved successfully.');
      onSaved();
    } else {
      const data = await res.json().catch(() => ({}));
      showToast(data?.error ?? 'Save failed.', true);
    }
  }

  return (
    <Card className="space-y-4 p-6">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-bold text-[color:var(--accent)]">{config.name}</h2>
        <div className="flex items-center gap-3">
          <span className="text-xs font-semibold uppercase tracking-wider text-[color:var(--text-muted)]">
            {form.isEnabled ? 'Enabled' : 'Disabled'}
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={form.isEnabled}
            aria-label={`Toggle ${config.name} availability`}
            onClick={() => setForm((f) => ({ ...f, isEnabled: !f.isEnabled }))}
            className={`relative h-6 w-11 rounded-full border transition-colors ${
              form.isEnabled
                ? 'border-[color:var(--success)] bg-[color:var(--success)]'
                : 'border-[color:var(--border)] bg-[color:var(--border)]'
            }`}
          >
            <span
              aria-hidden
              className={`absolute top-[3px] left-0 rounded-full bg-[color:var(--text)] shadow transition-transform ${
                form.isEnabled ? 'translate-x-[24px]' : 'translate-x-[3px]'
              }`}
              style={{ height: 18, width: 18 }}
            />
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3">
        {(['entryFee', 'minBet', 'maxBet'] as const).map((field) => (
          <Input
            key={field}
            label={field}
            name={`${config.gameSlug}-${field}`}
            type="number"
            min={0}
            value={form[field]}
            onChange={(e) => setForm((f) => ({ ...f, [field]: e.target.value }))}
          />
        ))}
        <Input
          label="payoutMultiplier"
          name={`${config.gameSlug}-payoutMultiplier`}
          type="number"
          step="0.01"
          min={0.1}
          max={100}
          value={form.payoutMultiplier}
          onChange={(e) => setForm((f) => ({ ...f, payoutMultiplier: e.target.value }))}
        />
      </div>

      <div>
        <label
          htmlFor={`${config.gameSlug}-customConfig`}
          className="mb-1 block text-xs font-semibold uppercase tracking-wider text-[color:var(--text-muted)]"
        >
          customConfig (JSON)
        </label>
        <textarea
          id={`${config.gameSlug}-customConfig`}
          value={form.customConfig}
          onChange={(e) => setForm((f) => ({ ...f, customConfig: e.target.value }))}
          rows={5}
          className="w-full resize-y rounded-xl border border-[color:var(--border)] bg-[color:var(--surface)] px-4 py-2 font-mono text-xs text-[color:var(--text)] outline-none transition focus:border-[color:var(--accent)] focus:ring-2 focus:ring-[rgb(var(--accent-rgb)/0.2)]"
        />
        {config.gameSlug === 'slots' && (
          <SlotsRtpBadge jsonText={form.customConfig} />
        )}
      </div>

      {toast && <div className="text-xs font-medium text-[color:var(--success)]">{toast}</div>}
      {error && <div className="text-xs font-medium text-[color:var(--danger)]">{error}</div>}

      <Button onClick={handleSave} loading={saving}>
        Save
      </Button>
    </Card>
  );
}

export default function GamesConfigPage() {
  const [configs, setConfigs] = useState<GameConfig[]>([]);
  const [loading, setLoading] = useState(true);

  async function fetchConfigs() {
    setLoading(true);
    const res = await fetch('/api/admin/games');
    if (res.ok) {
      const data = await res.json();
      setConfigs(data.configs);
    }
    setLoading(false);
  }

  useEffect(() => {
    fetchConfigs();
  }, []);

  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-bold tracking-widest text-[color:var(--accent)]">
        GAME CONFIGURATION
      </h1>
      {loading ? (
        <p className="text-[color:var(--text-muted)]">Loading…</p>
      ) : (
        <div className="grid gap-6 md:grid-cols-2">
          {configs.map((c) => (
            <GameCard key={c.gameSlug} config={c} onSaved={fetchConfigs} />
          ))}
        </div>
      )}
    </div>
  );
}
