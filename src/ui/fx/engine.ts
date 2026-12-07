import {MODULES} from './modules/index.ts';
import type {FxInstance, FxLevel, ModuleContext, Palette, SceneConfig, Surface} from './types.ts';
import {clamp, rng} from './util.ts';

/** Low trades smoothness for cost; Full is capped too so high-DPI screens never quadruple the fill work. */
export const LEVEL_PROFILE = {
  low: {fps: 30, dprCap: 1, density: 0.5},
  full: {fps: 60, dprCap: 1.5, density: 1},
} as const;
export const CROSSFADE_MS = 600;
/** Frames slower than this (≈36 fps) count as poor; three seconds of poor frames at Full drops to Low. */
export const POOR_FRAME_MS = 28;
export const POOR_WINDOW_MS = 3000;

type Canvas2D = {width: number; height: number; getContext(type: '2d'): CanvasRenderingContext2D | null};

export interface EngineHost {
  canvas: Canvas2D;
  surface: Surface;
  raf?: (cb: (time: number) => void) => number;
  caf?: (id: number) => void;
  dpr?: () => number;
  size?: () => {width: number; height: number};
  sprite?: ModuleContext['sprite'];
  onDegrade?: () => void;
}

interface LiveLayer {instance: FxInstance; ctx: ModuleContext; intensity: number; alpha: number; target: number}

function offscreenSprite(width: number, height: number, paint: (g: CanvasRenderingContext2D) => void) {
  if (typeof OffscreenCanvas === 'undefined') return null;
  const canvas = new OffscreenCanvas(Math.max(1, Math.ceil(width)), Math.max(1, Math.ceil(height)));
  const g = canvas.getContext('2d');
  if (!g) return null;
  paint(g as unknown as CanvasRenderingContext2D);
  return canvas;
}

function seed(text: string) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

/**
 * One animation loop per surface. Effect modules are composed from a scene config; the loop only runs while
 * there is something to draw and no pause reason (hidden tab, idle reader, fullscreen video) is active.
 */
export class ThemeFxEngine {
  #host: EngineHost;
  #g: CanvasRenderingContext2D | null;
  #raf: (cb: (time: number) => void) => number;
  #caf: (id: number) => void;
  #level: FxLevel = 'low';
  #scene: SceneConfig | null = null;
  #palette: Palette | null = null;
  #layers: LiveLayer[] = [];
  #pauses = new Set<string>();
  #rafId = 0;
  #last = 0;
  #clock = 0;
  #poorMs = 0;
  #degraded = false;
  #destroyed = false;
  #width = 0;
  #height = 0;
  #dpr = 1;
  #pointer = {x: 0, y: 0, active: false};
  #state = {playing: false};
  /** Frames actually drawn — read by tests and the E2E harness. */
  frames = 0;

  constructor(host: EngineHost) {
    this.#host = host;
    this.#g = host.canvas.getContext('2d');
    this.#raf = host.raf ?? (cb => globalThis.requestAnimationFrame(cb));
    this.#caf = host.caf ?? (id => globalThis.cancelAnimationFrame(id));
    this.resize();
  }

