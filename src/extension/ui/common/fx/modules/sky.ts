import type {FxModule} from '../types.ts';
import {TAU, clamp, color, count, glowSprite, num, rgba, str} from '../util.ts';

/** Rain as slanted streaks (one batched stroke per frame) or, in 'glass' mode, slow droplets sliding down a window. */
export const rain: FxModule = ctx => {
  const glass = str(ctx, 'mode', 'streak') === 'glass';
  const hex = color(ctx, 'color', 'ink');
  const angle = num(ctx, 'angle', 0.18);
  const drops: {x: number; y: number; len: number; v: number; r: number}[] = [];
  function resize() {
    const n = count(ctx, glass ? 45 : 140);
    drops.length = Math.min(drops.length, n);
    while (drops.length < n)
      drops.push({
        x: ctx.rand() * ctx.width,
        y: ctx.rand() * ctx.height,
        len: 10 + ctx.rand() * 14,
        r: 1 + ctx.rand() * 2.2,
        // On glass most droplets creep; roughly one in eight slips down quickly.
        v: glass ? (ctx.rand() < 0.12 ? 60 + ctx.rand() * 60 : 4 + ctx.rand() * 10) : 620 + ctx.rand() * 320,
      });
  }
  resize();
  const dx = Math.sin(angle),
    dy = Math.cos(angle);
  return {
    resize,
    update(dt) {
      for (const d of drops) {
        const v = d.v;
        d.y += v * dt * ctx.speed;
        if (!glass) d.x += dx * v * dt * ctx.speed;
        if (d.y > ctx.height + 30) {
          d.y = -30;
          d.x = ctx.rand() * ctx.width;
        }
        if (d.x > ctx.width + 30) d.x -= ctx.width + 60;
      }
    },
    draw(g, alpha) {
      if (glass) {
        g.fillStyle = hex;
        for (const d of drops) {
          g.globalAlpha = alpha * 0.22;
          g.beginPath();
          g.ellipse(d.x, d.y, d.r, d.r * 1.25, 0, 0, TAU);
          g.fill();
          g.globalAlpha = alpha * 0.06;
          g.fillRect(d.x - d.r * 0.4, d.y - d.len * 2, d.r * 0.8, d.len * 2);
        }
        return;
      }
      g.globalAlpha = alpha * num(ctx, 'alpha', 0.22);
      g.strokeStyle = hex;
      g.lineWidth = 1;
      g.beginPath();
      for (const d of drops) {
        g.moveTo(d.x, d.y);
        g.lineTo(d.x - dx * d.len, d.y - dy * d.len);
      }
      g.stroke();
    },
  };
};

/** Depth starfield: stars approach slowly and twinkle; drawn as tiny squares for speed. */
export const starfield: FxModule = ctx => {
  const stars: {x: number; y: number; z: number; tw: number}[] = [];
  const hexes = [color(ctx, 'color', 'ink'), color(ctx, 'color2', 'accent')];
  let now = 0;
  function resize() {
    const n = count(ctx, 160);
    stars.length = Math.min(stars.length, n);
    while (stars.length < n)
      stars.push({x: ctx.rand() * 2 - 1, y: ctx.rand() * 2 - 1, z: 0.15 + ctx.rand() * 0.85, tw: ctx.rand() * TAU});
  }
  resize();
  return {
    resize,
    update(dt, t) {
      now = t;
      const v = num(ctx, 'drift', 0.018) * ctx.speed;
      for (const s of stars) {
        s.z -= v * dt;
        if (s.z < 0.12) {
          s.z = 1;
          s.x = ctx.rand() * 2 - 1;
          s.y = ctx.rand() * 2 - 1;
        }
      }
    },
    draw(g, alpha) {
      const cx = ctx.width / 2,
        cy = ctx.height / 2,
        f = Math.max(ctx.width, ctx.height) * 0.5;
      for (let i = 0; i < stars.length; i++) {
        const s = stars[i];
        const sx = cx + (s.x / s.z) * f * 0.5,
          sy = cy + (s.y / s.z) * f * 0.5;
        if (sx < 0 || sy < 0 || sx > ctx.width || sy > ctx.height) continue;
        const size = clamp((1 - s.z) * 2.4 + 0.5, 0.5, 2.8);
        g.globalAlpha = alpha * clamp(1.15 - s.z) * (0.75 + 0.25 * Math.sin(now * 0.9 + s.tw));
        g.fillStyle = hexes[i % 7 === 0 ? 1 : 0];
        g.fillRect(sx, sy, size, size);
      }
    },
  };
};

