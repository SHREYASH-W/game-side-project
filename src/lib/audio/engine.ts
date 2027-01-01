/**
 * Centralised WebAudio engine for Parlamentum Casino.
 *
 * All game sounds are synthesised at runtime (no binary assets, no licensing
 * concerns). The AudioContext, noise buffers and ambience bed are created
 * lazily on the first user gesture so browsers' autoplay policies are
 * respected. Every sound recipe includes small random pitch/timing/note
 * variations so repeated effects do not feel mechanical.
 */

import {
  type AudioSettings,
  type GameId,
  createDefaultAudioSettings,
  getEffectiveSfxVolume,
  getEffectiveAmbienceVolume,
  isGameEnabled,
  loadAudioSettings,
  normalizeAudioSettings,
} from './settings';

export type SoundEvent =
  | 'click'
  | 'chip'
  | 'bet'
  | 'card'
  | 'deal'
  | 'spin'
  | 'reelStop'
  | 'roll'
  | 'flip'
  | 'tick'
  | 'win'
  | 'bigWin'
  | 'lose'
  | 'push'
  | 'cashout'
  | 'crash'
  | 'fold'
  | 'turn';

export interface SoundOptions {
  /** Roulette chip denomination or any numeric flavour value. */
  value?: number;
  /** Total duration in seconds for long-running effects (roulette spin). */
  duration?: number;
  /** Seconds until the ball locks for the roulette spin. */
  lock?: number;
}

interface GameProfile {
  base: number;
  wave: OscillatorType;
  winRatios: number[];
}

const GAME_PROFILES: Record<GameId, GameProfile> = {
  roulette: { base: 523.25, wave: 'triangle', winRatios: [1, 1.25, 1.5, 2] },
  blackjack: { base: 440, wave: 'sine', winRatios: [1, 1.2, 1.5, 1.8] },
  slots: { base: 587.33, wave: 'triangle', winRatios: [1, 1.25, 1.5, 2, 2.5] },
  dice: { base: 392, wave: 'sine', winRatios: [1, 1.33, 1.5, 2] },
  coinflip: { base: 493.88, wave: 'sine', winRatios: [1, 1.25, 1.5, 2] },
  poker: { base: 349.23, wave: 'triangle', winRatios: [1, 1.2, 1.5, 1.8] },
  prediction: { base: 466.16, wave: 'sine', winRatios: [1, 1.125, 1.5, 2] },
  crash: { base: 329.63, wave: 'sawtooth', winRatios: [1, 1.5, 2, 2.5] },
};

const WIN_VARIANTS: number[][] = [
  [0, 4, 7, 12],
  [0, 2, 4, 7, 12],
  [0, 3, 7, 10, 12],
  [0, 5, 7, 12],
];

function clampNumber(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function centsOffset(maxCents: number): number {
  return 2 ** (((Math.random() * 2 - 1) * maxCents) / 1200);
}

/** Converts a MIDI-style semitone offset into a frequency ratio. */
function semitone(offset: number): number {
  return 2 ** (offset / 12);
}

interface ToneParams {
  freq: number;
  start: number;
  duration: number;
  gain: number;
  type?: OscillatorType;
  freqEnd?: number;
  attack?: number;
  dest?: AudioNode;
  detune?: number;
}

interface NoiseParams {
  start: number;
  duration: number;
  gain: number;
  filterType?: BiquadFilterType;
  freq: number;
  freqEnd?: number;
  q?: number;
  attack?: number;
  dest?: AudioNode;
  offset?: number;
}

interface AmbienceBed {
  gain: GainNode;
  sources: AudioScheduledSourceNode[];
}

type AudioContextCtor = typeof AudioContext;

function getAudioContextCtor(): AudioContextCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    AudioContext?: AudioContextCtor;
    webkitAudioContext?: AudioContextCtor;
  };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

export class AudioEngine {
  private settings: AudioSettings = createDefaultAudioSettings();
  private loaded = false;
  private ctx: AudioContext | null = null;
  private masterBus: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private gameBuses: Partial<Record<GameId, GainNode>> = {};
  private activeDest: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private ambience: AmbienceBed | null = null;
  private activeSources = new Set<AudioScheduledSourceNode>();
  private activeTimers = new Set<ReturnType<typeof setTimeout>>();

  constructor() {
    this.settings = createDefaultAudioSettings();
  }

