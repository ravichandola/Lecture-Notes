import type {Note, SoundCue, SoundPack} from './types.ts';
import {VOICES} from './voices.ts';

/**
 * Composition: which notes each cue plays in a pack. Pure, so it is unit-tested without audio. Each cue has
 * its own shape so moments are told apart by ear in every pack: a tick, a two-note coin, an arpeggio, a
 * fanfare that lands on a chord, and a slower climb to a held chord for finishing a lecture.
 */
export function cueNotes(pack: SoundPack, cue: SoundCue): Note[] {
  const voice = VOICES[pack];
  const [, second, third] = voice.notes;
  const base = voice.base;
  switch (cue) {
    case 'click':
      return [{freq: base * 2, at: 0, length: 0.05}];
    case 'error':
      return [
        {freq: base, at: 0, length: 0.18},
        {freq: base * 0.84, at: 0.14, length: 0.26},
      ];
    case 'xp': {
      const coin = base < 300 ? base * 4 : base * 2;
      return [
        {freq: coin, at: 0, length: 0.08, gain: 0.7},
        {freq: coin * third, at: 0.07, length: Math.max(0.25, voice.decay * 0.45)},
      ];
    }
    case 'milestone': {
      const step = Math.min(0.12, voice.decay / 3);
      return voice.notes.map((ratio, i) => ({freq: base * ratio, at: i * step, length: voice.decay}));
    }
    case 'reward': {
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
    case 'complete': {
      const slow = 0.15;
      const hold = Math.max(1.1, voice.decay * 1.5);
      return [
        ...[1, second, third, 2].map((ratio, i) => ({freq: base * ratio, at: i * slow, length: 0.32, gain: 0.85})),
        {freq: base, at: 4 * slow, length: hold, gain: 0.6},
        {freq: base * third, at: 4 * slow, length: hold, gain: 0.5},
        {freq: base * 2, at: 4 * slow, length: hold},
      ];
    }
  }
}
