import type {Note, Voice} from './types.ts';

/**
 * The only file that touches Web Audio. It renders notes with a voice at a gain and knows nothing about
 * cues, settings or themes. The AudioContext is created lazily on the first sound, so pages that never
 * play one pay nothing. Everything is synthesized: no audio files, nothing copyrighted.
 */
let context: AudioContext | null = null;
let output: AudioNode | null = null;

function audioContext() {
  const Ctor = globalThis.AudioContext ?? (globalThis as {webkitAudioContext?: typeof AudioContext}).webkitAudioContext;
  if (!Ctor) return null;
  context ??= new Ctor();
  if (context.state === 'suspended') void context.resume();
  return context;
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

/** Plays notes now. Never throws: audio is decoration only. */
export function renderNotes(voice: Voice, notes: readonly Note[], gain: number) {
  if (gain <= 0 || !notes.length) return;
  try {
    const ctx = audioContext();
    if (!ctx) return;
    const master = ctx.createGain();
    master.gain.value = gain;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = voice.cutoff;
    filter.connect(master).connect(destination(ctx));
    const t0 = ctx.currentTime + 0.01;
    for (const note of notes) {
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t0 + note.at);
      env.gain.exponentialRampToValueAtTime(note.gain ?? 1, t0 + note.at + 0.012);
      env.gain.exponentialRampToValueAtTime(0.0001, t0 + note.at + note.length);
      env.connect(filter);
      // Partials: the note, an optional detuned copy for warmth, and for low notes an octave so laptop
      // speakers still carry them.
      const partials: [cents: number, level: number][] = [[0, 1]];
      if (voice.detune) partials.push([voice.detune, 1]);
      if (note.freq < 220) partials.push([1200, 0.5]);
      const oscillators = partials.map(([cents, level]) => {
        const osc = ctx.createOscillator();
        osc.type = voice.wave;
        osc.frequency.value = note.freq;
        osc.detune.value = cents;
        if (level === 1) osc.connect(env);
        else {
          const partialGain = ctx.createGain();
          partialGain.gain.value = level;
          osc.connect(partialGain).connect(env);
        }
        osc.start(t0 + note.at);
        osc.stop(t0 + note.at + note.length + 0.05);
        return osc;
      });
      oscillators.at(-1)!.onended = () => env.disconnect();
    }
    const end = Math.max(...notes.map(n => n.at + n.length));
    setTimeout(
      () => {
        filter.disconnect();
        master.disconnect();
      },
      (end + 0.5) * 1000,
    );
  } catch {
    // Audio is decoration only.
  }
}
