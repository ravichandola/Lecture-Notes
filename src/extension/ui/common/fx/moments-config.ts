import type {SkinId} from '../theme-skins.ts';
import type {SoundPack} from '../../audio/index.ts';

export type {SoundPack};

/**
 * Per-theme "moments": the one-shot feedback layer on top of the ambient scene — click bursts, milestone
 * celebrations, end-screen copy and the synthesized sound pack. Like the scenes, everything is an original
 * procedural motif (rings, rays, shards, leaves); the copy is original wording, never quotes.
 */

/** Particle shapes drawn with CSS only. */
export type BurstShape = 'dot' | 'glow' | 'ray' | 'shard' | 'flake' | 'leaf' | 'ring' | 'diamond' | 'bokeh';
/** How particles leave the origin. */
export type BurstMotion = 'radial' | 'rise' | 'fall' | 'sweep' | 'expand';
export interface BurstStyle {
  shape: BurstShape;
  motion: BurstMotion;
  /** Particles at Full; Low uses ~60%. */
  count: number;
  /** Travel distance in px. */
  spread: number;
  /** Colors: theme tokens or hex. 'spectrum' cycles a rainbow. */
  colors: readonly string[];
}
/** Click feedback. CSS-only styles have no particles. */
export type PressStyle = 'soft' | 'ripple' | 'spark' | 'weighty' | 'glitch' | 'pulse' | 'shimmer';

export interface ThemeMoments {
  press: PressStyle;
  burst: BurstStyle;
  /** End screen: small eyebrow, headline and the milestone toast flavor at 100%. */
  end: {eyebrow: string; title: string};
  sound: SoundPack;
}

const A = 'var(--skin-accent, var(--purple))';
const S = 'var(--skin-secondary, var(--purple-hover))';
const INK = 'var(--ink)';
const burst = (
  shape: BurstShape,
  motion: BurstMotion,
  count: number,
  spread: number,
  ...colors: string[]
): BurstStyle => ({shape, motion, count, spread, colors: colors.length ? colors : [A, S]});

export const MOMENTS: Record<SkinId, ThemeMoments> = {
  'scholar-ascent': {
    press: 'soft',
    burst: burst('glow', 'rise', 12, 70),
    sound: 'bell',
    end: {eyebrow: 'Session complete', title: 'Another chapter in the bank'},
  },
  'sunrise-sprint': {
    press: 'soft',
    burst: burst('ray', 'radial', 12, 80),
    sound: 'bright',
    end: {eyebrow: 'Finish line', title: 'Strong finish. Keep the momentum'},
  },
  'cosmic-desk': {
    press: 'soft',
    burst: burst('diamond', 'radial', 12, 80, INK, A),
    sound: 'glass',
    end: {eyebrow: 'Orbit complete', title: 'Quiet focus, well spent'},
  },
  'gotham-noir': {
    press: 'weighty',
    burst: burst('ring', 'expand', 3, 90, A, '#94a3b8'),
    sound: 'noir',
    end: {eyebrow: 'Case closed', title: 'Every clue noted. Review the file'},
  },
  'web-verse': {
    press: 'ripple',
    burst: burst('ray', 'radial', 10, 110, INK, A),
    sound: 'pluck',
    end: {eyebrow: 'Swing complete', title: 'You covered the whole city'},
  },
  'wizarding-hall': {
    press: 'shimmer',
    burst: burst('glow', 'rise', 16, 80, A, '#fff7d6'),
    sound: 'bell',
    end: {eyebrow: 'Lesson learned', title: 'Your scroll of notes is ready'},
  },
  'galactic-saber': {
    press: 'pulse',
    burst: burst('ray', 'sweep', 7, 140, A, INK),
    sound: 'hum',
    end: {eyebrow: 'Mission complete', title: 'Knowledge charged to full power'},
  },
  'winterfell-frost': {
    press: 'shimmer',
    burst: burst('shard', 'radial', 12, 80, INK, A),
    sound: 'crystal',
    end: {eyebrow: 'Winter watch complete', title: 'Lessons sealed in ice'},
  },
  'neon-edgerunner': {
    press: 'glitch',
    burst: burst('ray', 'radial', 12, 100, A, S),
    sound: 'synth',
    end: {eyebrow: 'Run complete', title: 'Data downloaded. Jack into review'},
  },
  'nichirin-ember': {
    press: 'spark',
    burst: burst('dot', 'rise', 18, 90, A, S, '#fde68a'),
    sound: 'taiko',
    end: {eyebrow: 'Training complete', title: 'Your focus burned bright'},
  },
  'cursed-indigo': {
    press: 'pulse',
    burst: burst('ring', 'expand', 3, 100, A, S),
    sound: 'rune',
    end: {eyebrow: 'Surge complete', title: 'Energy channelled into notes'},
  },
  'matcha-sanctuary': {
    press: 'soft',
    burst: burst('leaf', 'fall', 10, 80, A, S),
    sound: 'koto',
    end: {eyebrow: 'A calm finish', title: 'Steep your notes a moment'},
  },
  'dualsense-pulse': {
    press: 'ripple',
    burst: burst('ring', 'expand', 3, 90, A, S),
    sound: 'blip',
    end: {eyebrow: 'Level cleared', title: 'Lecture complete. Ready for the next stage'},
  },
  'erdtree-gold': {
    press: 'shimmer',
    burst: burst('glow', 'rise', 16, 100, A, '#fff2b3'),
    sound: 'grace',
    end: {eyebrow: 'Golden hour', title: 'Take a breather, then review your notes'},
  },
  'leviathan-frost': {
    press: 'weighty',
    burst: burst('diamond', 'radial', 10, 90, A, INK),
    sound: 'rune',
    end: {eyebrow: 'Saga complete', title: 'Every rune recorded'},
  },
  'vice-horizon': {
    press: 'glitch',
    burst: burst('ray', 'radial', 12, 100, A, S),
    sound: 'synth',
    end: {eyebrow: 'Sunset reached', title: 'Cruise back through your notes'},
  },
  'sunset-heist': {
    press: 'glitch',
    burst: burst('ray', 'sweep', 14, 120, A, S),
    sound: 'synth',
    end: {eyebrow: 'Drive complete', title: 'Clean getaway: every note secured'},
  },
  'dark-prism': {
    press: 'shimmer',
    burst: burst('ray', 'radial', 14, 100, 'spectrum'),
    sound: 'glass',
    end: {eyebrow: 'Full spectrum', title: 'Every idea refracted into notes'},
  },
  'heavy-chrome': {
    press: 'spark',
    burst: burst('dot', 'radial', 18, 90, A, '#e2e8f0'),
    sound: 'metal',
    end: {eyebrow: 'Encore', title: 'Final track played. Review the setlist'},
  },
  'midnight-lofi': {
    press: 'soft',
    burst: burst('bokeh', 'rise', 8, 70, A, S),
    sound: 'lofi',
    end: {eyebrow: 'Side B finished', title: 'Slow down and replay the best bits'},
  },
};

export const DEFAULT_MOMENTS: ThemeMoments = {
  press: 'soft',
  burst: burst('glow', 'radial', 12, 80),
  sound: 'bell',
  end: {eyebrow: 'Lecture complete', title: 'Watch another or replay'},
};

export function momentsFor(skin: string | undefined | null): ThemeMoments {
  return (skin && (MOMENTS as Record<string, ThemeMoments>)[skin]) || DEFAULT_MOMENTS;
}

export const MILESTONE_LABELS: Record<number, string> = {
  25: 'A quarter of the way',
  50: 'Halfway there',
  75: 'Three quarters done',
  100: 'Lecture complete',
};
