// Lightweight WebAudio sound design for roulette — no external audio files.
// All calls are guarded so they never throw in unsupported environments.

const STORAGE_KEY = 'roulette-sound-muted';

let audioCtx: AudioContext | null = null;
let noiseBuffer: AudioBuffer | null = null;

export function isSoundMuted(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    return window.localStorage.getItem(STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setSoundMuted(muted: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, muted ? '1' : '0');
  } catch {
    // ignore storage failures
  }
}

function getCtx(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (isSoundMuted()) return null;
  try {
    if (!audioCtx) {
      const Ctor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      audioCtx = new Ctor();
    }
    if (audioCtx.state === 'suspended') void audioCtx.resume();
    return audioCtx;
  } catch {
    return null;
  }
}

function getNoise(ctx: AudioContext): AudioBuffer {
  if (!noiseBuffer) {
    const len = Math.floor(ctx.sampleRate * 1.2);
    noiseBuffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
  }
  return noiseBuffer;
}

function tone(
  ctx: AudioContext,
  freq: number,
  start: number,
  duration: number,
  gain: number,
  type: OscillatorType = 'sine',
  freqEnd?: number,
) {
  const osc = ctx.createOscillator();
  const g = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  if (freqEnd !== undefined) osc.frequency.exponentialRampToValueAtTime(Math.max(freqEnd, 20), start + duration);
  g.gain.setValueAtTime(0.0001, start);
  g.gain.exponentialRampToValueAtTime(gain, start + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  osc.connect(g).connect(ctx.destination);
  osc.start(start);
  osc.stop(start + duration + 0.02);
}

function noiseBurst(
  ctx: AudioContext,
  start: number,
  duration: number,
  gain: number,
  filterFreq: number,
  filterType: BiquadFilterType = 'bandpass',
) {
  const src = ctx.createBufferSource();
  src.buffer = getNoise(ctx);
  const filter = ctx.createBiquadFilter();
  filter.type = filterType;
  filter.frequency.setValueAtTime(filterFreq, start);
  filter.Q.value = 1.1;
  const g = ctx.createGain();
  g.gain.setValueAtTime(gain, start);
  g.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  src.connect(filter).connect(g).connect(ctx.destination);
  src.start(start, Math.random() * 0.5);
  src.stop(start + duration + 0.03);
}

/** Crisp casino-chip click + clay knock. */
export function playChipSound(denomination: number): void {
  const ctx = getCtx();
  if (!ctx) return;
  try {
    const now = ctx.currentTime + 0.005;
    const pitch = 520 + Math.min(Math.log2(Math.max(denomination, 1)) * 70, 320);
    tone(ctx, pitch, now, 0.07, 0.05, 'triangle', pitch * 0.55);
    noiseBurst(ctx, now, 0.03, 0.03, 2400, 'highpass');
  } catch {
    // ignore audio failures
  }
}

/** Wheel whirr, decelerating ball ticks, bounce thuds and the final clack. */
export function playSpinSound(totalSeconds: number, lockSeconds: number): void {
  const ctx = getCtx();
  if (!ctx) return;
  try {
    const now = ctx.currentTime + 0.01;

    // Wheel / ball rolling air noise that fades with the spin
    const src = ctx.createBufferSource();
    src.buffer = getNoise(ctx);
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 0.8;
    filter.frequency.setValueAtTime(520, now);
    filter.frequency.exponentialRampToValueAtTime(190, now + totalSeconds);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.045, now + 0.25);
    g.gain.exponentialRampToValueAtTime(0.025, now + lockSeconds);
    g.gain.exponentialRampToValueAtTime(0.0001, now + totalSeconds);
    src.connect(filter).connect(g).connect(ctx.destination);
    src.start(now);
    src.stop(now + totalSeconds + 0.05);

    // Low rotor hum
    tone(ctx, 70, now, lockSeconds + 0.2, 0.018, 'sawtooth', 48);

    // Ball crossing pocket separators — ticks space out as the ball slows
    const ticks = 30;
    for (let i = 1; i <= ticks; i++) {
      const frac = i / ticks;
      const t = now + lockSeconds * (1 - Math.pow(1 - frac, 1.55));
      tone(ctx, 1500 + Math.random() * 500, t, 0.022, 0.018 * (1 - frac * 0.5), 'square');
      noiseBurst(ctx, t, 0.014, 0.012 * (1 - frac * 0.4), 3800, 'highpass');
    }

    // Drop into the rotor + separator bounces
    const lock = now + lockSeconds;
    for (const [offset, vol] of [
      [0.02, 0.09],
      [0.16, 0.06],
      [0.32, 0.04],
      [0.46, 0.028],
    ] as const) {
      tone(ctx, 190, lock + offset, 0.07, vol, 'sine', 95);
      noiseBurst(ctx, lock + offset, 0.03, vol * 0.7, 900, 'bandpass');
    }

    // Final settle clack
    const land = now + totalSeconds - 0.35;
    tone(ctx, 320, land, 0.05, 0.07, 'triangle', 170);
    noiseBurst(ctx, land, 0.035, 0.05, 1700, 'bandpass');
  } catch {
    // ignore audio failures
  }
}
