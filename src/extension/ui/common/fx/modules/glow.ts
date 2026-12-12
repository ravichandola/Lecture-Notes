import type {FxModule} from '../types.ts';
import {TAU, clamp, color, num, rgba, softBlob, swell} from '../util.ts';

/**
 * Large soft colour blobs on slow Lissajous paths (ink swirls, frost mist, aurora light).
 * `band` (0..1) restricts blobs to the lower part of the viewport for mist.
 */
export const gradientDrift: FxModule = ctx => {
  const hexes = [color(ctx, 'color', 'accent'), color(ctx, 'color2', 'secondary')];
  const n = clamp(Math.round(num(ctx, 'blobs', 4)), 1, 6);
  const band = clamp(num(ctx, 'band', 1), 0.2, 1);
  const blobs = Array.from({length: n}, (_, i) => ({
    ax: 0.15 + ctx.rand() * 0.7,
    ay: 0.15 + ctx.rand() * 0.7,
    fx: 0.011 + ctx.rand() * 0.012,
    fy: 0.008 + ctx.rand() * 0.011,
    ph: ctx.rand() * TAU,
    r: 0.32 + ctx.rand() * 0.25,
    tint: i % 2,
  }));
  let now = 0,
    clock = 0,
    milestone = -1;
  return {
    // A milestone briefly brightens the ambient light (one 1.1 s swell, no flashing).
    trigger(name) {
      if (name === 'milestone') milestone = clock;
    },
    update(_dt, t) {
      now = t * ctx.speed;
      clock = t;
    },
    draw(g, alpha) {
      const peak = num(ctx, 'alpha', 0.22) * (1 + 0.8 * swell(clock, milestone));
      const R = Math.max(ctx.width, ctx.height);
      for (const b of blobs) {
        const x = ctx.width * (0.5 + (b.ax - 0.5) * Math.sin(now * b.fx * TAU + b.ph) * 1.3);
        const yNorm = 0.5 + (b.ay - 0.5) * Math.cos(now * b.fy * TAU + b.ph) * 1.3;
        const y = ctx.height * (1 - band + band * yNorm);
        const r = b.r * R;
        softBlob(g, x, y, r, r, hexes[b.tint], alpha * peak, ctx);
      }
    },
  };
};

/** A single slow breathing glow (e.g. tree light behind the header, controller light). Period ≥ 4 s. */
export const glowPulse: FxModule = ctx => {
  const hex = color(ctx, 'color', 'accent');
  const period = Math.max(4, num(ctx, 'period', 7));
  let level = 0,
    clock = 0,
    milestone = -1;
  return {
    trigger(name) {
      if (name === 'milestone') milestone = clock;
    },
    update(_dt, t) {
      level = 0.5 + 0.5 * Math.sin(((t * ctx.speed) / period) * TAU);
      clock = t;
    },
    draw(g, alpha) {
      const x = ctx.width * num(ctx, 'x', 0.5),
        y = ctx.height * num(ctx, 'y', 0.1);
      const r = Math.max(ctx.width, ctx.height) * num(ctx, 'radius', 0.45);
      const boost = 0.14 * swell(clock, milestone);
      softBlob(
        g,
        x,
        y,
        r,
        r * 0.6,
        hex,
        alpha * (num(ctx, 'base', 0.18) + num(ctx, 'amp', 0.1) * level + boost),
        ctx,
        0.08,
      );
    },
  };
};

const SPECTRUM = ['#fca5a5', '#fdba74', '#fde68a', '#86efac', '#67e8f9', '#a5b4fc', '#d8b4fe'];

/**
 * Original refraction motif: a pale diagonal beam from the upper left meets a soft diffraction point and
 * fans into spectrum ribbons that sweep down-right. No prism shape or album-like composition is drawn.
 */
export const spectrumBeam: FxModule = ctx => {
  let now = 0;
  return {
    update(_dt, t) {
      now = t * ctx.speed;
    },
    draw(g, alpha) {
      const w = ctx.width,
        h = ctx.height;
      const px = w * num(ctx, 'x', 0.38),
        py = h * num(ctx, 'y', 0.34);
      const beam = g.createLinearGradient(0, 0, px, py);
      beam.addColorStop(0, rgba('#ffffff', 0));
      beam.addColorStop(1, rgba('#ffffff', 0.12));
      g.globalAlpha = alpha;
      g.fillStyle = beam;
      g.beginPath();
      g.moveTo(-10, h * 0.02);
      g.lineTo(px, py - 2);
      g.lineTo(px, py + 2);
      g.lineTo(-10, h * 0.1);
      g.closePath();
      g.fill();
      const fanStart = 0.32,
        fanWidth = 0.42,
        step = fanWidth / SPECTRUM.length;
      for (let i = 0; i < SPECTRUM.length; i++) {
        const shimmer = 0.6 + 0.4 * Math.sin(now * 0.25 + i * 0.9);
        const a0 = fanStart + i * step + Math.sin(now * 0.05) * 0.03;
        const a1 = a0 + step * 1.05;
        const reach = Math.hypot(w, h);
        const ribbon = g.createLinearGradient(px, py, px + Math.cos(a0) * reach * 0.8, py + Math.sin(a0) * reach * 0.8);
        ribbon.addColorStop(0, rgba(SPECTRUM[i], 0.2 * shimmer));
        ribbon.addColorStop(1, rgba(SPECTRUM[i], 0));
        g.fillStyle = ribbon;
        g.beginPath();
        g.moveTo(px, py);
        g.lineTo(px + Math.cos(a0) * reach, py + Math.sin(a0) * reach);
        g.lineTo(px + Math.cos(a1) * reach, py + Math.sin(a1) * reach);
        g.closePath();
        g.fill();
      }
    },
  };
};

/**
 * One slow bright band travelling down every ~9 s. Static scanlines belong in the scene's CSS still layer
 * (free to composite); `lines` > 0 also paints them here for standalone use, at a full-screen fill per frame.
 */
export const scanlines: FxModule = ctx => {
  const hex = color(ctx, 'color', 'accent');
  const lines = num(ctx, 'lines', 0);
  const tile =
    lines > 0
      ? ctx.sprite(4, 4, g => {
          g.fillStyle = rgba('#000000', 0.5);
          g.fillRect(0, 0, 4, 1);
        })
      : null;
  let pattern: CanvasPattern | null = null;
  let band = 0;
  return {
    update(_dt, t) {
      band = ((t * ctx.speed) / num(ctx, 'period', 9)) % 1;
    },
    draw(g, alpha) {
      if (tile && !pattern) pattern = g.createPattern(tile, 'repeat');
      if (pattern) {
        g.globalAlpha = alpha * lines;
        g.fillStyle = pattern;
        g.fillRect(0, 0, ctx.width, ctx.height);
      }
      const y = band * (ctx.height + 160) - 80;
      const gradient = g.createLinearGradient(0, y - 80, 0, y + 80);
      gradient.addColorStop(0, rgba(hex, 0));
      gradient.addColorStop(0.5, rgba(hex, 0.06));
      gradient.addColorStop(1, rgba(hex, 0));
      g.globalAlpha = alpha;
      g.fillStyle = gradient;
      g.fillRect(0, y - 80, ctx.width, 160);
    },
  };
};