  /** Loads persisted settings once if the provider has not configured us yet. */
  private ensureSettings(): AudioSettings {
    if (!this.loaded) {
      this.settings = loadAudioSettings();
      this.loaded = true;
    }
    return this.settings;
  }

  getSettings(): AudioSettings {
    return this.ensureSettings();
  }

  /**
   * Applies new settings to the live audio graph with smooth gain ramps.
   * Safe to call before an AudioContext exists (SSR/first render).
   */
  configure(settings: AudioSettings): void {
    this.settings = normalizeAudioSettings(settings);
    this.loaded = true;

    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    this.rampGain(this.masterBus, this.settings.muted ? 0 : this.settings.masterVolume, now);
    this.rampGain(this.sfxBus, this.settings.sfxVolume, now);
    this.rampGain(this.musicBus, this.settings.musicVolume, now);
    for (const game of Object.keys(this.gameBuses) as GameId[]) {
      const pref = this.settings.games[game];
      this.rampGain(this.gameBuses[game] ?? null, pref && pref.enabled ? pref.volume : 0, now);
    }

    if (this.settings.ambienceEnabled && !this.settings.muted) {
      if (!this.ambience) this.startAmbience();
    } else if (this.ambience) {
      this.stopAmbience(0.2);
    }
  }

  private rampGain(node: GainNode | null, value: number, when: number): void {
    if (!node) return;
    try {
      node.gain.cancelScheduledValues(when);
      node.gain.setTargetAtTime(Math.max(0, Math.min(1, value)), when, 0.06);
    } catch {
      // Some test doubles or older engines lack AudioParam scheduling.
      try {
        node.gain.value = value;
      } catch {
        // ignore
      }
    }
  }

  private buildGraph(ctx: AudioContext): void {
    this.masterBus = ctx.createGain();
    this.sfxBus = ctx.createGain();
    this.musicBus = ctx.createGain();

    this.masterBus.gain.value = this.settings.muted ? 0 : this.settings.masterVolume;
    this.sfxBus.gain.value = this.settings.sfxVolume;
    this.musicBus.gain.value = this.settings.musicVolume;

    this.sfxBus.connect(this.masterBus);
    this.musicBus.connect(this.masterBus);
    this.masterBus.connect(ctx.destination);

    this.gameBuses = {};
    for (const game of Object.keys(GAME_PROFILES) as GameId[]) {
      const bus = ctx.createGain();
      const pref = this.settings.games[game];
      bus.gain.value = pref && pref.enabled ? pref.volume : 0;
      bus.connect(this.sfxBus);
      this.gameBuses[game] = bus;
    }
  }

  /**
   * Respects browser autoplay policies: before the first user activation we
   * refuse to create a context from non-gesture code (e.g. polling effects).
   * Browsers without the UserActivation API fall back to the previous
   * optimistic behaviour since unlock() still only runs from real gestures.
   */
  private hasUserActivation(): boolean {
    if (typeof navigator === 'undefined') return true;
    const activation = (
      navigator as Navigator & { userActivation?: { hasBeenActive?: boolean } }
    ).userActivation;
    if (!activation || typeof activation.hasBeenActive !== 'boolean') return true;
    return activation.hasBeenActive;
  }

