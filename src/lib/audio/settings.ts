/**
 * Persistent, serialisable audio preferences for Parlamentum Casino.
 *
 * This module is intentionally free of browser-only side effects so the
 * preference logic can be unit tested in Node and reused by the WebAudio
 * engine. All volume values are normalised to the inclusive range 0..1.
 */

export const AUDIO_STORAGE_KEY = 'parlamentum-audio-settings-v1';
/** Legacy roulette mute key kept in sync for backwards compatibility. */
export const LEGACY_ROULETTE_MUTE_KEY = 'roulette-sound-muted';
export const AUDIO_SETTINGS_VERSION = 1 as const;

export const GAME_IDS = [
  'roulette',
  'blackjack',
  'slots',
  'dice',
  'coinflip',
  'poker',
  'prediction',
  'crash',
] as const;

export type GameId = (typeof GAME_IDS)[number];

export const GAME_LABELS: Record<GameId, string> = {
  roulette: 'Roulette',
  blackjack: 'Blackjack',
  slots: 'Slots',
  dice: 'Dice',
  coinflip: 'Coin Flip',
  poker: 'Poker',
  prediction: 'Prediction',
  crash: 'Flightline / Crash',
};

export interface GameAudioPreference {
  /** Master switch for this individual game's sound effects. */
  enabled: boolean;
  /** Per-game volume multiplier, 0..1. */
  volume: number;
}

export interface AudioSettings {
  version: typeof AUDIO_SETTINGS_VERSION;
  /** Global mute — silences SFX and ambience while preserving preferences. */
  muted: boolean;
  masterVolume: number;
  sfxVolume: number;
  /** Volume of the synthesised casino ambience / music bed. */
  musicVolume: number;
  /** Separate ambience toggle, independent from SFX. */
  ambienceEnabled: boolean;
  games: Record<GameId, GameAudioPreference>;
}

export interface AudioSettingsPatch {
  muted?: boolean;
  masterVolume?: number;
  sfxVolume?: number;
  musicVolume?: number;
  ambienceEnabled?: boolean;
  games?: Partial<Record<GameId, Partial<GameAudioPreference>>>;
}

export interface StorageAdapter {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem?(key: string): void;
}

function defaultGames(): Record<GameId, GameAudioPreference> {
  return {
    roulette: { enabled: true, volume: 1 },
    blackjack: { enabled: true, volume: 1 },
    slots: { enabled: true, volume: 1 },
    dice: { enabled: true, volume: 1 },
    coinflip: { enabled: true, volume: 1 },
    poker: { enabled: true, volume: 1 },
    prediction: { enabled: true, volume: 1 },
    crash: { enabled: true, volume: 1 },
  };
}

export function createDefaultAudioSettings(): AudioSettings {
  return {
    version: AUDIO_SETTINGS_VERSION,
    muted: false,
    masterVolume: 0.8,
    sfxVolume: 0.85,
    musicVolume: 0.35,
    ambienceEnabled: false,
    games: defaultGames(),
  };
}

export const DEFAULT_AUDIO_SETTINGS: Readonly<AudioSettings> = Object.freeze({
  ...createDefaultAudioSettings(),
  games: Object.freeze(defaultGames()) as Record<GameId, GameAudioPreference>,
});

