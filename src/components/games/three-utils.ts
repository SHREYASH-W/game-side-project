// three r188 deprecates THREE.Clock, which react-three-fiber still
// instantiates internally; drop that one warning so the console stays clean
// on every 3D page. All other warnings pass through untouched.
if (typeof console !== 'undefined' && typeof console.warn === 'function') {
  const originalWarn = console.warn.bind(console);
  console.warn = (...args: unknown[]) => {
    if (args.some((arg) => typeof arg === 'string' && arg.includes('THREE.Clock'))) return;
    originalWarn(...args);
  };
}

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
