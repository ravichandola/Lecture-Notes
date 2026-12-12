/** Shared ThemeFX types. Kept free of runtime code so reading surfaces can import it without the engine chunk. */
export type FxLevel = 'low' | 'full';
export type FxMode = 'off' | FxLevel;
export type Surface = 'player' | 'panel' | 'study';
export const SURFACES: readonly Surface[] = ['player', 'panel', 'study'];

export const MODULE_IDS = [
  'particles',
  'snowfall',
  'embers',
  'leaves',
  'floating-lights',
  'rain',
  'starfield',
  'hyperspace-streak',
  'lightning',
  'searchlight',
  'gradient-drift',
  'glow-pulse',
  'spectrum-beam',
  'scanlines',
  'parallax-silhouette',
  'web-lines',
  'neon-grid',
  'eq-bars',
  'rune-shimmer',
  'cinema-clips',
] as const;
export type ModuleId = (typeof MODULE_IDS)[number];

export interface Palette {
  accent: string;
  secondary: string;
  canvas: string;
  surface: string;
  ink: string;
}
export type Params = Record<string, number | string | boolean>;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}
/** Empty areas of the page (CSS px), refreshed by the host as the layout changes; `version` bumps on each change. */
export interface FreeSpace {
  tiles: Rect[];
  version: number;
}

export interface ModuleContext {
  width: number;
  height: number;
  /** Effective density: scene layer density × level multiplier. */
  density: number;
  /** Speed multiplier from the scene layer. */
  speed: number;
  palette: Palette;
  params: Params;
  rand: () => number;
  pointer: {x: number; y: number; active: boolean};
  state: {playing: boolean};
  /** Pre-renders a reusable bitmap; null where no canvas is available (tests). */
  sprite: (width: number, height: number, paint: (g: CanvasRenderingContext2D) => void) => CanvasImageSource | null;
  /** Free page areas for modules that place content where nothing else is (only tracked when a scene needs it). */
  space?: FreeSpace;
}

export interface FxInstance {
  resize?(): void;
  update(dt: number, t: number): void;
  draw(g: CanvasRenderingContext2D, alpha: number): void;
  trigger?(name: string): void;
}
export type FxModule = (ctx: ModuleContext) => FxInstance;

export interface SceneLayer {
  module: ModuleId;
  params?: Params;
  /** 0..1 — how many elements, before the Low/Full multiplier. */
  density?: number;
  /** Relative animation speed, 0.1..3. */
  speed?: number;
  /** Per-surface opacity, 0..1. Reading surfaces (panel, study) are capped at 0.5. */
  intensity: Record<Surface, number>;
}

export interface SceneConfig {
  layers: SceneLayer[];
  /** Darkening applied above the scene and below content. */
  scrim: {vignette: number; underText: number};
  /** CSS background used as the base backdrop and as the reduced-motion still scene. Gradients only. */
  staticScene: string;
  /** Optional full-page cinematic sweep played on theme enter, lecture start and tab changes. */
  transition?: 'sunset-sweep';
}