  /**
   * Creates or resumes the AudioContext. Must only be invoked from a user
   * gesture (directly or through play/unlock triggered by one).
   */
  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    try {
      if (!this.ctx) {
        const Ctor = getAudioContextCtor();
        if (!Ctor) return null;
        this.ctx = new Ctor();
        this.buildGraph(this.ctx);
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => undefined);
      } else if (this.ctx.state === 'interrupted') {
        // Safari can put contexts into an interrupted state.
        void this.ctx.resume().catch(() => undefined);
      }
      return this.ctx;
    } catch {
      return null;
    }
  }

  /** Call from a user gesture to unlock audio (and start ambience if enabled). */
  unlock(): void {
    const settings = this.ensureSettings();
    const hasAudibleSfx = Object.keys(settings.games).some(
      (game) => getEffectiveSfxVolume(settings, game as GameId) > 0,
    );
    const hasAudibleAmbience = getEffectiveAmbienceVolume(settings) > 0;
    if (!hasAudibleSfx && !hasAudibleAmbience) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (settings.ambienceEnabled && !settings.muted && !this.ambience) {
      this.startAmbience();
    }
  }

  isContextRunning(): boolean {
    return Boolean(this.ctx && this.ctx.state === 'running');
  }

  /** Plays a synthesised game sound, honouring all global/per-game settings. */
  play(game: GameId, event: SoundEvent, options: SoundOptions = {}): void {
    const settings = this.ensureSettings();
    if (getEffectiveSfxVolume(settings, game) <= 0) return;
    if (!isGameEnabled(settings, game)) return;
    if (typeof window === 'undefined') return;
    // Avoid creating a suspended context from background/polling sounds
    // before the player has interacted with the page.
    if (!this.ctx && !this.hasUserActivation()) return;

    const ctx = this.ensureContext();
    const dest = this.gameBuses[game] ?? this.sfxBus;
    if (!ctx || !dest) return;

    this.activeDest = dest;
    try {
      this.schedule(ctx, game, event, options);
    } catch {
      // Never let an audio failure interrupt gameplay.
    } finally {
      this.activeDest = null;
    }
  }

  /** Convenience for UI sounds not tied to a specific game. */
  playUi(event: Extract<SoundEvent, 'click' | 'win' | 'lose' | 'bet' | 'push'>): void {
    this.play('roulette', event);
  }

  private track<T extends AudioScheduledSourceNode>(src: T): T {
    this.activeSources.add(src);
    const cleanup = () => {
      this.activeSources.delete(src);
    };
    try {
      src.addEventListener('ended', cleanup, { once: true });
    } catch {
      // Fall back to manual cleanup on stopSfx/dispose.
    }
    return src;
  }

  private scheduleTimer(fn: () => void, delayMs: number): void {
    const timer = setTimeout(() => {
      this.activeTimers.delete(timer);
      fn();
    }, delayMs);
    this.activeTimers.add(timer);
  }

  private getNoise(ctx: AudioContext): AudioBuffer {
    if (!this.noiseBuffer || this.noiseBuffer.sampleRate !== ctx.sampleRate) {
      const len = Math.floor(ctx.sampleRate * 1.4);
      const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      let last = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        // Slight low-frequency emphasis gives a warmer, less harsh hiss.
        last = last * 0.35 + white * 0.65;
        data[i] = last;
      }
      this.noiseBuffer = buffer;
    }
    return this.noiseBuffer;
  }

  private tone(ctx: AudioContext, params: ToneParams): void {
    const dest = params.dest ?? this.activeDest ?? this.sfxBus;
    if (!dest) return;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    const end = params.start + params.duration;
    const attack = Math.min(params.attack ?? 0.008, params.duration * 0.4);

    osc.type = params.type ?? 'sine';
    osc.frequency.setValueAtTime(Math.max(20, params.freq), params.start);
    if (params.freqEnd !== undefined) {
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(20, params.freqEnd),
        params.start + params.duration,
      );
    }
    if (params.detune) {
      try {
        osc.detune.setValueAtTime(params.detune, params.start);
      } catch {
        // ignore
      }
    }

    g.gain.setValueAtTime(0.0001, params.start);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, params.gain), params.start + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, end);

    osc.connect(g).connect(dest);
    this.track(osc);
    osc.start(params.start);
    osc.stop(end + 0.03);
  }

  private noise(ctx: AudioContext, params: NoiseParams): void {
    const dest = params.dest ?? this.activeDest ?? this.sfxBus;
    if (!dest) return;
    const src = ctx.createBufferSource();
    src.buffer = this.getNoise(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = params.filterType ?? 'bandpass';
    filter.frequency.setValueAtTime(Math.max(30, params.freq), params.start);
    if (params.freqEnd !== undefined) {
      filter.frequency.exponentialRampToValueAtTime(
        Math.max(30, params.freqEnd),
        params.start + params.duration,
      );
    }
    filter.Q.value = params.q ?? 1.1;

    const g = ctx.createGain();
    const end = params.start + params.duration;
    const attack = Math.min(params.attack ?? 0.004, params.duration * 0.4);
    g.gain.setValueAtTime(0.0001, params.start);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, params.gain), params.start + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, end);

    src.connect(filter).connect(g).connect(dest);
    this.track(src);
    const offset = params.offset ?? Math.random() * 0.45;
    try {
      src.start(params.start, offset);
    } catch {
      src.start(params.start);
    }
    src.stop(end + 0.04);
  }

  private schedule(ctx: AudioContext, game: GameId, event: SoundEvent, options: SoundOptions): void {
    const now = ctx.currentTime + 0.012;
    const profile = GAME_PROFILES[game];
    const random = (min: number, max: number) => min + Math.random() * (max - min);

    switch (event) {
      case 'click': {
        this.tone(ctx, { freq: 900 * centsOffset(80), start: now, duration: 0.045, gain: 0.028, type: 'triangle', freqEnd: 620 });
        break;
      }

      case 'chip': {
        const value = clampNumber(options.value, 25);
        const pitch =
          (profile.base + Math.min(Math.log2(Math.max(value, 1)) * 70, 320)) * centsOffset(110);
        this.tone(ctx, { freq: pitch, start: now, duration: 0.075, gain: 0.05, type: 'triangle', freqEnd: pitch * 0.52 });
        this.tone(ctx, { freq: pitch * 1.9, start: now + 0.004, duration: 0.03, gain: 0.015, type: 'sine', freqEnd: pitch * 1.2 });
        this.noise(ctx, { start: now, duration: 0.032, gain: 0.025, filterType: 'highpass', freq: 2300 + random(-200, 300) });
        break;
      }

      case 'bet': {
        const base = profile.base * centsOffset(40);
        this.tone(ctx, { freq: base * 0.75, start: now, duration: 0.06, gain: 0.045, type: 'triangle', freqEnd: base * 0.45 });
        this.noise(ctx, { start: now, duration: 0.035, gain: 0.024, filterType: 'highpass', freq: 2600 });
        this.tone(ctx, { freq: base, start: now + 0.07, duration: 0.12, gain: 0.04, type: profile.wave });
        this.tone(ctx, { freq: base * 1.5, start: now + 0.13, duration: 0.16, gain: 0.036, type: profile.wave });
        break;
      }

      case 'card':
      case 'deal': {
        const pitch = random(1500, 2400);
        this.noise(ctx, { start: now, duration: 0.11, gain: 0.035, filterType: 'bandpass', freq: pitch, freqEnd: pitch * 0.45, q: 1.4 });
        this.tone(ctx, { freq: 210 * centsOffset(120), start: now + 0.07, duration: 0.045, gain: 0.022, type: 'triangle', freqEnd: 120 });
        if (event === 'deal') {
          this.tone(ctx, { freq: profile.base, start: now + 0.14, duration: 0.07, gain: 0.025, type: 'triangle' });
        }
        break;
      }

      case 'spin': {
        this.scheduleRouletteSpin(ctx, now, options);
        break;
      }

      case 'reelStop': {
        const pitch = 170 * centsOffset(140);
        this.tone(ctx, { freq: pitch, start: now, duration: 0.09, gain: 0.06, type: 'triangle', freqEnd: pitch * 0.45 });
        this.noise(ctx, { start: now, duration: 0.035, gain: 0.03, filterType: 'highpass', freq: 1900 });
        this.tone(ctx, { freq: pitch * 3.1, start: now + 0.012, duration: 0.035, gain: 0.018, type: 'square', freqEnd: pitch * 2 });
        break;
      }

      case 'roll': {
        const clacks = Math.floor(random(4, 7));
        for (let i = 0; i < clacks; i++) {
          const t = now + i * random(0.045, 0.075);
          const pitch = random(260, 520);
          this.tone(ctx, { freq: pitch, start: t, duration: 0.045, gain: 0.035, type: 'triangle', freqEnd: pitch * 0.55 });
          this.noise(ctx, { start: t, duration: 0.025, gain: 0.022, filterType: 'bandpass', freq: random(1300, 2600), q: 1.6 });
        }
        break;
      }

      case 'flip': {
        const base = profile.base * centsOffset(60);
        this.tone(ctx, { freq: 320 * centsOffset(80), start: now, duration: 0.24, gain: 0.035, type: 'sine', freqEnd: 1250 });
        this.noise(ctx, { start: now, duration: 0.22, gain: 0.022, filterType: 'bandpass', freq: 700, freqEnd: 2400, q: 0.9 });
        this.tone(ctx, { freq: base * 4, start: now + 0.2, duration: 0.22, gain: 0.034, type: 'sine', freqEnd: base * 3.2 });
        break;
      }

      case 'tick': {
        this.tone(ctx, { freq: profile.base * 2 * centsOffset(25), start: now, duration: 0.035, gain: 0.02, type: 'square', freqEnd: profile.base * 1.4 });
        break;
      }

      case 'win': {
        const variant = WIN_VARIANTS[Math.floor(Math.random() * WIN_VARIANTS.length)];
        const base = profile.base * centsOffset(25);
        variant.forEach((step, index) => {
          this.tone(ctx, {
            freq: base * semitone(step),
            start: now + index * 0.085,
            duration: 0.22,
            gain: 0.045 - index * 0.003,
            type: profile.wave,
          });
        });
        this.noise(ctx, { start: now + 0.04, duration: 0.35, gain: 0.02, filterType: 'highpass', freq: 5200 });
        this.tone(ctx, { freq: base / 2, start: now, duration: 0.42, gain: 0.03, type: 'sine' });
        break;
      }

      case 'bigWin': {
        const base = profile.base * centsOffset(20);
        const steps = [0, 4, 7, 12, 16, 19, 24, 19, 24, 28];
        steps.forEach((step, index) => {
          this.tone(ctx, {
            freq: base * semitone(step),
            start: now + index * 0.075,
            duration: 0.24,
            gain: 0.05 - index * 0.002,
            type: index % 2 === 0 ? profile.wave : 'triangle',
          });
          if (index % 3 === 0) {
            this.noise(ctx, { start: now + index * 0.075, duration: 0.12, gain: 0.02, filterType: 'highpass', freq: 6000 });
          }
        });
        this.tone(ctx, { freq: base / 4, start: now, duration: 0.9, gain: 0.045, type: 'sine' });
        this.tone(ctx, { freq: base / 2, start: now, duration: 0.9, gain: 0.028, type: 'triangle' });
        break;
      }

      case 'lose': {
        const variant = Math.floor(Math.random() * 2);
        const base = profile.base * centsOffset(35);
        const steps = variant === 0 ? [0, -3, -7] : [0, -2, -5];
        steps.forEach((step, index) => {
          this.tone(ctx, {
            freq: base * semitone(step),
            start: now + index * 0.12,
            duration: 0.24,
            gain: 0.032,
            type: 'triangle',
            freqEnd: base * semitone(step - 0.2),
          });
        });
        this.tone(ctx, { freq: 120, start: now + 0.22, duration: 0.22, gain: 0.03, type: 'sine', freqEnd: 70 });
        break;
      }

      case 'push': {
        const base = profile.base * centsOffset(20);
        this.tone(ctx, { freq: base, start: now, duration: 0.14, gain: 0.03, type: 'sine' });
        this.tone(ctx, { freq: base, start: now + 0.13, duration: 0.18, gain: 0.028, type: 'sine' });
        break;
      }

      case 'cashout': {
        const base = profile.base * centsOffset(25);
        [0, 4, 7, 12].forEach((step, index) => {
          this.tone(ctx, {
            freq: base * semitone(step),
            start: now + index * 0.06,
            duration: 0.16,
            gain: 0.042,
            type: 'triangle',
          });
        });
        for (let i = 0; i < 4; i++) {
          this.tone(ctx, {
            freq: random(1900, 3200),
            start: now + 0.05 + i * 0.05,
            duration: 0.07,
            gain: 0.018,
            type: 'sine',
          });
        }
        break;
      }

      case 'crash': {
        this.tone(ctx, { freq: 150 * centsOffset(50), start: now, duration: 0.8, gain: 0.095, type: 'sawtooth', freqEnd: 36 });
        this.tone(ctx, { freq: 78, start: now, duration: 0.9, gain: 0.08, type: 'sine', freqEnd: 30 });
        this.noise(ctx, { start: now, duration: 0.85, gain: 0.06, filterType: 'lowpass', freq: 1200, freqEnd: 90, q: 0.8 });
        break;
      }

      case 'fold': {
        this.noise(ctx, { start: now, duration: 0.16, gain: 0.025, filterType: 'bandpass', freq: 1800, freqEnd: 500, q: 0.9 });
        this.tone(ctx, { freq: 180, start: now, duration: 0.14, gain: 0.02, type: 'sine', freqEnd: 110 });
        break;
      }

      case 'turn': {
        const base = profile.base * 2 * centsOffset(30);
        this.tone(ctx, { freq: base, start: now, duration: 0.2, gain: 0.03, type: 'sine' });
        this.tone(ctx, { freq: base * 1.5, start: now + 0.16, duration: 0.28, gain: 0.026, type: 'sine' });
        break;
      }
    }
  }

  private scheduleRouletteSpin(ctx: AudioContext, now: number, options: SoundOptions): void {
    const totalSeconds = Math.max(2, clampNumber(options.duration, 5));
    const lockSeconds = Math.min(totalSeconds - 0.2, Math.max(0.4, clampNumber(options.lock, totalSeconds * 0.72)));

    // Wheel/ball rolling air noise that fades with the spin.
    const src = ctx.createBufferSource();
    src.buffer = this.getNoise(ctx);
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
    const dest = this.activeDest ?? this.sfxBus;
    if (!dest) return;
    src.connect(filter).connect(g).connect(dest);
    this.track(src);
    src.start(now);
    src.stop(now + totalSeconds + 0.05);

    // Low rotor hum.
    this.tone(ctx, { freq: 70, start: now, duration: lockSeconds + 0.2, gain: 0.018, type: 'sawtooth', freqEnd: 48 });

    // Ball crossing pocket separators — ticks space out as the ball slows.
    const ticks = 30;
    for (let i = 1; i <= ticks; i++) {
      const frac = i / ticks;
      const t = now + lockSeconds * (1 - (1 - frac) ** 1.55);
      const tickPitch = 1500 + Math.random() * 500;
      this.tone(ctx, { freq: tickPitch, start: t, duration: 0.022, gain: 0.018 * (1 - frac * 0.5), type: 'square' });
      this.noise(ctx, { start: t, duration: 0.014, gain: 0.012 * (1 - frac * 0.4), filterType: 'highpass', freq: 3800 });
    }

    // Drop into the rotor + separator bounces.
    const lock = now + lockSeconds;
    const bounces: ReadonlyArray<readonly [number, number]> = [
      [0.02, 0.09],
      [0.16, 0.06],
      [0.32, 0.04],
      [0.46, 0.028],
    ];
    for (const [offset, vol] of bounces) {
      this.tone(ctx, { freq: 190, start: lock + offset, duration: 0.07, gain: vol, type: 'sine', freqEnd: 95 });
      this.noise(ctx, { start: lock + offset, duration: 0.03, gain: vol * 0.7, filterType: 'bandpass', freq: 900 });
    }

    // Final settle clack.
    const land = now + totalSeconds - 0.35;
    this.tone(ctx, { freq: 320, start: land, duration: 0.05, gain: 0.07, type: 'triangle', freqEnd: 170 });
    this.noise(ctx, { start: land, duration: 0.035, gain: 0.05, filterType: 'bandpass', freq: 1700 });
  }

  // ---------------------------------------------------------------------------
  // Ambience / music bed
  // ---------------------------------------------------------------------------

  private startAmbience(): void {
    const ctx = this.ctx;
    if (!ctx || this.ambience) return;
    const dest = this.musicBus;
    if (!dest) return;

    try {
      const bedGain = ctx.createGain();
      bedGain.gain.value = 0;
      bedGain.connect(dest);
      const now = ctx.currentTime;
      bedGain.gain.setValueAtTime(0.0001, now);
      bedGain.gain.exponentialRampToValueAtTime(0.16, now + 0.8);

      const sources: AudioScheduledSourceNode[] = [];

      // Soft filtered room/air noise.
      const air = ctx.createBufferSource();
      air.buffer = this.getNoise(ctx);
      air.loop = true;
      const airFilter = ctx.createBiquadFilter();
      airFilter.type = 'lowpass';
      airFilter.frequency.value = 480;
      airFilter.Q.value = 0.5;
      const airGain = ctx.createGain();
      airGain.gain.value = 0.34;
      air.connect(airFilter).connect(airGain).connect(bedGain);
      air.start(now);
      sources.push(air);

      // Warm, slowly breathing chord pad (A minor 7 flavour, randomised voicing).
      const chord = [110, 164.81, 220, 261.63, 329.63];
      chord.forEach((freq, index) => {
        const osc = ctx.createOscillator();
        osc.type = index % 2 === 0 ? 'sine' : 'triangle';
        osc.frequency.value = freq * (1 + (Math.random() * 2 - 1) * 0.003);
        const g = ctx.createGain();
        const baseGain = 0.11 - index * 0.014;
        g.gain.value = baseGain;
        const lfo = ctx.createOscillator();
        lfo.type = 'sine';
        lfo.frequency.value = 0.05 + index * 0.017 + Math.random() * 0.02;
        const lfoGain = ctx.createGain();
        lfoGain.gain.value = baseGain * 0.45;
        lfo.connect(lfoGain).connect(g.gain);
        osc.connect(g).connect(bedGain);
        osc.start(now);
        lfo.start(now);
        sources.push(osc, lfo);
      });

      // Distant high shimmer.
      const shimmer = ctx.createOscillator();
      shimmer.type = 'sine';
      shimmer.frequency.value = 1318.51;
      const shimmerGain = ctx.createGain();
      shimmerGain.gain.value = 0.006;
      const shimmerLfo = ctx.createOscillator();
      shimmerLfo.frequency.value = 0.09;
      const shimmerDepth = ctx.createGain();
      shimmerDepth.gain.value = 0.005;
      shimmerLfo.connect(shimmerDepth).connect(shimmerGain.gain);
      shimmer.connect(shimmerGain).connect(bedGain);
      shimmer.start(now);
      shimmerLfo.start(now);
      sources.push(shimmer, shimmerLfo);

      this.ambience = { gain: bedGain, sources };
    } catch {
      this.ambience = null;
    }
  }

  private stopAmbience(fadeSeconds = 0.25): void {
    const bed = this.ambience;
    if (!bed) return;
    this.ambience = null;
    const ctx = this.ctx;
    const now = ctx ? ctx.currentTime : 0;
    const fade = Math.max(0, fadeSeconds);
    let fadeScheduled = false;
    if (ctx && fade > 0) {
      try {
        const param = bed.gain.gain;
        param.cancelScheduledValues(now);
        param.setValueAtTime(Math.max(0.0001, param.value), now);
        param.exponentialRampToValueAtTime(0.0001, now + fade);
        fadeScheduled = true;
      } catch {
        fadeScheduled = false;
      }
    }
    const stopAt = now + (fadeScheduled ? fade + 0.05 : 0);
    for (const src of bed.sources) {
      try {
        src.stop(stopAt);
      } catch {
        try {
          src.stop();
        } catch {
          // already stopped
        }
      }
    }
    const disconnect = () => {
      for (const src of bed.sources) {
        try {
          src.disconnect();
        } catch {
          // ignore
        }
      }
      try {
        bed.gain.disconnect();
      } catch {
        // ignore
      }
    };
    if (fadeScheduled) {
      // Keep the gain node connected during the fade so the ramp is audible,
      // then disconnect once the sources have stopped.
      this.scheduleTimer(disconnect, Math.ceil((fade + 0.1) * 1000));
    } else {
      disconnect();
    }
  }

  /** Immediately cuts all game SFX (used on route navigation/cleanup). */
  stopSfx(): void {
    const ctx = this.ctx;
    for (const src of this.activeSources) {
      try {
        if (ctx) src.stop(ctx.currentTime);
        else src.stop();
      } catch {
        try {
          src.stop();
        } catch {
          // already stopped
        }
      }
      try {
        src.disconnect();
      } catch {
        // ignore
      }
    }
    this.activeSources.clear();
  }

  /** Full teardown when leaving the casino area. */
  dispose(): void {
    this.stopSfx();
    this.stopAmbience(0);
    for (const timer of this.activeTimers) clearTimeout(timer);
    this.activeTimers.clear();
    const ctx = this.ctx;
    this.ctx = null;
    this.masterBus = null;
    this.sfxBus = null;
    this.musicBus = null;
    this.gameBuses = {};
    this.activeDest = null;
    this.noiseBuffer = null;
    this.ambience = null;
    if (ctx) {
      try {
        void ctx.close().catch(() => undefined);
      } catch {
        // ignore
      }
    }
  }
}

export const audioEngine = new AudioEngine();

/** Fire-and-forget helper usable outside React components. */
export function playGameSound(
  game: GameId,
  event: SoundEvent,
  options?: SoundOptions,
): void {
  audioEngine.play(game, event, options);
}

export function configureAudioEngine(settings: AudioSettings): void {
  audioEngine.configure(settings);
}
