import type {ModuleContext, Palette} from './types.ts';

/** Small deterministic PRNG so scenes are stable across frames and testable. */
export function rng(seed = 1) {
  let s = seed >>> 0 || 1;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
}

export const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
export const TAU = Math.PI * 2;

export function rgba(color: string, alpha: number) {
  const hex = color.startsWith('#') ? color.slice(1) : '';
  if (hex.length !== 6 && hex.length !== 3) return color;
  const full = hex.length === 3 ? [...hex].map(c => c + c).join('') : hex;
  const n = parseInt(full, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${clamp(alpha).toFixed(3)})`;
}

export function num(ctx: ModuleContext, key: string, fallback: number) {
  const value = ctx.params[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}
export function str(ctx: ModuleContext, key: string, fallback: string) {
  const value = ctx.params[key];
  return typeof value === 'string' ? value : fallback;
}
export function flag(ctx: ModuleContext, key: string, fallback = false) {
  const value = ctx.params[key];
  return typeof value === 'boolean' ? value : fallback;
}

/** Resolves a palette key ('accent', 'secondary', …) or passes a literal hex colour through. */
export function color(ctx: ModuleContext, key: string, fallback: string = 'accent') {
  const value = str(ctx, key, fallback);
  return value in ctx.palette ? ctx.palette[value as keyof Palette] : value;
}

/** Element count scaled by viewport area and density, with a hard ceiling to protect the frame budget. */
export function count(ctx: ModuleContext, base: number) {
  const area = clamp((ctx.width * ctx.height) / (1280 * 800), 0.2, 2);
  return Math.max(0, Math.min(base * 2, Math.round(base * ctx.density * area)));
}

/** Soft radial glow sprite, cached per colour by the caller. */
export function glowSprite(ctx: ModuleContext, hex: string, size = 64, core = 0.15) {
  return ctx.sprite(size, size, g => {
    const r = size / 2;
    const gradient = g.createRadialGradient(r, r, 0, r, r, r);
    gradient.addColorStop(0, rgba(hex, 1));
    gradient.addColorStop(core, rgba(hex, 0.8));
    gradient.addColorStop(1, rgba(hex, 0));
    g.fillStyle = gradient;
    g.fillRect(0, 0, size, size);
  });
}

/**
 * Large soft glow drawn as a native radial gradient over only its on-screen bounding box. Far cheaper than
 * up-scaling a sprite to viewport size, especially on software-rasterised canvases. `ry/rx` squashes it.
 */
export function softBlob(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  rx: number,
  ry: number,
  hex: string,
  alpha: number,
  view: {width: number; height: number},
  core = 0.05,
) {
  if (alpha <= 0.002 || rx <= 0 || ry <= 0) return;
  const s = ry / rx;
  const x0 = Math.max(-rx, -x),
    x1 = Math.min(rx, view.width - x);
  const y0 = Math.max(-rx, -y / s),
    y1 = Math.min(rx, (view.height - y) / s);
  if (x1 <= x0 || y1 <= y0) return;
  g.save();
  g.translate(x, y);
  g.scale(1, s);
  const gradient = g.createRadialGradient(0, 0, 0, 0, 0, rx);
  gradient.addColorStop(0, rgba(hex, 1));
  gradient.addColorStop(core, rgba(hex, 0.8));
  gradient.addColorStop(1, rgba(hex, 0));
  g.globalAlpha = alpha;
  g.fillStyle = gradient;
  g.fillRect(x0, y0, x1 - x0, y1 - y0);
  g.restore();
}

/** A single smooth swell (0→1→0) over `duration` seconds after `start`; 0 before or after. Never strobes. */
export function swell(now: number, start: number, duration = 1.1) {
  if (start < 0 || now < start || now > start + duration) return 0;
  return Math.sin(((now - start) / duration) * Math.PI);
}
