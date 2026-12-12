import type {SoundCue, SoundPack, SoundSettings} from './types.ts';
import {cueNotes} from './cues.ts';
import {cueGain, resolvePack} from './mixer.ts';
import {DEFAULT_SOUND_SETTINGS} from './settings.ts';
import {VOICES} from './voices.ts';
import {renderNotes} from './engine.ts';

/**
 * The audio service: holds the learner's current settings for this page and turns a request ("play the
 * reward cue, the theme's pack is taiko") into notes, a gain and a render. The app calls only this.
 */
let current: SoundSettings = DEFAULT_SOUND_SETTINGS;
let lastClick = 0;
const CLICK_GAP_MS = 120;

/** Applies the learner's settings. Call whenever they change (one call per page is enough at start). */
export function configureAudio(settings: SoundSettings) {
  current = settings;
}

export function audioSettings(): SoundSettings {
  return current;
}

/**
 * Plays a cue. `themePack` is the active theme's pack (used unless the learner picked one); `preview`
 * plays even when switched off, for settings previews; `settings` overrides the stored ones for that call.
 */
export function playCue(
  cue: SoundCue,
  {themePack, preview = false, settings = current}: {themePack: SoundPack; preview?: boolean; settings?: SoundSettings},
) {
  const gain = cueGain(settings, cue, {preview});
  if (gain <= 0) return;
  if (cue === 'click') {
    // Never more than ~8 clicks a second.
    const now = Date.now();
    if (now - lastClick < CLICK_GAP_MS) return;
    lastClick = now;
  }
  const pack = resolvePack(settings, themePack);
  renderNotes(VOICES[pack], cueNotes(pack, cue), gain);
}
