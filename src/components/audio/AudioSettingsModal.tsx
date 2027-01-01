'use client';

import clsx from 'clsx';

import { Modal } from '@/components/ui/Modal';
import { Button } from '@/components/ui/Button';
import {
  Music,
  Play,
  RotateCcw,
  Volume2,
  VolumeX,
} from '@/components/ui/Icons';
import {
  GAME_IDS,
  GAME_LABELS,
  type AudioSettingsPatch,
  type GameAudioPreference,
  type GameId,
} from '@/lib/audio/settings';
import type { SoundEvent } from '@/lib/audio/engine';
import { useAudio } from './AudioProvider';

const TEST_EVENTS: Record<GameId, SoundEvent> = {
  roulette: 'chip',
  blackjack: 'deal',
  slots: 'reelStop',
  dice: 'roll',
  coinflip: 'flip',
  poker: 'card',
  prediction: 'bet',
  crash: 'tick',
};

function percent(value: number): string {
  return `${Math.round(value * 100)}%`;
}

function Toggle({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={clsx(
        'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[color:var(--accent)] disabled:cursor-not-allowed disabled:opacity-50',
        checked
          ? 'border-[rgb(var(--accent-rgb)/0.7)] bg-[rgb(var(--accent-rgb)/0.28)]'
          : 'border-[color:var(--border)] bg-[rgb(var(--surface-rgb)/0.8)]',
      )}
    >
      <span
        aria-hidden
        className={clsx(
          'inline-block h-4 w-4 rounded-full shadow transition-transform',
          checked
            ? 'translate-x-5 bg-[color:var(--accent)]'
            : 'translate-x-1 bg-[color:var(--text-muted)]',
        )}
      />
    </button>
  );
}

function VolumeSlider({
  id,
  label,
  value,
  onChange,
  disabled,
}: {
  id: string;
  label: string;
  value: number;
  onChange: (next: number) => void;
  disabled?: boolean;
}) {
  return (
    <div className={clsx('space-y-1.5', disabled && 'opacity-50')}>
      <div className="flex items-center justify-between text-xs">
        <label htmlFor={id} className="font-medium text-[color:var(--text)]">
          {label}
        </label>
        <span className="tabular-nums text-[color:var(--text-muted)]">{percent(value)}</span>
      </div>
      <input
        id={id}
        type="range"
        min={0}
        max={100}
        step={1}
        value={Math.round(value * 100)}
        disabled={disabled}
        aria-valuetext={percent(value)}
        onChange={(event) => onChange(Number(event.target.value) / 100)}
        className="h-2 w-full cursor-pointer appearance-none rounded-full bg-[rgb(var(--border-rgb)/0.9)] accent-[color:var(--accent)]"
      />
    </div>
  );
}

