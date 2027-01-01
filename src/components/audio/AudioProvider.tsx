'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { usePathname } from 'next/navigation';

import {
  AUDIO_STORAGE_KEY,
  LEGACY_ROULETTE_MUTE_KEY,
  type AudioSettings,
  type AudioSettingsPatch,
  type GameId,
  createDefaultAudioSettings,
  gameIdFromPathname,
  loadAudioSettings,
  mergeAudioSettings,
  saveAudioSettings,
} from '@/lib/audio/settings';
import {
  audioEngine,
  type SoundEvent,
  type SoundOptions,
} from '@/lib/audio/engine';
import { AudioSettingsModal } from './AudioSettingsModal';

interface AudioContextValue {
  settings: AudioSettings;
  settingsOpen: boolean;
  activeGame: GameId | null;
  updateSettings: (patch: AudioSettingsPatch) => void;
  resetSettings: () => void;
  openSettings: () => void;
  closeSettings: () => void;
  play: (game: GameId, event: SoundEvent, options?: SoundOptions) => void;
}

const AudioContext = createContext<AudioContextValue | null>(null);

export { gameIdFromPathname };

export function AudioProvider({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [settings, setSettings] = useState<AudioSettings>(() => createDefaultAudioSettings());
  const [settingsOpen, setSettingsOpen] = useState(false);
  const settingsRef = useRef(settings);
  const hydratedRef = useRef(false);

  // Hydrate persisted preferences after mount so SSR markup stays stable.
  useEffect(() => {
    const stored = loadAudioSettings();
    settingsRef.current = stored;
    hydratedRef.current = true;
    audioEngine.configure(stored);
    setSettings(stored);

    // Clean up the WebAudio graph when leaving the casino layout entirely.
    return () => {
      audioEngine.dispose();
    };
  }, []);

  // Unlock audio from the first user gesture (autoplay-policy compliant).
  useEffect(() => {
    const unlock = () => {
      audioEngine.unlock();
    };
    const options: AddEventListenerOptions = { passive: true, capture: true };
    window.addEventListener('pointerdown', unlock, options);
    window.addEventListener('keydown', unlock, options);
    window.addEventListener('touchstart', unlock, options);
    return () => {
      window.removeEventListener('pointerdown', unlock, options);
      window.removeEventListener('keydown', unlock, options);
      window.removeEventListener('touchstart', unlock, options);
    };
  }, []);

  // Keep multiple open tabs in sync.
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (
        event.key !== AUDIO_STORAGE_KEY &&
        event.key !== LEGACY_ROULETTE_MUTE_KEY &&
        event.key !== null
      ) {
        return;
      }
      const next = loadAudioSettings();
      settingsRef.current = next;
      audioEngine.configure(next);
      setSettings(next);
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  // Stop one-shot game SFX when navigating to another route.
  useEffect(() => {
    audioEngine.stopSfx();
  }, [pathname]);

  const updateSettings = useCallback((patch: AudioSettingsPatch) => {
    const next = mergeAudioSettings(settingsRef.current, patch);
    settingsRef.current = next;
    saveAudioSettings(next);
    audioEngine.configure(next);
    // updateSettings is only called from user interactions; this lets the
    // context start/resume (and ambience begin) on demand.
    audioEngine.unlock();
    setSettings(next);
  }, []);

  const resetSettings = useCallback(() => {
    const next = createDefaultAudioSettings();
    settingsRef.current = next;
    saveAudioSettings(next);
    audioEngine.configure(next);
    setSettings(next);
  }, []);

  const openSettings = useCallback(() => {
    setSettingsOpen(true);
    audioEngine.playUi('click');
  }, []);

  const closeSettings = useCallback(() => {
    setSettingsOpen(false);
  }, []);

  const play = useCallback((game: GameId, event: SoundEvent, options?: SoundOptions) => {
    audioEngine.play(game, event, options);
  }, []);

  const activeGame = useMemo(() => gameIdFromPathname(pathname), [pathname]);

  const value = useMemo<AudioContextValue>(
    () => ({
      settings,
      settingsOpen,
      activeGame,
      updateSettings,
      resetSettings,
      openSettings,
      closeSettings,
      play,
    }),
    [settings, settingsOpen, activeGame, updateSettings, resetSettings, openSettings, closeSettings, play],
  );

  return (
    <AudioContext.Provider value={value}>
      {children}
      <AudioSettingsModal />
    </AudioContext.Provider>
  );
}

export function useAudio(): AudioContextValue {
  const ctx = useContext(AudioContext);
  if (!ctx) {
    throw new Error('useAudio must be used within an AudioProvider');
  }
  return ctx;
}
