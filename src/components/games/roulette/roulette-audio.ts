// Legacy roulette audio facade. All synthesis now lives in the centralised
// audio engine so roulette shares global/per-game volume, mute and ambience
// preferences with every other game.

import { audioEngine, configureAudioEngine, playGameSound } from '@/lib/audio/engine';
import {
  loadAudioSettings,
  mergeAudioSettings,
  saveAudioSettings,
} from '@/lib/audio/settings';

export function isSoundMuted(): boolean {
  return loadAudioSettings().muted;
}

export function setSoundMuted(muted: boolean): void {
  const current = loadAudioSettings();
  const next = mergeAudioSettings(current, { muted });
  saveAudioSettings(next);
  configureAudioEngine(next);
  if (!muted) audioEngine.unlock();
}

/** Crisp casino-chip click + clay knock. */
export function playChipSound(denomination: number): void {
  playGameSound('roulette', 'chip', { value: denomination });
}

/** Wheel whirr, decelerating ball ticks, bounce thuds and the final clack. */
export function playSpinSound(totalSeconds: number, lockSeconds: number): void {
  playGameSound('roulette', 'spin', { duration: totalSeconds, lock: lockSeconds });
}
