import { describe, expect, it, vi } from 'vitest';

import {
  AUDIO_SETTINGS_VERSION,
  AUDIO_STORAGE_KEY,
  DEFAULT_AUDIO_SETTINGS,
  GAME_IDS,
  GAME_LABELS,
  LEGACY_ROULETTE_MUTE_KEY,
  clampVolume,
  createDefaultAudioSettings,
  describeGamePreference,
  gameIdFromPathname,
  getEffectiveAmbienceVolume,
  getEffectiveSfxVolume,
  isGameAudible,
  isGameEnabled,
  loadAudioSettings,
  mergeAudioSettings,
  normalizeAudioSettings,
  saveAudioSettings,
  type AudioSettings,
  type StorageAdapter,
} from '../src/lib/audio/settings';

function memoryStorage(initial: Record<string, string> = {}): StorageAdapter & { data: Record<string, string> } {
  const data = { ...initial };
  return {
    data,
    getItem(key) {
      return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null;
    },
    setItem(key, value) {
      data[key] = value;
    },
    removeItem(key) {
      delete data[key];
    },
  };
}

describe('audio defaults and game catalogue', () => {
  it('exposes all supported games and excludes retired horse racing', () => {
    expect([...GAME_IDS].sort()).toEqual(
      ['blackjack', 'coinflip', 'crash', 'dice', 'poker', 'prediction', 'roulette', 'slots'].sort(),
    );
    expect(GAME_IDS).not.toContain('horse-racing');
    expect(GAME_IDS).not.toContain('horseracing');
    for (const game of GAME_IDS) {
      expect(GAME_LABELS[game]).toBeTruthy();
    }
  });

  it('creates sensible defaults: unmuted, 4% irrelevant, ambience off, per-game enabled', () => {
    const defaults = createDefaultAudioSettings();
    expect(defaults.version).toBe(AUDIO_SETTINGS_VERSION);
    expect(defaults.muted).toBe(false);
    expect(defaults.masterVolume).toBe(0.8);
    expect(defaults.sfxVolume).toBe(0.85);
    expect(defaults.musicVolume).toBe(0.35);
    expect(defaults.ambienceEnabled).toBe(false);
    for (const game of GAME_IDS) {
      expect(defaults.games[game]).toEqual({ enabled: true, volume: 1 });
    }
    expect(DEFAULT_AUDIO_SETTINGS.muted).toBe(false);
    // Each call returns an independent games map so mutations cannot leak.
    const other = createDefaultAudioSettings();
    other.games.roulette.enabled = false;
    expect(createDefaultAudioSettings().games.roulette.enabled).toBe(true);
  });

  it('clamps and rounds arbitrary volume values', () => {
    expect(clampVolume(0.456, 0.5)).toBe(0.46);
    expect(clampVolume(-2, 0.5)).toBe(0);
    expect(clampVolume(5, 0.5)).toBe(1);
    expect(clampVolume('0.3', 0.5)).toBe(0.5);
    expect(clampVolume(undefined, 0.5)).toBe(0.5);
    expect(clampVolume(Number.NaN, 0.5)).toBe(0.5);
  });
});

describe('normalizeAudioSettings', () => {
  it('fills missing fields from defaults and ignores unknown games', () => {
    const normalized = normalizeAudioSettings({
      muted: true,
      masterVolume: 2,
      sfxVolume: -1,
      games: {
        slots: { enabled: false, volume: 0.5 },
        'horse-racing': { enabled: true, volume: 1 },
      },
    });
    expect(normalized.version).toBe(1);
    expect(normalized.muted).toBe(true);
    expect(normalized.masterVolume).toBe(1);
    expect(normalized.sfxVolume).toBe(0);
    expect(normalized.musicVolume).toBe(0.35);
    expect(normalized.ambienceEnabled).toBe(false);
    expect(normalized.games.slots).toEqual({ enabled: false, volume: 0.5 });
    expect(normalized.games.roulette).toEqual({ enabled: true, volume: 1 });
    expect(Object.keys(normalized.games).sort()).toEqual([...GAME_IDS].sort());
  });

  it('ignores malformed values and non-object payloads', () => {
    expect(normalizeAudioSettings(null)).toEqual(createDefaultAudioSettings());
    expect(normalizeAudioSettings('garbage')).toEqual(createDefaultAudioSettings());
    expect(normalizeAudioSettings([1, 2, 3])).toEqual(createDefaultAudioSettings());

    const normalized = normalizeAudioSettings({
      muted: 'yes',
      ambienceEnabled: 1,
      games: { poker: 'loud', dice: { enabled: 'off', volume: 'x' } },
    });
    expect(normalized.muted).toBe(false);
    expect(normalized.ambienceEnabled).toBe(false);
    expect(normalized.games.poker).toEqual({ enabled: true, volume: 1 });
    expect(normalized.games.dice).toEqual({ enabled: true, volume: 1 });
  });
});

