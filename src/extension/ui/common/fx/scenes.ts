import type {SkinId, ThemeSkin} from '../theme-skins.ts';
import {THEME_SKINS} from '../theme-skins.ts';
import type {Palette, SceneConfig, SceneLayer, Surface} from './types.ts';
import {rgba} from './util.ts';

/**
 * Per-theme scenes. Every visual is an original, procedural motif inspired by a mood (rain over a city,
 * candlelight, starfields, snow) — no logos, characters, screenshots or official artwork.
 *
 * Tuning rules: the player is the showcase (≈0.8–1); the side panel and Study Studio are reading
 * surfaces and stay at ≤0.4 so notes, transcripts and cards remain the focus.
 */
const I = (player: number, panel: number, study: number): Record<Surface, number> => ({player, panel, study});
const layer = (
  module: SceneLayer['module'],
  intensity: Record<Surface, number>,
  rest: Omit<SceneLayer, 'module' | 'intensity'> = {},
): SceneLayer => ({module, intensity, ...rest});
const glow = (hex: string, alpha: number, at: string, size = '60% 50%') =>
  `radial-gradient(ellipse ${size} at ${at}, ${rgba(hex, alpha)}, transparent 70%)`;
const still = (...parts: string[]) => parts.join(', ');

export const SCENES: Record<SkinId, SceneConfig> = {
  // ── Focus & Motivation: minimal ambient light, strongest readability ──────────────────────────
  'scholar-ascent': {
    layers: [
      layer('gradient-drift', I(0.8, 0.3, 0.35), {params: {alpha: 0.2, blobs: 3}, speed: 0.4}),
      layer('particles', I(0.6, 0.2, 0.25), {density: 0.3, speed: 0.4, params: {maxSize: 2.2, mix: 0.4}}),
    ],
    scrim: {vignette: 0.3, underText: 0.12},
    staticScene: still(glow('#f4d578', 0.12, '15% 0%'), glow('#6ee7b7', 0.1, '85% 100%')),
  },
  'sunrise-sprint': {
    layers: [
      layer('glow-pulse', I(0.9, 0.35, 0.4), {
        params: {x: 0.5, y: 1.05, radius: 0.7, period: 14, base: 0.22, amp: 0.12},
      }),
      layer('gradient-drift', I(0.6, 0.25, 0.3), {
        params: {alpha: 0.14, blobs: 2, color: 'secondary', color2: 'accent'},
        speed: 0.4,
      }),
    ],
    scrim: {vignette: 0.28, underText: 0.14},
    staticScene: still(glow('#ffca80', 0.2, '50% 110%', '90% 60%'), glow('#fda4af', 0.1, '80% 0%')),
  },
  'cosmic-desk': {
    layers: [
      layer('starfield', I(0.75, 0.3, 0.35), {density: 0.45, params: {drift: 0.008}}),
      layer('gradient-drift', I(0.6, 0.2, 0.25), {params: {alpha: 0.14, blobs: 2}, speed: 0.3}),
    ],
    scrim: {vignette: 0.3, underText: 0.12},
    staticScene: still(
      glow('#c4b5fd', 0.12, '20% 10%'),
      glow('#93c5fd', 0.1, '80% 90%'),
      'radial-gradient(circle at 30% 40%, rgba(248,250,252,.5) 0 1px, transparent 2px)',
      'radial-gradient(circle at 70% 25%, rgba(248,250,252,.4) 0 1px, transparent 2px)',
    ),
  },

  // ── Cinema & Fandom ───────────────────────────────────────────────────────────────────────────
  'gotham-noir': {
    layers: [
      layer('parallax-silhouette', I(0.9, 0.3, 0.35), {
        params: {kind: 'skyline', color: '#05070a', windows: 'accent', alpha: 0.7, scroll: 3},
      }),
      layer('searchlight', I(0.85, 0.25, 0.3), {params: {x: 0.74, sweep: 0.42, hz: 0.03, color: 'accent'}}),
      layer('rain', I(0.9, 0.3, 0.35), {density: 0.7, params: {angle: 0.2, alpha: 0.2}}),
      layer('lightning', I(0.8, 0, 0), {params: {minGap: 26, peak: 0.06}}),
    ],
    scrim: {vignette: 0.5, underText: 0.15},
    staticScene: still(
      'conic-gradient(from 170deg at 74% 105%, transparent 0deg, rgba(253,230,138,.09) 8deg, transparent 18deg)',
      glow('#94a3b8', 0.08, '50% 0%', '90% 40%'),
      'linear-gradient(to top, rgba(5,7,10,.7) 0 9%, transparent 22%)',
    ),
  },
  'web-verse': {
    layers: [
      layer('parallax-silhouette', I(0.85, 0.3, 0.3), {
        params: {kind: 'skyline', color: '#0b0c1a', windows: 'secondary', alpha: 0.65, scroll: 5},
      }),
      layer('web-lines', I(0.9, 0.35, 0.35), {params: {anchor: 'tr', alpha: 0.2}}),
      layer('gradient-drift', I(0.6, 0.2, 0.25), {params: {alpha: 0.14, blobs: 2}, speed: 0.5}),
    ],
    scrim: {vignette: 0.38, underText: 0.14},
    staticScene: still(
      'repeating-conic-gradient(from 90deg at 100% 0%, rgba(248,250,252,.06) 0 .4deg, transparent .4deg 9deg)',
      glow('#fda4af', 0.1, '10% 100%'),
      'linear-gradient(to top, rgba(11,12,26,.65) 0 12%, transparent 26%)',
    ),
  },
  'wizarding-hall': {
    layers: [
      layer('floating-lights', I(1, 0.35, 0.4), {density: 0.6, params: {color: 'accent'}}),
      layer('gradient-drift', I(0.6, 0.25, 0.3), {
        params: {alpha: 0.16, blobs: 3, color: 'accent', color2: '#7c2d12'},
        speed: 0.35,
      }),
      layer('particles', I(0.5, 0.15, 0.2), {density: 0.25, speed: 0.5, params: {maxSize: 1.8, mix: 0}}),
    ],
    scrim: {vignette: 0.45, underText: 0.14},
    staticScene: still(
      glow('#fcd38c', 0.16, '20% 15%', '30% 25%'),
      glow('#fcd38c', 0.14, '75% 25%', '28% 22%'),
      glow('#fca5a5', 0.06, '50% 100%', '90% 40%'),
    ),
  },
  'galactic-saber': {
    layers: [
      layer('starfield', I(1, 0.35, 0.4), {density: 0.8, params: {drift: 0.03}}),
      layer('hyperspace-streak', I(0.9, 0.3, 0.3)),
      layer('gradient-drift', I(0.5, 0.2, 0.2), {params: {alpha: 0.12, blobs: 2}, speed: 0.3}),
    ],
    scrim: {vignette: 0.35, underText: 0.12},
    staticScene: still(
      glow('#67e8f9', 0.1, '80% 10%'),
      glow('#86efac', 0.06, '10% 90%'),
      'radial-gradient(circle at 22% 30%, rgba(248,250,252,.55) 0 1px, transparent 2px)',
      'radial-gradient(circle at 64% 62%, rgba(248,250,252,.45) 0 1px, transparent 2px)',
      'radial-gradient(circle at 84% 44%, rgba(248,250,252,.4) 0 1px, transparent 2px)',
    ),
  },
  'winterfell-frost': {
    layers: [
      layer('snowfall', I(1, 0.35, 0.4), {density: 0.65}),
      layer('gradient-drift', I(0.8, 0.3, 0.3), {
        params: {alpha: 0.16, blobs: 4, band: 0.35, color: 'ink', color2: 'accent'},
        speed: 0.5,
      }),
    ],
    scrim: {vignette: 0.32, underText: 0.16},
    staticScene: still(
      glow('#bae6fd', 0.14, '50% 0%', '100% 45%'),
      'linear-gradient(to top, rgba(248,250,252,.07), transparent 35%)',
    ),
  },

  // ── Anime ─────────────────────────────────────────────────────────────────────────────────────
  'neon-edgerunner': {
    layers: [
      layer('rain', I(0.9, 0.3, 0.35), {density: 0.7, params: {mode: 'glass', color: 'accent'}}),
      layer('scanlines', I(0.7, 0.25, 0.25), {params: {period: 9}}),
      layer('gradient-drift', I(0.7, 0.25, 0.3), {params: {alpha: 0.18, blobs: 3}, speed: 0.6}),
    ],
    scrim: {vignette: 0.42, underText: 0.15},
    staticScene: still(
      glow('#f0abfc', 0.14, '15% 20%'),
      glow('#fef08a', 0.08, '85% 80%'),
      'repeating-linear-gradient(to bottom, rgba(0,0,0,.12) 0 1px, transparent 1px 4px)',
    ),
  },
  'nichirin-ember': {
    layers: [
      layer('embers', I(1, 0.35, 0.4), {density: 0.6}),
      layer('glow-pulse', I(0.8, 0.3, 0.3), {params: {x: 0.5, y: 1.1, radius: 0.6, period: 6, base: 0.16, amp: 0.1}}),
    ],
    scrim: {vignette: 0.42, underText: 0.15},
    staticScene: still(glow('#fdba74', 0.18, '50% 110%', '90% 50%'), glow('#fca5a5', 0.06, '20% 0%')),
  },
  'cursed-indigo': {
    layers: [
      layer('gradient-drift', I(0.9, 0.35, 0.35), {
        params: {alpha: 0.26, blobs: 5, color: '#312e81', color2: 'secondary'},
        speed: 0.35,
      }),
      layer('gradient-drift', I(0.6, 0.2, 0.25), {
        params: {alpha: 0.14, blobs: 2, color: 'accent', color2: '#6d28d9'},
        speed: 0.6,
      }),
      layer('particles', I(0.5, 0.15, 0.2), {density: 0.3, speed: 0.5, params: {color: 'secondary', maxSize: 2}}),
    ],
    scrim: {vignette: 0.42, underText: 0.15},
    staticScene: still(
      glow('#a5b4fc', 0.12, '20% 30%'),
      glow('#e9d5ff', 0.1, '80% 70%'),
      glow('#312e81', 0.3, '50% 50%', '80% 70%'),
    ),
  },
  'matcha-sanctuary': {
    layers: [
      layer('parallax-silhouette', I(0.8, 0.3, 0.3), {
        params: {kind: 'clouds', color: 'ink', layers: 2, scroll: 4, alpha: 0.5},
      }),
      layer('leaves', I(0.9, 0.3, 0.35), {density: 0.5, params: {color: 'accent', color2: '#65a30d'}}),
      layer('particles', I(0.6, 0.2, 0.25), {density: 0.35, speed: 0.4, params: {color: 'secondary', maxSize: 1.6}}),
    ],
    scrim: {vignette: 0.32, underText: 0.14},
    staticScene: still(
      glow('#bef264', 0.1, '20% 0%', '80% 40%'),
      glow('#fde68a', 0.08, '80% 100%'),
      glow('#f8fafc', 0.05, '30% 22%', '22% 8%'),
      glow('#f8fafc', 0.04, '72% 18%', '18% 6%'),
    ),
  },

  // ── Gaming ──────────────────────────────────────────────────────────────────────────────
  'dualsense-pulse': {
    layers: [
      layer('particles', I(0.9, 0.3, 0.35), {
        density: 0.35,
        speed: 0.5,
        params: {shape: 'geo', minSize: 4, maxSize: 9, minAlpha: 0.2, maxAlpha: 0.45, spin: 0.3, mix: 0.4},
      }),
      layer('glow-pulse', I(0.8, 0.3, 0.3), {params: {x: 0.5, y: 1.05, radius: 0.55, period: 5, base: 0.14, amp: 0.1}}),
      layer('gradient-drift', I(0.5, 0.2, 0.2), {params: {alpha: 0.12, blobs: 2}, speed: 0.4}),
    ],
    scrim: {vignette: 0.35, underText: 0.13},
    staticScene: still(glow('#93c5fd', 0.16, '50% 105%', '80% 45%'), glow('#e2e8f0', 0.05, '50% 0%')),
  },
  'erdtree-gold': {
    layers: [
      layer('glow-pulse', I(1, 0.35, 0.4), {params: {x: 0.5, y: -0.05, radius: 0.55, period: 10, base: 0.2, amp: 0.1}}),
      layer('particles', I(1, 0.35, 0.4), {
        density: 0.55,
        speed: 0.6,
        params: {fall: 18, maxSize: 2.4, mix: 0.2, twinkle: 0.25},
      }),
      layer('gradient-drift', I(0.5, 0.2, 0.2), {
        params: {alpha: 0.1, blobs: 2, color: 'secondary', color2: 'accent'},
        speed: 0.3,
      }),
    ],
    scrim: {vignette: 0.4, underText: 0.16},
    staticScene: still(glow('#fde68a', 0.22, '50% -5%', '70% 45%'), glow('#bef264', 0.06, '50% 100%')),
  },
  'leviathan-frost': {
    layers: [
      layer('gradient-drift', I(0.9, 0.35, 0.35), {
        params: {alpha: 0.2, blobs: 4, band: 0.45, color: 'ink', color2: 'accent'},
        speed: 0.4,
      }),
      layer('rune-shimmer', I(0.9, 0.3, 0.35), {params: {spacing: 52, period: 16}}),
      layer('snowfall', I(0.6, 0.2, 0.2), {density: 0.3, params: {maxSize: 1.8, wind: 6}}),
    ],
    scrim: {vignette: 0.38, underText: 0.16},
    staticScene: still(
      'linear-gradient(to top, rgba(165,243,252,.1), transparent 40%)',
      glow('#93c5fd', 0.1, '50% 0%', '100% 35%'),
    ),
  },
  'vice-horizon': {
    layers: [
      layer('neon-grid', I(0.9, 0.25, 0.3), {params: {horizon: 0.68, alpha: 0.3}}),
      layer('parallax-silhouette', I(0.9, 0.25, 0.3), {
        params: {kind: 'palms', color: '#12071a', layers: 2, ground: 0.98, scroll: 8, alpha: 0.85},
      }),
      layer('gradient-drift', I(0.6, 0.25, 0.25), {params: {alpha: 0.14, blobs: 2}, speed: 0.4}),
    ],
    scrim: {vignette: 0.4, underText: 0.18},
    staticScene: still(
      'linear-gradient(to bottom, rgba(249,168,212,0) 30%, rgba(249,168,212,.14) 62%, rgba(103,232,249,.08) 68%, transparent 69%)',
      'repeating-linear-gradient(to bottom, transparent 0 22px, rgba(103,232,249,.07) 22px 23px)',
      glow('#f9a8d4', 0.12, '50% 66%', '30% 18%'),
    ),
  },

  'sunset-heist': {
    layers: [
      layer('cinema-clips', I(0.95, 0.4, 0.4), {speed: 1, params: {shot: 9, radius: 12}}),
      layer('gradient-drift', I(0.8, 0.3, 0.3), {
        params: {alpha: 0.18, blobs: 3, color: 'accent', color2: '#f472b6'},
        speed: 0.35,
      }),
      layer('parallax-silhouette', I(0.8, 0.2, 0.25), {
        params: {
          kind: 'palms',
          color: '#0f0614',
          windows: '#ff7ab8',
          layers: 1,
          ground: 1.02,
          scroll: 5,
          alpha: 0.7,
          traffic: 2,
        },
      }),
      layer('glow-pulse', I(0.8, 0.3, 0.3), {
        params: {x: 0.5, y: 1.1, radius: 0.65, period: 12, base: 0.2, amp: 0.08, color: '#ff7ab8'},
      }),
    ],
    scrim: {vignette: 0.42, underText: 0.17},
    staticScene: still(
      'linear-gradient(to top, rgba(255,122,184,.16), rgba(255,179,138,.08) 30%, transparent 55%)',
      glow('#ffb38a', 0.14, '50% 105%', '70% 35%'),
      glow('#7dd3fc', 0.06, '85% 0%', '40% 30%'),
    ),
    transition: 'sunset-sweep',
  },

  // ── Music & Audiophile ────────────────────────────────────────────────────────────────────────
  'dark-prism': {
    layers: [
      layer('spectrum-beam', I(0.85, 0.25, 0.3), {speed: 0.8}),
      layer('starfield', I(0.5, 0.2, 0.2), {density: 0.3, params: {drift: 0.006}}),
    ],
    scrim: {vignette: 0.4, underText: 0.18},
    staticScene: still(
      'conic-gradient(from 118deg at 38% 34%, transparent 0deg, rgba(252,165,165,.08) 2deg, rgba(253,230,138,.08) 6deg, rgba(134,239,172,.08) 10deg, rgba(103,232,249,.08) 14deg, rgba(196,181,253,.08) 18deg, transparent 22deg)',
      'linear-gradient(150deg, transparent 0 2%, rgba(255,255,255,.05) 3% 5%, transparent 6%)',
    ),
  },
  'heavy-chrome': {
    layers: [
      layer('eq-bars', I(0.9, 0.3, 0.3), {params: {bars: 32, height: 0.14, alpha: 0.24}}),
      layer('gradient-drift', I(0.6, 0.2, 0.25), {
        params: {alpha: 0.1, blobs: 2, color: 'accent', color2: 'secondary'},
        speed: 0.3,
      }),
    ],
    scrim: {vignette: 0.42, underText: 0.14},
    staticScene: still(
      'repeating-linear-gradient(90deg, rgba(226,232,240,.025) 0 1px, transparent 1px 3px)',
      glow('#e2e8f0', 0.07, '30% 0%', '70% 40%'),
      glow('#fca5a5', 0.05, '90% 100%'),
    ),
  },
  'midnight-lofi': {
    layers: [
      layer('floating-lights', I(0.9, 0.3, 0.35), {
        density: 0.5,
        speed: 0.4,
        params: {shape: 'bokeh', color: 'accent', color2: 'secondary', mix: 0.5, maxSize: 8, fall: 3},
      }),
      layer('rain', I(0.8, 0.3, 0.3), {density: 0.6, speed: 0.6, params: {mode: 'glass', color: 'ink'}}),
      layer('glow-pulse', I(0.8, 0.3, 0.35), {
        params: {x: 0.92, y: 0.95, radius: 0.35, period: 16, base: 0.18, amp: 0.06, color: '#fdba74'},
      }),
    ],
    scrim: {vignette: 0.4, underText: 0.14},
    staticScene: still(
      glow('#fdba74', 0.14, '92% 95%', '40% 35%'),
      glow('#c4b5fd', 0.1, '20% 20%', '20% 15%'),
      glow('#f9a8d4', 0.08, '60% 35%', '15% 12%'),
    ),
  },
};

export function paletteFor(skin: ThemeSkin): Palette {
  return {accent: skin.accent, secondary: skin.secondary, canvas: skin.canvas, surface: skin.surface, ink: skin.ink};
}

export function sceneFor(id: unknown): SceneConfig | null {
  const skin = THEME_SKINS.find(item => item.id === id);
  return skin ? SCENES[skin.id] : null;
}