/** One-shot radial light streaks (≤0.9 s) on theme switch or lecture start. Draws nothing when idle. */
export const hyperspaceStreak: FxModule = ctx => {
  const hex = color(ctx, 'color', 'ink');
  const duration = 0.9;
  let start = -1,
    now = 0;
  const rays = Array.from({length: 70}, () => ({
    a: ctx.rand() * TAU,
    r: 0.08 + ctx.rand() * 0.25,
    v: 0.6 + ctx.rand(),
  }));
  return {
    trigger(name) {
      if (name === 'scene-enter' || name === 'lecture-start') start = now;
    },
    update(_dt, t) {
      now = t;
    },
    draw(g, alpha) {
      if (start < 0) return;
      const p = (now - start) / duration;
      if (p >= 1) {
        start = -1;
        return;
      }
      const cx = ctx.width / 2,
        cy = ctx.height / 2,
        R = Math.hypot(cx, cy);
      // Envelope rises then falls smoothly; peak opacity is kept low so it reads as motion, not a flash.
      g.globalAlpha = alpha * 0.35 * Math.sin(Math.PI * p);
      g.strokeStyle = hex;
      g.lineWidth = 1.2;
      g.beginPath();
      for (const ray of rays) {
        const r0 = (ray.r + p * ray.v * 0.6) * R,
          r1 = r0 + p * ray.v * R * 0.35;
        g.moveTo(cx + Math.cos(ray.a) * r0, cy + Math.sin(ray.a) * r0);
        g.lineTo(cx + Math.cos(ray.a) * r1, cy + Math.sin(ray.a) * r1);
      }
      g.stroke();
    },
  };
};

/**
 * Distant sky glow. At most one soft flare every `minGap` seconds (default 22 s), ramping over 120 ms and
 * decaying over 700 ms with a peak overlay of ≤10 % — far below the WCAG three-flashes-per-second threshold.
 */
export const lightning: FxModule = ctx => {
  const hex = color(ctx, 'color', 'ink');
  const minGap = Math.max(15, num(ctx, 'minGap', 22));
  const peak = clamp(num(ctx, 'peak', 0.07), 0, 0.1);
  let next = minGap * (0.4 + ctx.rand() * 0.6),
    start = -1,
    now = 0;
  return {
    trigger(name) {
      if (name === 'flash') next = now;
    },
    update(_dt, t) {
      now = t;
      if (start < 0 && t >= next) {
        start = t;
        next = t + minGap + ctx.rand() * minGap;
      }
    },
    draw(g, alpha) {
      if (start < 0) return;
      const e = now - start;
      if (e > 0.82) {
        start = -1;
        return;
      }
      const env = e < 0.12 ? e / 0.12 : 1 - (e - 0.12) / 0.7;
      const gradient = g.createLinearGradient(0, 0, 0, ctx.height * 0.7);
      gradient.addColorStop(0, rgba(hex, peak * env));
      gradient.addColorStop(1, rgba(hex, 0));
      g.globalAlpha = alpha;
      g.fillStyle = gradient;
      g.fillRect(0, 0, ctx.width, ctx.height * 0.7);
    },
  };
};

/** A soft cone of light sweeping slowly from below. */
export const searchlight: FxModule = ctx => {
  const hex = color(ctx, 'color', 'ink');
  const origin = num(ctx, 'x', 0.72);
  const sweep = num(ctx, 'sweep', 0.38);
  const halo = glowSprite(ctx, hex, 96, 0.3);
  let angle = 0;
  return {
    update(_dt, t) {
      angle = Math.sin(t * num(ctx, 'hz', 0.035) * TAU * ctx.speed) * sweep - 0.1;
    },
    draw(g, alpha) {
      const ox = ctx.width * origin,
        oy = ctx.height + 20,
        len = ctx.height * 1.25,
        spread = 0.07;
      const tx = ox + Math.sin(angle) * len,
        ty = oy - Math.cos(angle) * len;
      const gradient = g.createLinearGradient(ox, oy, tx, ty);
      gradient.addColorStop(0, rgba(hex, 0.16));
      gradient.addColorStop(1, rgba(hex, 0));
      g.globalAlpha = alpha;
      g.fillStyle = gradient;
      g.beginPath();
      g.moveTo(ox - 6, oy);
      g.lineTo(ox + Math.sin(angle - spread) * len, oy - Math.cos(angle - spread) * len);
      g.lineTo(ox + Math.sin(angle + spread) * len, oy - Math.cos(angle + spread) * len);
      g.lineTo(ox + 6, oy);
      g.closePath();
      g.fill();
      if (halo) {
        const hx = ox + Math.sin(angle) * ctx.height * 0.95,
          hy = oy - Math.cos(angle) * ctx.height * 0.95;
        g.globalAlpha = alpha * 0.18;
        g.drawImage(halo, hx - 90, hy - 40, 180, 80);
      }
    },
  };
};
