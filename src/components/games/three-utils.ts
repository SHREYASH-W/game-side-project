/** Heuristic for weaker devices: lower DPR, no shadows, cheaper environment. */
export function detectLowQuality(): boolean {
  if (typeof navigator === 'undefined') return false;
  const nav = navigator as Navigator & { deviceMemory?: number };
  const cores = nav.hardwareConcurrency ?? 8;
  const memory = nav.deviceMemory ?? 8;
  const coarse =
    typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches;
  return cores <= 4 || memory <= 2 || Boolean(coarse && cores <= 6);
}
