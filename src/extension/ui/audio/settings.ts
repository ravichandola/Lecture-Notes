import type {SoundEvent, SoundEventSettings, SoundSettings} from './types.ts';
import {SOUND_PACK_IDS} from './voices.ts';

/** Settings rows, in display order. */
export const SOUND_EVENTS: readonly SoundEvent[] = ['xp', 'reward', 'complete', 'milestone', 'click'];

export const DEFAULT_SOUND_EVENTS: Readonly<SoundEventSettings> = Object.freeze({
  xp: Object.freeze({on: true, volume: 0.7}),
  reward: Object.freeze({on: true, volume: 0.9}),
  complete: Object.freeze({on: true, volume: 1}),
  milestone: Object.freeze({on: true, volume: 0.7}),
  click: Object.freeze({on: true, volume: 0.4}),
});

export const DEFAULT_SOUND_SETTINGS: Readonly<SoundSettings> = Object.freeze({
  enabled: false,
  volume: 0.6,
  pack: 'theme',
  events: DEFAULT_SOUND_EVENTS,
});

const record = (value: unknown) =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;

/** A 0–1 volume rounded to 5% steps, or the fallback for anything else. */
export function normalizeVolume(value: unknown, fallback: number) {
  const n = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : NaN;
  return Number.isFinite(n) && n >= 0 && n <= 1 ? Math.round(n * 20) / 20 : fallback;
}

/**
 * Reads stored sound settings defensively: unknown packs, missing events and out-of-range volumes fall back
 * to defaults. `legacy` accepts the flat `sounds` / `soundVolume` keys older versions stored on the prefs.
 */
export function normalizeSoundSettings(
  value: unknown,
  legacy?: {sounds?: unknown; soundVolume?: unknown},
): SoundSettings {
  const raw = record(value);
  const events = record(raw?.events);
  return {
    enabled: typeof raw?.enabled === 'boolean' ? raw.enabled : legacy?.sounds === true,
    volume: normalizeVolume(raw?.volume ?? legacy?.soundVolume, DEFAULT_SOUND_SETTINGS.volume),
    pack: SOUND_PACK_IDS.find(pack => pack === raw?.pack) ?? 'theme',
    events: Object.fromEntries(
      SOUND_EVENTS.map(event => {
        const item = record(events?.[event]);
        const fallback = DEFAULT_SOUND_EVENTS[event];
        return [
          event,
          {
            on: typeof item?.on === 'boolean' ? item.on : fallback.on,
            volume: normalizeVolume(item?.volume, fallback.volume),
          },
        ];
      }),
    ) as SoundEventSettings,
  };
}