describe('merging preferences', () => {
  it('applies partial patches immutably while preserving untouched games', () => {
    const current = createDefaultAudioSettings();
    const next = mergeAudioSettings(current, {
      masterVolume: 0.5,
      games: { slots: { enabled: false }, roulette: { volume: 0.25 } },
    });
    expect(next.masterVolume).toBe(0.5);
    expect(next.sfxVolume).toBe(current.sfxVolume);
    expect(next.games.slots).toEqual({ enabled: false, volume: 1 });
    expect(next.games.roulette).toEqual({ enabled: true, volume: 0.25 });
    expect(next.games.dice).toEqual({ enabled: true, volume: 1 });
    // Original snapshot is untouched.
    expect(current.masterVolume).toBe(0.8);
    expect(current.games.slots.enabled).toBe(true);
    expect(current.games.roulette.volume).toBe(1);
  });

  it('clamps patched volumes and validates booleans', () => {
    const current = createDefaultAudioSettings();
    const next = mergeAudioSettings(current, {
      masterVolume: 9,
      sfxVolume: -3,
      musicVolume: 0.456,
      muted: true,
      ambienceEnabled: true,
      games: { crash: { volume: 3 } },
    });
    expect(next.masterVolume).toBe(1);
    expect(next.sfxVolume).toBe(0);
    expect(next.musicVolume).toBe(0.46);
    expect(next.muted).toBe(true);
    expect(next.ambienceEnabled).toBe(true);
    expect(next.games.crash.volume).toBe(1);
  });
});

