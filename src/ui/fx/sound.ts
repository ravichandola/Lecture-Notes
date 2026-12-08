import type {SoundPack} from './moments-config.ts';

/**
 * Synthesized UI sounds (Web Audio only — no audio files, nothing copyrighted). Off by default; each
 * event (XP, rewards, lecture complete, milestones, clicks) has its own switch and volume. The
 * AudioContext is created lazily on the first sound so pages that never play one pay nothing.
 */
export type SoundCue = 'click' | 'xp' | 'milestone' | 'reward' | 'complete' | 'error';

interface Voice {
  wave: OscillatorType;
  /** Base pitch in Hz. */
  base: number;
  /** Note ratios for the milestone arpeggio; `complete` extends it by an octave. */
  notes: readonly number[];
  /** Note length in seconds. */
  decay: number;
  /** Low-pass cutoff in Hz, softens bright waves. */
  cutoff: number;
  /** Small detuned second oscillator for warmth (cents); 0 = none. */
  detune: number;
}

const MAJOR = [1, 1.25, 1.5] as const;
const PENTA = [1, 1.125, 1.5] as const;
const MINOR = [1, 1.2, 1.5] as const;
export const VOICES: Record<SoundPack, Voice> = {
  bell: {wave: 'sine', base: 659, notes: MAJOR, decay: 0.9, cutoff: 5000, detune: 4},
  bright: {wave: 'triangle', base: 784, notes: MAJOR, decay: 0.5, cutoff: 4000, detune: 0},
  glass: {wave: 'sine', base: 1047, notes: PENTA, decay: 1.1, cutoff: 6000, detune: 6},
  noir: {wave: 'triangle', base: 220, notes: MINOR, decay: 0.7, cutoff: 1400, detune: 3},
  pluck: {wave: 'square', base: 523, notes: MAJOR, decay: 0.22, cutoff: 1800, detune: 0},
  hum: {wave: 'sawtooth', base: 147, notes: [1, 1.5, 2], decay: 0.8, cutoff: 900, detune: 9},
  crystal: {wave: 'sine', base: 1175, notes: [1, 1.335, 1.5], decay: 1.2, cutoff: 7000, detune: 5},
  synth: {wave: 'sawtooth', base: 330, notes: MINOR, decay: 0.35, cutoff: 2200, detune: 12},
  taiko: {wave: 'sine', base: 98, notes: [1, 1.5, 2], decay: 0.45, cutoff: 600, detune: 0},
  koto: {wave: 'triangle', base: 587, notes: PENTA, decay: 0.6, cutoff: 3000, detune: 2},
  blip: {wave: 'square', base: 880, notes: [1, 1.5, 2], decay: 0.14, cutoff: 3500, detune: 0},
  grace: {wave: 'sine', base: 523, notes: [1, 1.5, 2], decay: 1.3, cutoff: 5000, detune: 7},
  rune: {wave: 'triangle', base: 196, notes: MINOR, decay: 0.9, cutoff: 1600, detune: 6},
  metal: {wave: 'sawtooth', base: 247, notes: [1, 1.5, 2], decay: 0.3, cutoff: 2600, detune: 15},
  lofi: {wave: 'triangle', base: 392, notes: [1, 1.2, 1.5], decay: 0.7, cutoff: 1200, detune: 8},
};

/** Every pack id, in a stable order for the settings picker. */
export const SOUND_PACK_IDS = Object.keys(VOICES) as SoundPack[];
export const SOUND_PACK_LABELS: Record<SoundPack, string> = {
  bell: 'Bell', bright: 'Bright chime', glass: 'Glass', noir: 'Noir piano', pluck: 'Pluck', hum: 'Hum',
  crystal: 'Crystal', synth: 'Synthwave', taiko: 'Taiko drum', koto: 'Koto', blip: '8-bit blip', grace: 'Grace',
  rune: 'Rune', metal: 'Metal', lofi: 'Lo-fi keys',
};

