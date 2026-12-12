import {MODULE_IDS, SURFACES} from './types.ts';
import type {SceneConfig} from './types.ts';

/** Reading surfaces keep ambient layers dim so notes, transcripts and cards stay the focus. */
export const READING_SURFACE_MAX = 0.5;
export const MAX_LAYERS = 4;

const inUnit = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1;

/** Returns a list of problems; an empty list means the scene is safe to render. */
export function validateScene(scene: SceneConfig): string[] {
  const errors: string[] = [];
  if (!Array.isArray(scene.layers) || scene.layers.length === 0) errors.push('scene needs at least one layer');
  if (scene.layers.length > MAX_LAYERS) errors.push(`at most ${MAX_LAYERS} layers (frame budget)`);
  scene.layers.forEach((layer, i) => {
    const at = `layer ${i} (${layer.module})`;
    if (!(MODULE_IDS as readonly string[]).includes(layer.module)) errors.push(`${at}: unknown module`);
    if (layer.density !== undefined && !inUnit(layer.density)) errors.push(`${at}: density must be 0..1`);
    if (layer.speed !== undefined && !(layer.speed >= 0.1 && layer.speed <= 3))
      errors.push(`${at}: speed must be 0.1..3`);
    for (const surface of SURFACES) {
      const value = layer.intensity?.[surface];
      if (!inUnit(value)) errors.push(`${at}: ${surface} intensity must be 0..1`);
      else if (surface !== 'player' && value > READING_SURFACE_MAX)
        errors.push(`${at}: ${surface} intensity exceeds ${READING_SURFACE_MAX}`);
    }
    for (const [key, value] of Object.entries(layer.params ?? {})) {
      if (typeof value === 'string' && /url\(|https?:|\/\//i.test(value))
        errors.push(`${at}: param ${key} must not reference external assets`);
    }
  });
  if (!inUnit(scene.scrim?.vignette) || !inUnit(scene.scrim?.underText)) errors.push('scrim values must be 0..1');
  if (typeof scene.staticScene !== 'string' || !scene.staticScene.trim())
    errors.push('staticScene is required for reduced motion');
  else if (/url\(|https?:|image-set|@import/i.test(scene.staticScene))
    errors.push('staticScene must be gradients only (no assets)');
  return errors;
}
