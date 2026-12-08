import type {FxModule, ModuleId} from '../types.ts';
import {cinemaClips} from './cinema.ts';
import {embers, floatingLights, leaves, particles, snowfall} from './drifters.ts';
import {gradientDrift, glowPulse, scanlines, spectrumBeam} from './glow.ts';
import {hyperspaceStreak, lightning, rain, searchlight, starfield} from './sky.ts';
import {eqBars, neonGrid, parallaxSilhouette, runeShimmer, webLines} from './structures.ts';

/** Every reusable effect, keyed by the id scene configs reference. Themes compose these; none is theme-specific. */
export const MODULES: Record<ModuleId, FxModule> = {
  'particles': particles,
  'snowfall': snowfall,
  'embers': embers,
  'leaves': leaves,
  'floating-lights': floatingLights,
  'rain': rain,
  'starfield': starfield,
  'hyperspace-streak': hyperspaceStreak,
  'lightning': lightning,
  'searchlight': searchlight,
  'gradient-drift': gradientDrift,
  'glow-pulse': glowPulse,
  'spectrum-beam': spectrumBeam,
  'scanlines': scanlines,
  'parallax-silhouette': parallaxSilhouette,
  'web-lines': webLines,
  'neon-grid': neonGrid,
  'eq-bars': eqBars,
  'rune-shimmer': runeShimmer,
  'cinema-clips': cinemaClips,
};
