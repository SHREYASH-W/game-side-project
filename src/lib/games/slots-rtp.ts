/**
 * Client-safe utility — no server imports, no Prisma, no Node APIs.
 *
 * Computes the theoretical Return-to-Player percentage from a slots
 * customConfig JSON string, using the actual stored schema:
 *   { symbols: [{ name: string, weight: number }],
 *     paytable: { "sym-sym-sym": multiplier, … } }
 *
 * Formula: RTP = Σ [ multiplier × Π(weight_k / totalWeight) ]
 * All reels share a single common weight pool (the slot engine draws
 * each reel independently from the same symbol set).
 */

export type RtpResult =
  | { ok: true; rtp: number }
  | { ok: false; error: string };

export function computeSlotsRtp(jsonText: string): RtpResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText);
  } catch {
    return { ok: false, error: 'Invalid JSON' };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'Config must be an object' };
  }

  const cfg = parsed as Record<string, unknown>;
  const symbols = cfg.symbols;
  const paytable = cfg.paytable;

  if (!Array.isArray(symbols) || symbols.length === 0) {
    return { ok: false, error: 'No symbols array found' };
  }
  if (!paytable || typeof paytable !== 'object' || Array.isArray(paytable)) {
    return { ok: false, error: 'No paytable found' };
  }

  const weightMap = new Map<string, number>();
  let totalWeight = 0;
  for (const sym of symbols as Array<Record<string, unknown>>) {
    if (typeof sym.name !== 'string' || typeof sym.weight !== 'number' || sym.weight <= 0) {
      return { ok: false, error: 'Symbol missing valid name or weight' };
    }
    weightMap.set(sym.name, sym.weight);
    totalWeight += sym.weight;
  }

  if (totalWeight <= 0) {
    return { ok: false, error: 'Zero total weight' };
  }

  let rtp = 0;
  for (const [combo, multiplier] of Object.entries(paytable as Record<string, unknown>)) {
    if (typeof multiplier !== 'number' || multiplier <= 0) {
      return { ok: false, error: `Paytable entry "${combo}" has invalid multiplier` };
    }
    const names = combo.split('-');
    let prob = 1;
    for (const name of names) {
      const w = weightMap.get(name);
      if (w === undefined) {
        return { ok: false, error: `Unknown symbol "${name}" in paytable` };
      }
      prob *= w / totalWeight;
    }
    rtp += prob * multiplier;
  }

  return { ok: true, rtp: rtp * 100 };
}
