'use client';

import { useEffect, useMemo, useState } from 'react';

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
// Slots RTP helpers
// ---------------------------------------------------------------------------

interface ReelSymbol {
  weight: number;
}

interface SlotSymbol {
  id: string;
  multiplier: number;
  reels: ReelSymbol[];
}

interface SlotsConfig {
  symbols: SlotSymbol[];
}

type RtpResult =
  | { ok: true; rtp: number }
  | { ok: false; error: string };

/**
 * Compute theoretical RTP from slots customConfig JSON.
 *
 * Formula: RTP = Σ [ multiplier × Π(weight_i / totalWeight_i) ]
 * where the product is taken over each reel for a triple-match.
 */
function computeSlotsRtp(jsonText: string): RtpResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    return { ok: false, error: 'Invalid JSON' };
  }

  const cfg = parsed as Partial<SlotsConfig>;
  if (!cfg.symbols || !Array.isArray(cfg.symbols) || cfg.symbols.length === 0) {
    return { ok: false, error: 'No symbols array found' };
  }

  let rtp = 0;
  for (const sym of cfg.symbols) {
    if (
      typeof sym.multiplier !== 'number' ||
      !Array.isArray(sym.reels) ||
      sym.reels.length === 0
    ) {
      return { ok: false, error: `Symbol "${sym.id ?? '?'}" missing multiplier or reels` };
    }

    // Build per-reel total weights. We compute totals across all symbols per
    // reel position using all symbols that have a weight on that reel.
    // Because each symbol only carries its own reel weights, we accumulate
    // per-reel totals first across the outer loop pass, but that would require
    // two passes. Use inline totals derived from this symbol's reels alone is
    // wrong. Instead we keep it simple: for each symbol we sum totalWeight per
    // reel using that symbol's own weight entry — this matches the common
    // slot-config schema where every symbol lists its own reel weights and the
    // caller is responsible for normalising them so they sum to a sensible
    // total. For a correct multi-symbol config the caller should pass
    // per-reel totals. We'll derive per-reel totals by summing over ALL
    // symbols in a second pass.
    const reelCount = sym.reels.length;
    const reelTotals = new Array<number>(reelCount).fill(0);

    for (const s of cfg.symbols) {
      if (!Array.isArray(s.reels)) continue;
      for (let r = 0; r < reelCount; r++) {
        reelTotals[r] += (s.reels[r]?.weight ?? 0);
      }
    }

    let prob = 1;
    for (let r = 0; r < reelCount; r++) {
      const total = reelTotals[r];
      if (total <= 0) return { ok: false, error: `Reel ${r} has zero total weight` };
      prob *= sym.reels[r].weight / total;
    }

    rtp += sym.multiplier * prob;
  }

  return { ok: true, rtp: rtp * 100 };
}

function SlotsRtpBadge({ jsonText }: { jsonText: string }) {
  const result = useMemo(() => computeSlotsRtp(jsonText), [jsonText]);

  if (!result.ok) {
    return (
      <div className="flex items-center gap-2 mt-2">
        <span className="text-xs text-white/40">Theoretical RTP:</span>
        <span
          className="rounded px-2 py-0.5 text-xs font-semibold"
          style={{ background: '#7f1d1d', color: '#fca5a5' }}
        >
          Error — {result.error}
        </span>
      </div>
    );
  }

  const rtp = result.rtp;
  let bg: string;
  let fg: string;
  if (rtp >= 95 && rtp <= 100) {
    bg = '#14532d'; fg = '#86efac'; // green
  } else if (rtp >= 90) {
    bg = '#78350f'; fg = '#fcd34d'; // amber
  } else {
    bg = '#7f1d1d'; fg = '#fca5a5'; // red
  }

  return (
    <div className="flex items-center gap-2 mt-2">
      <span className="text-xs text-white/40">Theoretical RTP:</span>
      <span
        className="rounded px-2 py-0.5 text-xs font-semibold"
        style={{ background: bg, color: fg }}
      >
        {rtp.toFixed(1)}%
      </span>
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
    <div className="rounded-xl border border-white/10 bg-white/5 p-6 space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-bold" style={{ color: '#c9a84c' }}>
          {config.name}
        </h2>
        <label className="flex items-center gap-2 cursor-pointer">
          <span className="text-xs text-white/50">Enabled</span>
          <div
            className={`w-9 h-5 rounded-full transition-colors relative ${form.isEnabled ? '' : ''}`}
            style={{ background: form.isEnabled ? '#10b981' : '#374151' }}
            onClick={() => setForm((f) => ({ ...f, isEnabled: !f.isEnabled }))}
          >
            <div
              className="absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform"
              style={{ transform: form.isEnabled ? 'translateX(16px)' : 'translateX(2px)' }}
            />
          </div>
        </label>
      </div>

      <div className="grid grid-cols-2 gap-3">
        {(['entryFee', 'minBet', 'maxBet'] as const).map((field) => (
          <div key={field}>
            <label className="text-xs text-white/40 block mb-1">{field}</label>
            <input
              type="number"
              min={0}
              value={form[field]}
              onChange={(e) => setForm((f) => ({ ...f, [field]: e.target.value }))}
              className="w-full rounded border border-white/20 bg-white/5 px-3 py-1.5 text-sm text-white focus:outline-none"
            />
          </div>
        ))}
        <div>
          <label className="text-xs text-white/40 block mb-1">payoutMultiplier</label>
          <input
            type="number"
            step="0.01"
            min={0.1}
            max={100}
            value={form.payoutMultiplier}
            onChange={(e) => setForm((f) => ({ ...f, payoutMultiplier: e.target.value }))}
            className="w-full rounded border border-white/20 bg-white/5 px-3 py-1.5 text-sm text-white focus:outline-none"
          />
        </div>
      </div>

      <div>
        <label className="text-xs text-white/40 block mb-1">customConfig (JSON)</label>
        <textarea
          value={form.customConfig}
          onChange={(e) => setForm((f) => ({ ...f, customConfig: e.target.value }))}
          rows={5}
          className="w-full rounded border border-white/20 bg-white/5 px-3 py-2 text-xs text-white font-mono focus:outline-none resize-y"
        />
        {config.gameSlug === 'slots' && (
          <SlotsRtpBadge jsonText={form.customConfig} />
        )}
      </div>

      {toast && <div className="text-xs font-medium" style={{ color: '#10b981' }}>{toast}</div>}
      {error && <div className="text-xs font-medium" style={{ color: '#ef4444' }}>{error}</div>}

      <button
        onClick={handleSave}
        disabled={saving}
        className="rounded px-4 py-2 text-sm font-semibold transition-opacity disabled:opacity-50"
        style={{ background: '#c9a84c', color: '#000' }}
      >
        {saving ? 'Saving…' : 'Save'}
      </button>
    </div>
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
      <h1 className="text-3xl font-bold tracking-widest" style={{ color: '#c9a84c' }}>
        GAME CONFIGURATION
      </h1>
      {loading ? (
        <p className="text-white/40">Loading…</p>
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
