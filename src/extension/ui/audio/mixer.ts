import type {SoundCue, SoundEvent, SoundPack, SoundSettings} from './types.ts';

/**
 * Mixing rules, pure: who is allowed to play and how loud. Final gain = master × event × cue level. Keeping
 * this apart from the engine means volume behaviour is tested without an AudioContext.
 */

/** Which settings row controls each cue. `error` follows the master switch only. */
export const CUE_EVENT: Readonly<Record<SoundCue, SoundEvent | null>> = {
  click: 'click',
  xp: 'xp',
  milestone: 'milestone',
  reward: 'reward',
  complete: 'complete',
  error: null,
};

/** Built-in loudness of each cue, so small moments sit under big ones at equal slider positions. */
export const CUE_LEVEL: Readonly<Record<SoundCue, number>> = {
  click: 0.35,
  xp: 0.6,
  milestone: 0.7,
  reward: 0.85,
  complete: 1,
  error: 0.6,
};

/** Headroom so a full chord at 100% stays clean through the compressor. */
const HEADROOM = 0.55;

/**
 * The gain to play a cue at, or 0 for silence. `preview` (settings ▶ buttons) plays even when the master or
 * event switch is off, at the event's own volume, so learners can hear before they turn something on.
 */
export function cueGain(settings: SoundSettings, cue: SoundCue, {preview = false} = {}): number {
  const event = CUE_EVENT[cue];
  const row = event ? settings.events[event] : {on: true, volume: 1};
  if (!preview && (!settings.enabled || !row.on)) return 0;
  return settings.volume * row.volume * CUE_LEVEL[cue] * HEADROOM;
}

/** The pack that actually plays: the learner's pick, or the theme's own. */
export function resolvePack(settings: SoundSettings, themePack: SoundPack): SoundPack {
  return settings.pack === 'theme' ? themePack : settings.pack;
}
