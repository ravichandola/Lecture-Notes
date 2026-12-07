import type {SoundPack} from './moments-config.ts';

/**
 * Synthesized UI sounds (Web Audio only — no audio files, nothing copyrighted). Off by default; the
 * AudioContext is created lazily on the first sound so pages that never play one pay nothing.
 */
export type SoundCue = 'click' | 'milestone' | 'complete' | 'error';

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

/** The notes (Hz, start offset s, length s) a cue plays: pure so it can be tested without audio. */
export function cueNotes(pack: SoundPack, cue: SoundCue): {freq: number; at: number; length: number}[] {
  const voice = VOICES[pack];
  const step = Math.min(0.12, voice.decay / 3);
  if (cue === 'click') return [{freq: voice.base * 2, at: 0, length: 0.05}];
  if (cue === 'error') return [{freq: voice.base, at: 0, length: 0.18}, {freq: voice.base * 0.84, at: 0.14, length: 0.26}];
  const notes = cue === 'complete' ? [...voice.notes, 2] : voice.notes;
  return notes.map((ratio, i) => ({freq: voice.base * ratio, at: i * step, length: voice.decay}));
}

let context: AudioContext | null = null;
const settings = {enabled: false, volume: 0.5};
let lastClick = 0;

export function configureSounds(next: {enabled: boolean; volume: number}) {
  settings.enabled = next.enabled;
  settings.volume = Math.max(0, Math.min(1, next.volume));
}

export function playSound(pack: SoundPack, cue: SoundCue, {force = false} = {}) {
  if ((!settings.enabled && !force) || settings.volume <= 0) return;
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
    const voice = VOICES[pack];
    const master = ctx.createGain();
    // Quiet by design: UI sounds sit well under lecture audio.
    master.gain.value = settings.volume * (cue === 'click' ? 0.05 : 0.12);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = voice.cutoff;
    filter.connect(master).connect(ctx.destination);
    const t0 = ctx.currentTime + 0.01;
    for (const note of cueNotes(pack, cue)) {
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t0 + note.at);
      env.gain.exponentialRampToValueAtTime(1, t0 + note.at + 0.012);
      env.gain.exponentialRampToValueAtTime(0.0001, t0 + note.at + note.length);
      env.connect(filter);
      const oscillators = [0, ...(voice.detune ? [voice.detune] : [])].map(cents => {
        const osc = ctx.createOscillator();
        osc.type = voice.wave;
        osc.frequency.value = note.freq;
        osc.detune.value = cents;
        osc.connect(env);
        osc.start(t0 + note.at);
        osc.stop(t0 + note.at + note.length + 0.05);
        return osc;
      });
      oscillators.at(-1)!.onended = () => env.disconnect();
    }
    setTimeout(() => { filter.disconnect(); master.disconnect(); }, 2500);
  } catch {
    // Audio is decoration only.
  }
}
