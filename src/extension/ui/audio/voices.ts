import type {SoundPack, Voice} from './types.ts';

/**
 * Sound design: one synth recipe per pack. To add a pack, add its id to `SoundPack` (types.ts), a recipe
 * here and a label below; tests check every cue stays short and audible in every pack.
 */
const MAJOR = [1, 1.25, 1.5] as const;
const PENTA = [1, 1.125, 1.5] as const;
const MINOR = [1, 1.2, 1.5] as const;
const OPEN = [1, 1.5, 2] as const;

export const VOICES: Readonly<Record<SoundPack, Voice>> = {
  bell: {wave: 'sine', base: 659, notes: MAJOR, decay: 0.9, cutoff: 5000, detune: 4},
  bright: {wave: 'triangle', base: 784, notes: MAJOR, decay: 0.5, cutoff: 4000, detune: 0},
  glass: {wave: 'sine', base: 1047, notes: PENTA, decay: 1.1, cutoff: 6000, detune: 6},
  noir: {wave: 'triangle', base: 220, notes: MINOR, decay: 0.7, cutoff: 1400, detune: 3},
  pluck: {wave: 'square', base: 523, notes: MAJOR, decay: 0.22, cutoff: 1800, detune: 0},
  hum: {wave: 'sawtooth', base: 147, notes: OPEN, decay: 0.8, cutoff: 900, detune: 9},
  crystal: {wave: 'sine', base: 1175, notes: [1, 1.335, 1.5], decay: 1.2, cutoff: 7000, detune: 5},
  synth: {wave: 'sawtooth', base: 330, notes: MINOR, decay: 0.35, cutoff: 2200, detune: 12},
  taiko: {wave: 'sine', base: 98, notes: OPEN, decay: 0.45, cutoff: 600, detune: 0},
  koto: {wave: 'triangle', base: 587, notes: PENTA, decay: 0.6, cutoff: 3000, detune: 2},
  blip: {wave: 'square', base: 880, notes: OPEN, decay: 0.14, cutoff: 3500, detune: 0},
  grace: {wave: 'sine', base: 523, notes: OPEN, decay: 1.3, cutoff: 5000, detune: 7},
  rune: {wave: 'triangle', base: 196, notes: MINOR, decay: 0.9, cutoff: 1600, detune: 6},
  metal: {wave: 'sawtooth', base: 247, notes: OPEN, decay: 0.3, cutoff: 2600, detune: 15},
  lofi: {wave: 'triangle', base: 392, notes: [1, 1.2, 1.5], decay: 0.7, cutoff: 1200, detune: 8},
};

/** Every pack id, in a stable order for the settings picker. */
export const SOUND_PACK_IDS = Object.keys(VOICES) as SoundPack[];

export const SOUND_PACK_LABELS: Readonly<Record<SoundPack, string>> = {
  bell: 'Bell',
  bright: 'Bright chime',
  glass: 'Glass',
  noir: 'Noir piano',
  pluck: 'Pluck',
  hum: 'Hum',
  crystal: 'Crystal',
  synth: 'Synthwave',
  taiko: 'Taiko drum',
  koto: 'Koto',
  blip: '8-bit blip',
  grace: 'Golden chime',
  rune: 'Rune',
  metal: 'Metal',
  lofi: 'Lo-fi keys',
};
