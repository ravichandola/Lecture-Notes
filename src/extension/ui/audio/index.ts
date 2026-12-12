/**
 * Public API of the audio layer. Import from here only; the files behind it are free to change.
 *
 *   types.ts     vocabulary (cues, events, packs, settings)
 *   voices.ts    sound design: one synth recipe per pack
 *   cues.ts      composition: the notes each cue plays (pure)
 *   mixer.ts     who may play and how loud (pure)
 *   settings.ts  defaults and safe reading of stored settings (pure)
 *   engine.ts    Web Audio rendering (the only file with side effects on audio hardware)
 *   player.ts    the service the app calls: configureAudio + playCue
 *   sound-settings.tsx  the settings panel, driven by props
 *
 * The layer knows nothing about themes, XP or prefs storage. See src/extension/ui/audio/README.md.
 */
export type * from './types.ts';
export {VOICES, SOUND_PACK_IDS, SOUND_PACK_LABELS} from './voices.ts';
export {cueNotes} from './cues.ts';
export {CUE_EVENT, CUE_LEVEL, cueGain, resolvePack} from './mixer.ts';
export {
  DEFAULT_SOUND_EVENTS,
  DEFAULT_SOUND_SETTINGS,
  SOUND_EVENTS,
  normalizeSoundSettings,
  normalizeVolume,
} from './settings.ts';
export {audioSettings, configureAudio, playCue} from './player.ts';