/** The moments a learner can switch on, off and level one by one. `error` follows the master switch only. */
export type SoundEvent = 'xp' | 'reward' | 'complete' | 'milestone' | 'click';
export const SOUND_EVENTS: readonly SoundEvent[] = ['xp', 'reward', 'complete', 'milestone', 'click'];
export interface SoundEventSetting { on: boolean; volume: number }
export type SoundEventSettings = Record<SoundEvent, SoundEventSetting>;
export const DEFAULT_SOUND_EVENTS: Readonly<SoundEventSettings> = Object.freeze({
  xp: {on: true, volume: 0.7},
  reward: {on: true, volume: 0.9},
  complete: {on: true, volume: 1},
  milestone: {on: true, volume: 0.7},
  click: {on: true, volume: 0.4},
});
const CUE_EVENT: Record<SoundCue, SoundEvent | null> = {
  click: 'click', xp: 'xp', reward: 'reward', complete: 'complete', milestone: 'milestone', error: null,
};
/** Loudness of each cue before the learner's volumes; the compressor keeps chords from clipping. */
const CUE_GAIN: Record<SoundCue, number> = {click: 0.35, xp: 0.6, milestone: 0.7, reward: 0.85, complete: 1, error: 0.6};

export interface Note { freq: number; at: number; length: number; gain?: number }

/**
 * The notes a cue plays: pure so it can be tested without audio. Each cue has its own shape so they are
 * told apart by ear in every pack: a tick, a two-note coin, an arpeggio, a fanfare that lands on a chord,
 * and a slower climb to a held chord for finishing a lecture.
 */
export function cueNotes(pack: SoundPack, cue: SoundCue): Note[] {
  const voice = VOICES[pack];
  const [, second, third] = voice.notes;
  const base = voice.base;
  const step = Math.min(0.12, voice.decay / 3);
  if (cue === 'click') return [{freq: base * 2, at: 0, length: 0.05}];
  if (cue === 'error') return [{freq: base, at: 0, length: 0.18}, {freq: base * 0.84, at: 0.14, length: 0.26}];
  if (cue === 'xp') {
    const coin = base < 300 ? base * 4 : base * 2;
    return [{freq: coin, at: 0, length: 0.08, gain: 0.7}, {freq: coin * third, at: 0.07, length: Math.max(0.25, voice.decay * 0.45)}];
  }
  if (cue === 'milestone') return voice.notes.map((ratio, i) => ({freq: base * ratio, at: i * step, length: voice.decay}));
  if (cue === 'reward') {
    const hold = Math.max(0.7, voice.decay * 1.3);
    return [
      {freq: base, at: 0, length: 0.14, gain: 0.8},
      {freq: base * second, at: 0.07, length: 0.14, gain: 0.8},
      {freq: base * third, at: 0.14, length: 0.14, gain: 0.8},
      {freq: base * 2, at: 0.24, length: hold},
      {freq: base * third, at: 0.24, length: hold, gain: 0.55},
      {freq: base * second, at: 0.24, length: hold, gain: 0.45},
    ];
  }
  // complete: a slower climb through the octave, then the whole chord rings out.
  const slow = 0.15;
  const hold = Math.max(1.1, voice.decay * 1.5);
  return [
    ...[1, second, third, 2].map((ratio, i) => ({freq: base * ratio, at: i * slow, length: 0.32, gain: 0.85})),
    {freq: base, at: 4 * slow, length: hold, gain: 0.6},
    {freq: base * third, at: 4 * slow, length: hold, gain: 0.5},
    {freq: base * 2, at: 4 * slow, length: hold},
  ];
}

let context: AudioContext | null = null;
let output: AudioNode | null = null;
const settings: {enabled: boolean; volume: number; pack: SoundPack | 'theme'; events: SoundEventSettings} =
  {enabled: false, volume: 0.6, pack: 'theme', events: structuredClone(DEFAULT_SOUND_EVENTS) as SoundEventSettings};
