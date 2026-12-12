/**
 * Shared vocabulary of the audio layer. Nothing here knows about themes, XP or React: the app maps its
 * moments to a `SoundCue` and its theme to a `SoundPack`, and the audio layer does the rest.
 */

/** A pack is a timbre: the same cues sound different in each one. Themes pick one; learners may override. */
export type SoundPack =
  | 'bell'
  | 'bright'
  | 'glass'
  | 'noir'
  | 'pluck'
  | 'hum'
  | 'crystal'
  | 'synth'
  | 'taiko'
  | 'koto'
  | 'blip'
  | 'grace'
  | 'rune'
  | 'metal'
  | 'lofi';

/** What the app asks to play. Each cue has its own musical shape (see cues.ts). */
export type SoundCue = 'click' | 'xp' | 'milestone' | 'reward' | 'complete' | 'error';

/** What the learner controls one by one in settings. Several cues may share an event; `error` has none. */
export type SoundEvent = 'xp' | 'reward' | 'complete' | 'milestone' | 'click';

/** The synth recipe for one pack. */
export interface Voice {
  wave: OscillatorType;
  /** Base pitch in Hz. */
  base: number;
  /** Three note ratios (root, middle, top) every cue is built from. */
  notes: readonly [number, number, number];
  /** Typical note length in seconds. */
  decay: number;
  /** Low-pass cutoff in Hz, softens bright waves. */
  cutoff: number;
  /** Small detuned second oscillator for warmth (cents); 0 = none. */
  detune: number;
}

/** One note of a cue: pitch, start offset and length in seconds, relative loudness (default 1). */
export interface Note {
  freq: number;
  at: number;
  length: number;
  gain?: number;
}

export interface SoundEventSetting {
  on: boolean;
  /** 0–1. */
  volume: number;
}
export type SoundEventSettings = Record<SoundEvent, SoundEventSetting>;

/** Everything a learner can change about sound. Stored as `prefs.sound`. */
export interface SoundSettings {
  /** Master switch; off by default. */
  enabled: boolean;
  /** Master volume, 0–1 in 5% steps. */
  volume: number;
  /** 'theme' follows the active theme's pack; otherwise one pack everywhere. */
  pack: SoundPack | 'theme';
  events: SoundEventSettings;
}