describe('effective gain graph', () => {
  it('multiplies master, SFX and per-game volumes for sound effects', () => {
    let settings = createDefaultAudioSettings();
    expect(getEffectiveSfxVolume(settings, 'roulette')).toBeCloseTo(0.8 * 0.85 * 1, 10);

    settings = mergeAudioSettings(settings, {
      masterVolume: 0.5,
      sfxVolume: 0.5,
      games: { roulette: { volume: 0.5 } },
    });
    expect(getEffectiveSfxVolume(settings, 'roulette')).toBeCloseTo(0.125, 10);
    expect(getEffectiveSfxVolume(settings, 'slots')).toBeCloseTo(0.25, 10);
  });

  it('global mute silences every game and ambience while preserving stored volumes', () => {
    const base = mergeAudioSettings(createDefaultAudioSettings(), {
      ambienceEnabled: true,
      games: { poker: { volume: 0.4 } },
    });
    const muted = mergeAudioSettings(base, { muted: true });
    for (const game of GAME_IDS) {
      expect(getEffectiveSfxVolume(muted, game)).toBe(0);
      expect(isGameAudible(muted, game)).toBe(false);
    }
    expect(getEffectiveAmbienceVolume(muted)).toBe(0);
    // Preferences survive the mute toggle.
    expect(muted.masterVolume).toBe(base.masterVolume);
    expect(muted.sfxVolume).toBe(base.sfxVolume);
    expect(muted.musicVolume).toBe(base.musicVolume);
    expect(muted.games.poker.volume).toBe(0.4);
    expect(muted.ambienceEnabled).toBe(true);

    const unmuted = mergeAudioSettings(muted, { muted: false });
    expect(getEffectiveSfxVolume(unmuted, 'poker')).toBeCloseTo(0.8 * 0.85 * 0.4, 10);
    expect(getEffectiveAmbienceVolume(unmuted)).toBeCloseTo(0.8 * 0.35, 10);
  });

  it('per-game switches disable only that game', () => {
    const settings = mergeAudioSettings(createDefaultAudioSettings(), {
      games: { slots: { enabled: false } },
    });
    expect(isGameEnabled(settings, 'slots')).toBe(false);
    expect(getEffectiveSfxVolume(settings, 'slots')).toBe(0);
    expect(isGameAudible(settings, 'slots')).toBe(false);
    expect(isGameAudible(settings, 'roulette')).toBe(true);
  });

  it('keeps the ambience toggle independent from SFX volumes and per-game settings', () => {
    let settings = mergeAudioSettings(createDefaultAudioSettings(), { ambienceEnabled: true });
    // Ambience on while all SFX are muted via volumes.
    settings = mergeAudioSettings(settings, { sfxVolume: 0 });
    const gamesOff = mergeAudioSettings(settings, {
      games: Object.fromEntries(GAME_IDS.map((game) => [game, { enabled: false }])),
    });
    for (const game of GAME_IDS) {
      expect(getEffectiveSfxVolume(gamesOff, game)).toBe(0);
    }
    expect(getEffectiveAmbienceVolume(gamesOff)).toBeCloseTo(0.8 * 0.35, 10);
    expect(getEffectiveAmbienceVolume(gamesOff)).toBeGreaterThan(0);

    // Ambience off while SFX stay fully audible.
    const ambienceOff = mergeAudioSettings(gamesOff, {
      ambienceEnabled: false,
      sfxVolume: 1,
      games: { roulette: { enabled: true } },
    });
    expect(getEffectiveAmbienceVolume(ambienceOff)).toBe(0);
    expect(getEffectiveSfxVolume(ambienceOff, 'roulette')).toBeCloseTo(0.8, 10);
    expect(getEffectiveSfxVolume(ambienceOff, 'slots')).toBe(0);

    // Ambience responds to master and music volumes only.
    const tuned = mergeAudioSettings(
      mergeAudioSettings(ambienceOff, { ambienceEnabled: true }),
      { masterVolume: 0.5, musicVolume: 0.5 },
    );
    expect(getEffectiveAmbienceVolume(tuned)).toBeCloseTo(0.25, 10);
  });

  it('describes per-game preferences for UI labels', () => {
    expect(describeGamePreference({ enabled: false, volume: 1 })).toBe('Off');
    expect(describeGamePreference({ enabled: true, volume: 0 })).toBe('Silent');
    expect(describeGamePreference({ enabled: true, volume: 0.456 })).toBe('46%');
  });
});

