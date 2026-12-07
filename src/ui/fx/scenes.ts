import type {SkinId, ThemeSkin} from '../theme-skins.ts';
import {getThemeSkin} from '../theme-skins.ts';
import type {Palette, SceneConfig} from './types.ts';
import {rgba} from './util.ts';

/** Per-theme scenes. Story 7 fills this in; themes without an entry use the generic ambient scene below. */
export const SCENES: Partial<Record<SkinId, SceneConfig>> = {};

export function paletteFor(skin: ThemeSkin): Palette {
  return {accent: skin.accent, secondary: skin.secondary, canvas: skin.canvas, surface: skin.surface, ink: skin.ink};
}

/** Soft two-tone light in the corners: the still scene for reduced motion and the base under the canvas. */
export function defaultStaticScene(skin: ThemeSkin) {
  return `radial-gradient(ellipse 70% 55% at 12% 0%, ${rgba(skin.accent, 0.16)}, transparent 70%), `
    + `radial-gradient(ellipse 60% 50% at 92% 100%, ${rgba(skin.secondary, 0.12)}, transparent 70%)`;
}

export function defaultScene(skin: ThemeSkin): SceneConfig {
  return {
    layers: [
      {module: 'gradient-drift', params: {alpha: 0.18, blobs: 3}, speed: 0.6, intensity: {player: 0.9, panel: 0.35, study: 0.4}},
      {module: 'particles', density: 0.5, speed: 0.7, intensity: {player: 0.8, panel: 0.3, study: 0.35}},
    ],
    scrim: {vignette: 0.35, underText: 0.15},
    staticScene: defaultStaticScene(skin),
  };
}

export function sceneFor(id: unknown): SceneConfig | null {
  const skin = getThemeSkin(id);
  if (!skin) return null;
  return SCENES[skin.id] ?? defaultScene(skin);
}