export function clampVolume(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  const clamped = Math.min(1, Math.max(0, value));
  return Math.round(clamped * 100) / 100;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function normaliseGame(
  game: GameId,
  input: unknown,
  fallback: GameAudioPreference,
): GameAudioPreference {
  if (!isRecord(input)) return { ...fallback };
  return {
    enabled: readBoolean(input.enabled, fallback.enabled),
    volume: clampVolume(input.volume, fallback.volume),
  };
}

/**
 * Coerces arbitrary persisted/partial data into a complete, valid settings
 * object. Unknown games and invalid values are ignored safely.
 */
export function normalizeAudioSettings(input: unknown): AudioSettings {
  const base = createDefaultAudioSettings();
  if (!isRecord(input)) return base;

  const gamesInput = isRecord(input.games) ? input.games : {};
  const games = {} as Record<GameId, GameAudioPreference>;
  for (const game of GAME_IDS) {
    games[game] = normaliseGame(game, gamesInput[game], base.games[game]);
  }

  return {
    version: AUDIO_SETTINGS_VERSION,
    muted: readBoolean(input.muted, base.muted),
    masterVolume: clampVolume(input.masterVolume, base.masterVolume),
    sfxVolume: clampVolume(input.sfxVolume, base.sfxVolume),
    musicVolume: clampVolume(input.musicVolume, base.musicVolume),
    ambienceEnabled: readBoolean(input.ambienceEnabled, base.ambienceEnabled),
    games,
  };
}

/** Returns the browser's localStorage when available, otherwise null. */
export function getBrowserStorage(): StorageAdapter | null {
  try {
    if (typeof window === 'undefined') return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

export function loadAudioSettings(storage: StorageAdapter | null = getBrowserStorage()): AudioSettings {
  if (!storage) return createDefaultAudioSettings();

  let raw: string | null = null;
  try {
    raw = storage.getItem(AUDIO_STORAGE_KEY);
  } catch {
    return createDefaultAudioSettings();
  }

  if (raw) {
    try {
      return normalizeAudioSettings(JSON.parse(raw) as unknown);
    } catch {
      // Fall through to legacy migration/defaults when the payload is corrupt.
    }
  }

  // One-time migration of the legacy roulette mute switch. Older builds used
  // it as the single sound toggle across roulette and chip sounds, so an
  // explicit legacy mute maps to the global mute preference.
  let legacy: string | null = null;
  try {
    legacy = storage.getItem(LEGACY_ROULETTE_MUTE_KEY);
  } catch {
    legacy = null;
  }
  if (legacy === '1') {
    const migrated = createDefaultAudioSettings();
    migrated.muted = true;
    return migrated;
  }
  return createDefaultAudioSettings();
}

export function saveAudioSettings(
  settings: AudioSettings,
  storage: StorageAdapter | null = getBrowserStorage(),
): AudioSettings {
  const normalized = normalizeAudioSettings(settings);
  if (!storage) return normalized;
  try {
    storage.setItem(AUDIO_STORAGE_KEY, JSON.stringify(normalized));
    // Mirror the legacy roulette mute flag so older pages/tests keep working.
    const legacyMuted = normalized.muted || !normalized.games.roulette.enabled;
    storage.setItem(LEGACY_ROULETTE_MUTE_KEY, legacyMuted ? '1' : '0');
  } catch {
    // Storage may be unavailable (private mode, quota, SSR); keep in memory.
  }
  return normalized;
}

/** Immutably applies a partial update and returns a fully normalised copy. */
export function mergeAudioSettings(
  current: AudioSettings,
  patch: AudioSettingsPatch,
): AudioSettings {
  const nextGames: Record<GameId, GameAudioPreference> = {} as Record<GameId, GameAudioPreference>;
  for (const game of GAME_IDS) {
    const base = current.games[game] ?? { enabled: true, volume: 1 };
    const gamePatch = patch.games?.[game];
    nextGames[game] = {
      enabled: gamePatch?.enabled ?? base.enabled,
      volume: gamePatch?.volume !== undefined ? clampVolume(gamePatch.volume, base.volume) : base.volume,
    };
  }

  return normalizeAudioSettings({
    ...current,
    ...patch,
    games: nextGames,
  });
}

export function isGameEnabled(settings: AudioSettings, game: GameId): boolean {
  return settings.games[game]?.enabled !== false;
}

/**
 * Combined gain applied to an SFX voice after all multipliers. Mirrors the
 * engine's gain graph (master * sfx * per-game) so tests and UI can reason
 * about audibility without an AudioContext.
 */
export function getEffectiveSfxVolume(settings: AudioSettings, game: GameId): number {
  if (settings.muted || !isGameEnabled(settings, game)) return 0;
  return settings.masterVolume * settings.sfxVolume * settings.games[game].volume;
}

/** Combined gain for the ambience bed (master * music * ambienceEnabled). */
export function getEffectiveAmbienceVolume(settings: AudioSettings): number {
  if (settings.muted || !settings.ambienceEnabled) return 0;
  return settings.masterVolume * settings.musicVolume;
}

export function isGameAudible(settings: AudioSettings, game: GameId): boolean {
  return getEffectiveSfxVolume(settings, game) > 0;
}

export function describeGamePreference(preference: GameAudioPreference): string {
  if (!preference.enabled) return 'Off';
  if (preference.volume <= 0) return 'Silent';
  return `${Math.round(preference.volume * 100)}%`;
}

/**
 * Maps a casino route to the game id used by per-game audio preferences.
 * Pure helper so navigation cleanup/routing can be shared and unit tested.
 */
export function gameIdFromPathname(pathname: string | null): GameId | null {
  if (!pathname) return null;
  const match = /^\/casino\/([^/]+)/.exec(pathname);
  if (!match) return null;
  const segment = match[1];
  switch (segment) {
    case 'roulette':
    case 'blackjack':
    case 'slots':
    case 'dice':
    case 'coinflip':
    case 'poker':
    case 'prediction':
      return segment;
    case 'crash':
      return 'crash';
    default:
      return null;
  }
}