describe('persistence', () => {
  it('saves and reloads preferences from the namespaced storage key', () => {
    const storage = memoryStorage();
    const changed = mergeAudioSettings(createDefaultAudioSettings(), {
      muted: true,
      masterVolume: 0.42,
      sfxVolume: 0.6,
      musicVolume: 0.2,
      ambienceEnabled: true,
      games: { prediction: { enabled: false, volume: 0.3 } },
    });
    const saved = saveAudioSettings(changed, storage);
    expect(saved).toEqual(changed);
    expect(storage.data[AUDIO_STORAGE_KEY]).toBe(JSON.stringify(saved));

    const loaded = loadAudioSettings(storage);
    expect(loaded).toEqual(changed);
    expect(loaded.games.prediction).toEqual({ enabled: false, volume: 0.3 });
  });

  it('mirrors the legacy roulette mute flag for backwards compatibility', () => {
    const storage = memoryStorage();
    saveAudioSettings(createDefaultAudioSettings(), storage);
    expect(storage.data[LEGACY_ROULETTE_MUTE_KEY]).toBe('0');

    saveAudioSettings(mergeAudioSettings(createDefaultAudioSettings(), { muted: true }), storage);
    expect(storage.data[LEGACY_ROULETTE_MUTE_KEY]).toBe('1');

    saveAudioSettings(
      mergeAudioSettings(createDefaultAudioSettings(), { games: { roulette: { enabled: false } } }),
      storage,
    );
    expect(storage.data[LEGACY_ROULETTE_MUTE_KEY]).toBe('1');
  });

  it('migrates the legacy mute key when the new key is absent', () => {
    const legacyMuted = memoryStorage({ [LEGACY_ROULETTE_MUTE_KEY]: '1' });
    const migrated = loadAudioSettings(legacyMuted);
    expect(migrated.muted).toBe(true);
    expect(migrated.masterVolume).toBe(0.8);

    const legacyUnmuted = memoryStorage({ [LEGACY_ROULETTE_MUTE_KEY]: '0' });
    expect(loadAudioSettings(legacyUnmuted).muted).toBe(false);
  });

  it('prefers the new key over stale legacy data', () => {
    const storage = memoryStorage({
      [AUDIO_STORAGE_KEY]: JSON.stringify(
        mergeAudioSettings(createDefaultAudioSettings(), { muted: false, masterVolume: 0.3 }),
      ),
      [LEGACY_ROULETTE_MUTE_KEY]: '1',
    });
    const loaded = loadAudioSettings(storage);
    expect(loaded.muted).toBe(false);
    expect(loaded.masterVolume).toBe(0.3);
  });

  it('falls back safely on corrupt JSON and missing/blocked storage', () => {
    const corrupt = memoryStorage({ [AUDIO_STORAGE_KEY]: '{not-json' });
    expect(loadAudioSettings(corrupt)).toEqual(createDefaultAudioSettings());

    const corruptWithLegacy = memoryStorage({
      [AUDIO_STORAGE_KEY]: '{not-json',
      [LEGACY_ROULETTE_MUTE_KEY]: '1',
    });
    expect(loadAudioSettings(corruptWithLegacy).muted).toBe(true);

    expect(loadAudioSettings(null)).toEqual(createDefaultAudioSettings());

    const throwing: StorageAdapter = {
      getItem() {
        throw new Error('blocked');
      },
      setItem() {
        throw new Error('blocked');
      },
    };
    expect(loadAudioSettings(throwing)).toEqual(createDefaultAudioSettings());
    const settings = createDefaultAudioSettings();
    expect(saveAudioSettings(settings, throwing)).toEqual(settings);
  });
});

describe('route-to-game mapping and navigation cleanup helpers', () => {
  it('maps each casino game route to its audio game id', () => {
    expect(gameIdFromPathname('/casino/roulette')).toBe('roulette');
    expect(gameIdFromPathname('/casino/blackjack')).toBe('blackjack');
    expect(gameIdFromPathname('/casino/slots')).toBe('slots');
    expect(gameIdFromPathname('/casino/dice')).toBe('dice');
    expect(gameIdFromPathname('/casino/coinflip')).toBe('coinflip');
    expect(gameIdFromPathname('/casino/poker/table-1')).toBe('poker');
    expect(gameIdFromPathname('/casino/prediction/event-99')).toBe('prediction');
    expect(gameIdFromPathname('/casino/crash')).toBe('crash');
  });

  it('returns null for non-game routes and unknown/retired paths', () => {
    expect(gameIdFromPathname('/casino')).toBeNull();
    expect(gameIdFromPathname('/casino/withdraw')).toBeNull();
    expect(gameIdFromPathname('/casino/horse-racing')).toBeNull();
    expect(gameIdFromPathname('/admin/prediction')).toBeNull();
    expect(gameIdFromPathname('/leaderboard')).toBeNull();
    expect(gameIdFromPathname(null)).toBeNull();
  });
});

describe('loadAudioSettings default storage behaviour', () => {
  it('uses defaults when window is undefined (SSR safety)', () => {
    expect(typeof window).toBe('undefined');
    expect(loadAudioSettings()).toEqual(createDefaultAudioSettings());
    expect(saveAudioSettings(createDefaultAudioSettings())).toEqual(createDefaultAudioSettings());
  });

  it('reads and writes window.localStorage when a browser-like window exists', () => {
    const storage = memoryStorage();
    vi.stubGlobal('window', { localStorage: storage });
    try {
      const next: AudioSettings = mergeAudioSettings(createDefaultAudioSettings(), {
        masterVolume: 0.33,
        ambienceEnabled: true,
      });
      saveAudioSettings(next);
      expect(storage.data[AUDIO_STORAGE_KEY]).toBe(JSON.stringify(next));
      expect(loadAudioSettings()).toEqual(next);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