let lastClick = 0;

export function configureSounds(next: {enabled: boolean; volume: number; pack?: SoundPack | 'theme'; events?: SoundEventSettings}) {
  settings.enabled = next.enabled;
  settings.volume = Math.max(0, Math.min(1, next.volume));
  if (next.pack) settings.pack = next.pack;
  if (next.events) settings.events = next.events;
}

/** The pack that actually plays: the learner's pick, or the theme's own. */
export function resolvePack(themePack: SoundPack): SoundPack {
  return settings.pack === 'theme' ? themePack : settings.pack;
}

/** Shared output: a gentle compressor so stacked notes get louder without distorting. */
function destination(ctx: AudioContext) {
  if (output) return output;
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -14;
  comp.knee.value = 12;
  comp.ratio.value = 4;
  comp.attack.value = 0.003;
  comp.release.value = 0.2;
  comp.connect(ctx.destination);
  output = comp;
  return comp;
}

/**
 * Plays a cue in a pack. Silent when sounds are off, the cue's event is switched off, or its volume is 0.
 * `force` (the settings preview buttons) plays even when switched off, at the event's own volume.
 */
export function playSound(themePack: SoundPack, cue: SoundCue, {force = false} = {}) {
  const event = CUE_EVENT[cue];
  const eventSetting = event ? settings.events[event] : {on: true, volume: 1};
  if (!force && (!settings.enabled || !eventSetting.on)) return;
  const level = settings.volume * eventSetting.volume;
  if (level <= 0) return;
  const Ctor = globalThis.AudioContext ?? (globalThis as {webkitAudioContext?: typeof AudioContext}).webkitAudioContext;
  if (!Ctor) return;
  if (cue === 'click') {
    // Never more than ~8 clicks a second.
    const now = Date.now();
    if (now - lastClick < 120) return;
    lastClick = now;
  }
  try {
    context ??= new Ctor();
    if (context.state === 'suspended') void context.resume();
    const ctx = context;
    const pack = resolvePack(themePack);
    const voice = VOICES[pack];
    const master = ctx.createGain();
    master.gain.value = level * CUE_GAIN[cue] * 0.55;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = voice.cutoff;
    filter.connect(master).connect(destination(ctx));
    const t0 = ctx.currentTime + 0.01;
    for (const note of cueNotes(pack, cue)) {
      const env = ctx.createGain();
      const peak = note.gain ?? 1;
      env.gain.setValueAtTime(0.0001, t0 + note.at);
      env.gain.exponentialRampToValueAtTime(peak, t0 + note.at + 0.012);
      env.gain.exponentialRampToValueAtTime(0.0001, t0 + note.at + note.length);
      env.connect(filter);
      // Low voices (taiko, hum) add an octave partial so laptop speakers still carry them.
      const partials: [number, number][] = [[0, 1], ...(voice.detune ? [[voice.detune, 1] as [number, number]] : [])];
      if (note.freq < 220) partials.push([1200, 0.5]);
      const oscillators = partials.map(([cents, amount]) => {
        const osc = ctx.createOscillator();
        osc.type = voice.wave;
        osc.frequency.value = note.freq;
        osc.detune.value = cents;
        let node: AudioNode = osc;
        if (amount !== 1) {
          const g = ctx.createGain();
          g.gain.value = amount;
          osc.connect(g);
          node = g;
        }
        if (node === osc) osc.connect(env); else node.connect(env);
        osc.start(t0 + note.at);
        osc.stop(t0 + note.at + note.length + 0.05);
        return osc;
      });
      oscillators.at(-1)!.onended = () => env.disconnect();
    }
    setTimeout(() => { filter.disconnect(); master.disconnect(); }, 3500);
  } catch {
    // Audio is decoration only.
  }
}
