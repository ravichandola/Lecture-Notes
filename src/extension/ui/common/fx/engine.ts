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
/**
 * Large, blurry, slow layers are pixel-fill bound (dozens of ms per frame on software-rasterised canvases).
 * They render into an off-DOM buffer at 1/8 resolution, at most 15 times a second, and are composited with
 * one upscaled copy beneath the detailed layers. The result is visually identical and ~20× cheaper.
 */
export const SOFT_MODULES: ReadonlySet<string> = new Set(['gradient-drift', 'glow-pulse']);
export const SOFT_SCALE = 1 / 8;
export const SOFT_INTERVAL_MS = 66;
/**
 * Low sleeps on a timer between frames instead of waking on every vsync and skipping: an idle rAF loop alone
 * keeps the renderer, compositor and GPU busy at display rate. The timer ends a few ms early so the following
 * rAF lands on the next vsync after the frame interval.
 */
export const LOW_SLEEP_MS = 1000 / LEVEL_PROFILE.low.fps - 8;

type Canvas2D = {width: number; height: number; getContext(type: '2d'): CanvasRenderingContext2D | null};

export interface EngineHost {
  canvas: Canvas2D;
  surface: Surface;
  raf?: (cb: (time: number) => void) => number;
  caf?: (id: number) => void;
  timeout?: (cb: () => void, ms: number) => number;
  clearTimeout?: (id: number) => void;
  dpr?: () => number;
  size?: () => {width: number; height: number};
  sprite?: ModuleContext['sprite'];
  /** Live free-space tiles shared with modules that need them. */
  space?: ModuleContext['space'];
  /** Off-DOM buffer for soft layers; defaults to OffscreenCanvas. Returning null draws them directly. */
  buffer?: (width: number, height: number) => Canvas2D | null;
  onDegrade?: () => void;
}

interface LiveLayer {
  instance: FxInstance;
  ctx: ModuleContext;
  intensity: number;
  alpha: number;
  target: number;
  soft: boolean;
}