  get running() { return this.#rafId !== 0; }
  get level() { return this.#level; }
  get pauseReasons() { return [...this.#pauses]; }
  get layerCount() { return this.#layers.length; }
  get canvasSize() { return {width: this.#host.canvas.width, height: this.#host.canvas.height, dpr: this.#dpr}; }

  setLevel(level: FxLevel) {
    if (level === this.#level) return;
    this.#level = level;
    this.#degraded = level === 'low' ? this.#degraded : false;
    this.#poorMs = 0;
    this.resize();
    // Density changes need fresh instances; swap without a fade so the change feels immediate.
    if (this.#scene && this.#palette) {
      this.#layers = this.#instantiate(this.#scene, this.#palette, 1);
    }
    this.#sync();
  }

  setScene(scene: SceneConfig | null, palette: Palette | null, {crossfade = true} = {}) {
    const hadScene = this.#layers.some(layer => layer.target > 0);
    if (crossfade) for (const layer of this.#layers) layer.target = 0;
    else this.#layers = [];
    this.#scene = scene;
    this.#palette = palette;
    if (scene && palette) {
      const fresh = this.#instantiate(scene, palette, crossfade ? 0 : 1);
      this.#layers.push(...fresh);
      if (hadScene) for (const layer of fresh) layer.instance.trigger?.('scene-enter');
    }
    this.#sync();
  }

  trigger(name: string) {
    for (const layer of this.#layers) if (layer.target > 0) layer.instance.trigger?.(name);
  }

  pause(reason: string) { this.#pauses.add(reason); this.#sync(); }
  resume(reason: string) { this.#pauses.delete(reason); this.#sync(); }

  setPointer(x: number, y: number, active = true) {
    this.#pointer.x = x;
    this.#pointer.y = y;
    this.#pointer.active = active;
  }
  setPlaying(playing: boolean) { this.#state.playing = playing; }

  resize() {
    const size = this.#host.size?.() ?? {width: globalThis.innerWidth ?? 0, height: globalThis.innerHeight ?? 0};
    this.#width = Math.max(1, Math.round(size.width));
    this.#height = Math.max(1, Math.round(size.height));
    this.#dpr = clamp(this.#host.dpr?.() ?? globalThis.devicePixelRatio ?? 1, 1, LEVEL_PROFILE[this.#level].dprCap);
    this.#host.canvas.width = Math.round(this.#width * this.#dpr);
    this.#host.canvas.height = Math.round(this.#height * this.#dpr);
    for (const layer of this.#layers) {
      layer.ctx.width = this.#width;
      layer.ctx.height = this.#height;
      layer.instance.resize?.();
    }
  }

  destroy() {
    this.#destroyed = true;
    this.#layers = [];
    this.#sync();
  }

  /** Advances one animation frame at `time` (ms). The rAF loop calls this; tests may call it directly. */
  step(time: number) {
    const interval = 1000 / LEVEL_PROFILE[this.#level].fps;
    if (this.#last) {
      const elapsed = time - this.#last;
      // Throttle to the level's frame rate; the 1.5 ms tolerance absorbs vsync jitter.
      if (elapsed < interval - 1.5) return false;
      this.#watch(elapsed);
    }
    const dt = this.#last ? Math.min(time - this.#last, 100) / 1000 : interval / 1000;
    this.#last = time;
    this.#clock += dt;
    this.#draw(dt);
    return true;
  }

  #frame = (time: number) => {
    this.#rafId = 0;
    if (!this.#shouldRun()) return;
    this.#rafId = this.#raf(this.#frame);
    this.step(time);
    if (!this.#layers.length) this.#sync();
  };

  #draw(dt: number) {
    const g = this.#g;
    const fade = (dt * 1000) / CROSSFADE_MS;
    for (const layer of this.#layers) {
      layer.alpha += clamp(layer.target - layer.alpha, -fade, fade);
      layer.instance.update(dt, this.#clock);
    }
    this.#layers = this.#layers.filter(layer => layer.target > 0 || layer.alpha > 0);
    if (!g) return;
    g.setTransform(this.#dpr, 0, 0, this.#dpr, 0, 0);
    g.clearRect(0, 0, this.#width, this.#height);
    for (const layer of this.#layers) {
      const alpha = layer.alpha * layer.intensity;
      if (alpha <= 0.001) continue;
      g.save();
      layer.instance.draw(g, alpha);
      g.restore();
    }
    this.frames++;
  }

  #watch(elapsed: number) {
    if (this.#level !== 'full' || this.#degraded || elapsed > 250) return;
    if (elapsed > POOR_FRAME_MS) this.#poorMs += elapsed;
    else this.#poorMs = Math.max(0, this.#poorMs - elapsed * 2);
    if (this.#poorMs >= POOR_WINDOW_MS) {
      this.#degraded = true;
      this.#poorMs = 0;
      this.#host.onDegrade?.();
    }
  }

  #instantiate(scene: SceneConfig, palette: Palette, alpha: number): LiveLayer[] {
    const profile = LEVEL_PROFILE[this.#level];
    const live: LiveLayer[] = [];
    scene.layers.forEach((layer, index) => {
      const intensity = clamp(layer.intensity[this.#host.surface] ?? 0);
      if (intensity <= 0) return;
      const ctx: ModuleContext = {
        width: this.#width, height: this.#height,
        density: clamp(layer.density ?? 0.6) * profile.density,
        speed: clamp(layer.speed ?? 1, 0.1, 3),
        palette, params: layer.params ?? {},
        rand: rng(seed(layer.module) + index),
        pointer: this.#pointer, state: this.#state,
        sprite: this.#host.sprite ?? offscreenSprite,
      };
      live.push({instance: MODULES[layer.module](ctx), ctx, intensity, alpha, target: 1});
    });
    return live;
  }

  #shouldRun() { return !this.#destroyed && this.#layers.length > 0 && this.#pauses.size === 0; }

  #sync() {
    const run = this.#shouldRun();
    if (run && !this.#rafId) {
      // Restart timing so a resume never produces one giant catch-up step.
      this.#last = 0;
      this.#rafId = this.#raf(this.#frame);
    } else if (!run && this.#rafId) {
      this.#caf(this.#rafId);
      this.#rafId = 0;
    }
  }
}