export function AudioSettingsModal() {
  const { settings, settingsOpen, closeSettings, updateSettings, resetSettings, play } =
    useAudio();

  const updateGame = (game: GameId, patch: Partial<GameAudioPreference>) => {
    updateSettings({ games: { [game]: patch } });
  };

  const update = (patch: AudioSettingsPatch) => updateSettings(patch);

  return (
    <Modal
      open={settingsOpen}
      onClose={closeSettings}
      title="Casino Sound Settings"
      className="max-h-[90vh] max-w-2xl overflow-y-auto"
    >
      <div className="space-y-5">
        {/* Master controls */}
        <section className="space-y-4 rounded-2xl border border-[color:var(--border)] bg-[rgb(var(--surface-rgb)/0.45)] p-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[rgb(var(--accent-rgb)/0.12)] text-[color:var(--accent)]">
                {settings.muted ? <VolumeX size={18} /> : <Volume2 size={18} />}
              </span>
              <div>
                <p className="text-sm font-semibold text-[color:var(--text)]">
                  {settings.muted ? 'All sounds muted' : 'Sound enabled'}
                </p>
                <p className="text-[11px] text-[color:var(--text-muted)]">
                  Preferences are saved on this device.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => update({ muted: !settings.muted })}
              className="flex items-center gap-2 rounded-xl border border-[color:var(--border)] px-3 py-1.5 text-xs font-medium text-[color:var(--text)] transition hover:border-[rgb(var(--accent-rgb)/0.5)] hover:text-[color:var(--accent)]"
            >
              {settings.muted ? <Volume2 size={14} /> : <VolumeX size={14} />}
              {settings.muted ? 'Unmute all' : 'Mute all'}
            </button>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <VolumeSlider
              id="audio-master-volume"
              label="Master volume"
              value={settings.masterVolume}
              disabled={settings.muted}
              onChange={(masterVolume) => update({ masterVolume })}
            />
            <VolumeSlider
              id="audio-sfx-volume"
              label="Sound effects"
              value={settings.sfxVolume}
              disabled={settings.muted}
              onChange={(sfxVolume) => update({ sfxVolume })}
            />
            <VolumeSlider
              id="audio-music-volume"
              label="Ambience volume"
              value={settings.musicVolume}
              disabled={settings.muted || !settings.ambienceEnabled}
              onChange={(musicVolume) => update({ musicVolume })}
            />
          </div>
        </section>

        {/* Ambience */}
        <section className="flex items-center justify-between gap-4 rounded-2xl border border-[color:var(--border)] bg-[rgb(var(--surface-rgb)/0.45)] p-4">
          <div className="flex items-center gap-3">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[rgb(var(--accent-rgb)/0.12)] text-[color:var(--accent)]">
              <Music size={18} />
            </span>
            <div>
              <p className="text-sm font-semibold text-[color:var(--text)]">
                Casino ambience
              </p>
              <p className="text-[11px] text-[color:var(--text-muted)]">
                Separate background atmosphere bed. Independent from game sound effects.
              </p>
            </div>
          </div>
          <Toggle
            checked={settings.ambienceEnabled}
            label="Toggle casino ambience"
            disabled={settings.muted}
            onChange={(ambienceEnabled) => update({ ambienceEnabled })}
          />
        </section>

        {/* Per-game settings */}
        <section>
          <div className="mb-2 flex items-center justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-[0.18em] text-[color:var(--text-muted)]">
              Game sounds
            </h3>
            <span className="text-[10px] text-[color:var(--text-muted)]">
              Toggle or tune each game individually
            </span>
          </div>
          <div className="space-y-2">
            {GAME_IDS.map((game) => {
              const pref = settings.games[game];
              const disabled = settings.muted || !pref.enabled;
              return (
                <div
                  key={game}
                  className="rounded-xl border border-[color:var(--border)] bg-[rgb(var(--surface-rgb)/0.35)] px-3.5 py-3"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <Toggle
                        checked={pref.enabled}
                        label={`Toggle ${GAME_LABELS[game]} sounds`}
                        onChange={(enabled) => updateGame(game, { enabled })}
                      />
                      <span className="truncate text-sm font-medium text-[color:var(--text)]">
                        {GAME_LABELS[game]}
                      </span>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <span className="w-12 text-right text-[11px] tabular-nums text-[color:var(--text-muted)]">
                        {pref.enabled ? percent(pref.volume) : 'Off'}
                      </span>
                      <button
                        type="button"
                        onClick={() => play(game, TEST_EVENTS[game])}
                        disabled={disabled}
                        aria-label={`Test ${GAME_LABELS[game]} sound`}
                        className="flex h-8 items-center gap-1.5 rounded-lg border border-[color:var(--border)] px-2.5 text-[11px] font-medium text-[color:var(--text-muted)] transition hover:border-[rgb(var(--accent-rgb)/0.5)] hover:text-[color:var(--accent)] disabled:cursor-not-allowed disabled:opacity-40"
                      >
                        <Play size={11} />
                        Test
                      </button>
                    </div>
                  </div>
                  <div className="mt-2.5">
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={1}
                      value={Math.round(pref.volume * 100)}
                      disabled={disabled}
                      aria-label={`${GAME_LABELS[game]} volume`}
                      aria-valuetext={percent(pref.volume)}
                      onChange={(event) =>
                        updateGame(game, { volume: Number(event.target.value) / 100 })
                      }
                      className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-[rgb(var(--border-rgb)/0.9)] accent-[color:var(--accent)] disabled:cursor-not-allowed"
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <div className="flex items-center justify-between border-t border-[color:var(--border)] pt-4">
          <p className="text-[10px] leading-relaxed text-[color:var(--text-muted)]">
            Sound is synthesised in your browser and starts after your first interaction.
          </p>
          <Button
            variant="ghost"
            size="sm"
            onClick={resetSettings}
            className="shrink-0"
          >
            <RotateCcw size={13} />
            Reset defaults
          </Button>
        </div>
      </div>
    </Modal>
  );
}