function offscreenBuffer(width: number, height: number): Canvas2D | null {
  if (typeof OffscreenCanvas === 'undefined') return null;
  return new OffscreenCanvas(width, height) as unknown as Canvas2D;
}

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
  #timeout: (cb: () => void, ms: number) => number;
  #clearTimeout: (id: number) => void;
  #timerId = 0;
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
  #soft: Canvas2D | null | undefined;
  #softAt = -Infinity;
  /** Frames actually drawn — read by tests and the E2E harness. */
  frames = 0;

  constructor(host: EngineHost) {
    this.#host = host;
    this.#g = host.canvas.getContext('2d');
    this.#raf = host.raf ?? (cb => globalThis.requestAnimationFrame(cb));
    this.#caf = host.caf ?? (id => globalThis.cancelAnimationFrame(id));
    this.#timeout = host.timeout ?? ((cb, ms) => globalThis.setTimeout(cb, ms) as unknown as number);
    this.#clearTimeout = host.clearTimeout ?? (id => globalThis.clearTimeout(id));
    this.resize();
  }

  get running() {
    return this.#rafId !== 0 || this.#timerId !== 0;
  }
  get level() {
    return this.#level;
  }
  get pauseReasons() {
    return [...this.#pauses];
  }
  get layerCount() {
    return this.#layers.length;
  }
  get canvasSize() {
    return {width: this.#host.canvas.width, height: this.#host.canvas.height, dpr: this.#dpr};
  }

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

  pause(reason: string) {
    this.#pauses.add(reason);
    this.#sync();
  }
  resume(reason: string) {
    this.#pauses.delete(reason);
    this.#sync();
  }

  setPointer(x: number, y: number, active = true) {
    this.#pointer.x = x;
    this.#pointer.y = y;
    this.#pointer.active = active;
  }
  setPlaying(playing: boolean) {
    this.#state.playing = playing;
  }

  resize() {
    const size = this.#host.size?.() ?? {width: globalThis.innerWidth ?? 0, height: globalThis.innerHeight ?? 0};
    this.#width = Math.max(1, Math.round(size.width));
    this.#height = Math.max(1, Math.round(size.height));
    this.#dpr = clamp(this.#host.dpr?.() ?? globalThis.devicePixelRatio ?? 1, 1, LEVEL_PROFILE[this.#level].dprCap);
    this.#host.canvas.width = Math.round(this.#width * this.#dpr);
    this.#host.canvas.height = Math.round(this.#height * this.#dpr);
    this.#soft = undefined;
    this.#softAt = -Infinity;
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
    let drew = false;
    try {
      drew = this.step(time);
    } finally {
      // Schedule even if a module threw, so one bad frame never silently stops the scene.
      if (this.#shouldRun() && !this.#rafId && !this.#timerId) {
        if (drew && this.#level === 'low') {
          this.#timerId = this.#timeout(() => {
            this.#timerId = 0;
            if (this.#shouldRun() && !this.#rafId) this.#rafId = this.#raf(this.#frame);
          }, LOW_SLEEP_MS);
        } else {
          this.#rafId = this.#raf(this.#frame);
        }
      }
    }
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
    const softBuffer = this.#layers.some(layer => layer.soft) ? this.#softBuffer() : null;
    if (softBuffer) {
      const now = this.#clock * 1000;
      if (now - this.#softAt >= SOFT_INTERVAL_MS) {
        this.#softAt = now;
        const sg = softBuffer.getContext('2d')!;
        sg.setTransform(1, 0, 0, 1, 0, 0);
        sg.clearRect(0, 0, softBuffer.width, softBuffer.height);
        sg.setTransform(softBuffer.width / this.#width, 0, 0, softBuffer.height / this.#height, 0, 0);
        for (const layer of this.#layers) if (layer.soft) this.#paint(sg, layer);
      }
      g.drawImage(softBuffer as unknown as CanvasImageSource, 0, 0, this.#width, this.#height);
    }
    for (const layer of this.#layers) if (!softBuffer || !layer.soft) this.#paint(g, layer);
    this.frames++;
  }

  #paint(g: CanvasRenderingContext2D, layer: LiveLayer) {
    const alpha = layer.alpha * layer.intensity;
    if (alpha <= 0.001) return;
    g.save();
    layer.instance.draw(g, alpha);
    g.restore();
  }

  #softBuffer() {
    if (this.#soft === undefined) {
      const make = this.#host.buffer ?? offscreenBuffer;
      this.#soft = make(
        Math.max(8, Math.ceil(this.#width * SOFT_SCALE)),
        Math.max(8, Math.ceil(this.#height * SOFT_SCALE)),
      );
      if (this.#soft && !this.#soft.getContext('2d')) this.#soft = null;
    }
    return this.#soft;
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
        width: this.#width,
        height: this.#height,
        density: clamp(layer.density ?? 0.6) * profile.density,
        speed: clamp(layer.speed ?? 1, 0.1, 3),
        palette,
        params: layer.params ?? {},
        rand: rng(seed(layer.module) + index),
        pointer: this.#pointer,
        state: this.#state,
        sprite: this.#host.sprite ?? offscreenSprite,
        space: this.#host.space,
      };
      live.push({
        instance: MODULES[layer.module](ctx),
        ctx,
        intensity,
        alpha,
        target: 1,
        soft: SOFT_MODULES.has(layer.module),
      });
    });
    return live;
  }

  #shouldRun() {
    return !this.#destroyed && this.#layers.length > 0 && this.#pauses.size === 0;
  }

  #sync() {
    const run = this.#shouldRun();
    if (run && !this.running) {
      // Restart timing so a resume never produces one giant catch-up step.
      this.#last = 0;
      this.#rafId = this.#raf(this.#frame);
    } else if (!run) {
      if (this.#rafId) this.#caf(this.#rafId);
      if (this.#timerId) this.#clearTimeout(this.#timerId);
      this.#rafId = 0;
      this.#timerId = 0;
    }
  }
}
