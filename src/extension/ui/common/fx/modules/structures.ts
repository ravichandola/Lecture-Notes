import type {FxModule, ModuleContext} from '../types.ts';
import {TAU, clamp, color, num, rgba, softBlob, str} from '../util.ts';
import {sportsCar} from './vehicles.ts';

type Shape = {x: number; w: number; h: number; lit: number[]};

/** Procedural silhouettes: building skyline, palm trees, clouds or hills, in 2–3 depth layers that scroll slowly. */
export const parallaxSilhouette: FxModule = ctx => {
  const kind = str(ctx, 'kind', 'skyline');
  const tone = color(ctx, 'color', '#000000');
  const glow = color(ctx, 'windows', 'accent');
  const cloudHex = color(ctx, 'color', 'ink');
  const depths = clamp(Math.round(num(ctx, 'layers', 3)), 1, 3);
  let layers: {shapes: Shape[]; span: number; offset: number; depth: number}[] = [];
  let px = 0,
    py = 0;
  // Optional boulevard traffic for the palms scene: low silhouettes cruising along the ground line.
  const trafficCount = clamp(Math.round(num(ctx, 'traffic', 0)), 0, 3);
  const traffic = Array.from({length: trafficCount}, (_, i) => ({
    x: ctx.rand() * ctx.width,
    dir: i % 2 ? -1 : 1,
    speed: 40 + ctx.rand() * 50,
    len: 150 + ctx.rand() * 60,
  }));
  let clock = 0;

  function build(depth: number) {
    const span = ctx.width * 1.5;
    const shapes: Shape[] = [];
    let x = 0;
    while (x < span) {
      const w =
        kind === 'skyline' ? 30 + ctx.rand() * 70 : kind === 'palms' ? 120 + ctx.rand() * 220 : 160 + ctx.rand() * 260;
      const base = kind === 'clouds' ? 40 : kind === 'hills' ? 70 : 60;
      const h = base + ctx.rand() * (kind === 'skyline' ? 180 : 90) * (1 - depth * 0.25);
      const lit = kind === 'skyline' ? Array.from({length: 6}, () => (ctx.rand() < 0.22 ? ctx.rand() : -1)) : [];
      shapes.push({x, w, h, lit});
      x += kind === 'skyline' ? w + 2 : w;
    }
    return {shapes, span, offset: ctx.rand() * span, depth};
  }
  function resize() {
    layers = Array.from({length: depths}, (_, i) => build((depths - 1 - i) / Math.max(1, depths - 1)));
  }
  resize();

  function drawShape(g: CanvasRenderingContext2D, s: Shape, x: number, ground: number, alpha: number) {
    if (kind === 'skyline') {
      g.fillRect(x, ground - s.h, s.w, s.h + 2);
      g.fillStyle = glow;
      g.globalAlpha = alpha * 0.35;
      s.lit.forEach((v, i) => {
        if (v >= 0)
          g.fillRect(x + 6 + (i % 2) * (s.w / 2 - 6), ground - s.h + 12 + Math.floor(i / 2) * 22 + v * 30, 3, 4);
      });
      g.fillStyle = tone;
      g.globalAlpha = alpha;
    } else if (kind === 'palms') {
      const tx = x + s.w * 0.5,
        top = ground - s.h * 1.6;
      g.lineWidth = 5;
      g.strokeStyle = tone;
      g.beginPath();
      g.moveTo(tx, ground);
      g.quadraticCurveTo(tx + 14, (ground + top) / 2, tx + 4, top);
      g.stroke();
      for (let i = 0; i < 6; i++) {
        const a = -Math.PI + (i / 5) * Math.PI;
        g.beginPath();
        g.moveTo(tx + 4, top);
        g.quadraticCurveTo(tx + 4 + Math.cos(a) * 36, top + Math.sin(a) * 18 - 14, tx + 4 + Math.cos(a) * 64, top + 22);
        g.lineWidth = 3;
        g.stroke();
      }
    } else if (kind === 'clouds') {
      // Soft overlapping puffs: radial blobs blend without the hard rims stacked ellipses produce.
      const cy = ctx.height * (0.12 + ((s.x * 7 + s.h) % 100) / 400);
      for (let i = 0; i < 4; i++) {
        softBlob(
          g,
          x + s.w * (0.2 + i * 0.2),
          cy - (i % 2) * s.w * 0.08,
          s.w * 0.2,
          s.w * 0.13,
          cloudHex,
          alpha * 0.5,
          ctx,
          0.35,
        );
      }
    } else {
      g.beginPath();
      g.moveTo(x, ground);
      g.quadraticCurveTo(x + s.w / 2, ground - s.h * 2, x + s.w, ground);
      g.fill();
    }
  }

  return {
    resize,
    update(dt) {
      const speed = num(ctx, 'scroll', 6) * ctx.speed;
      for (const layer of layers) layer.offset = (layer.offset + dt * speed * (1 - layer.depth * 0.6)) % layer.span;
      // Ease toward the pointer for a few pixels of depth parallax.
      const tx = ctx.pointer.active ? ctx.pointer.x / Math.max(1, ctx.width) - 0.5 : 0;
      const ty = ctx.pointer.active ? ctx.pointer.y / Math.max(1, ctx.height) - 0.5 : 0;
      px += (tx - px) * Math.min(1, dt * 2);
      py += (ty - py) * Math.min(1, dt * 2);
      clock += dt * ctx.speed;
      for (const car of traffic) {
        car.x += car.dir * car.speed * dt * ctx.speed;
        if (car.dir > 0 && car.x > ctx.width + 40) car.x = -car.len - 200 - ctx.rand() * 600;
        if (car.dir < 0 && car.x < -car.len - 40) car.x = ctx.width + 200 + ctx.rand() * 600;
      }
    },
    draw(g, alpha) {
      const ground = ctx.height * num(ctx, 'ground', 1) + 2;
      for (const layer of layers) {
        const a = alpha * num(ctx, 'alpha', 0.55) * (1 - layer.depth * 0.55);
        const shift = -layer.offset + px * 14 * (1 - layer.depth);
        g.globalAlpha = a;
        g.fillStyle = tone;
        g.save();
        g.translate(0, py * 8 * (1 - layer.depth));
        for (const s of layer.shapes) {
          for (const wrap of [0, layer.span]) {
            const x = s.x + shift + wrap;
            if (x > ctx.width || x + s.w < -80) continue;
            drawShape(g, s, x, ground - layer.depth * 24, a);
          }
        }
        g.restore();
      }
      if (traffic.length) {
        const ground = ctx.height * Math.min(1, num(ctx, 'ground', 1)) - 2;
        g.globalAlpha = alpha * num(ctx, 'alpha', 0.55);
        for (const car of traffic) {
          g.save();
          if (car.dir < 0) {
            g.translate(car.x * 2 + car.len, 0);
            g.scale(-1, 1);
          }
          sportsCar(g, car.x, ground, car.len, {body: tone, trim: glow, roof: true, lights: true, t: clock});
          g.restore();
        }
      }
    },
  };
};

/** A thin radial web anchored in a corner; nodes ease toward the pointer and brighten near it. */
export const webLines: FxModule = ctx => {
  const hex = color(ctx, 'color', 'ink');
  const spokes = 11,
    rings = 9;
  let nodes: {bx: number; by: number; x: number; y: number}[][] = [];
  let anchor = {x: 0, y: 0};
  function resize() {
    const corner = str(ctx, 'anchor', 'tr');
    anchor = {x: corner.includes('r') ? ctx.width : 0, y: corner.includes('b') ? ctx.height : 0};
    const reach = Math.min(Math.max(ctx.width, ctx.height) * 0.75, 900);
    const start = corner === 'tr' ? Math.PI / 2 : corner === 'tl' ? 0 : corner === 'br' ? Math.PI : -Math.PI / 2;
    nodes = Array.from({length: spokes}, (_, i) => {
      const a = start + (i / (spokes - 1)) * (Math.PI / 2);
      return Array.from({length: rings}, (_, j) => {
        const r = reach * ((j + 1) / rings) * (0.92 + ctx.rand() * 0.08);
        const bx = anchor.x + Math.cos(a) * r,
          by = anchor.y + Math.sin(a) * r;
        return {bx, by, x: bx, y: by};
      });
    });
  }
  resize();
  return {
    resize,
    update(dt) {
      const k = Math.min(1, dt * 4);
      for (const spoke of nodes)
        for (const n of spoke) {
          let tx = n.bx,
            ty = n.by;
          if (ctx.pointer.active) {
            const d = Math.hypot(ctx.pointer.x - n.bx, ctx.pointer.y - n.by);
            if (d < 140) {
              const pull = (1 - d / 140) * 0.18;
              tx += (ctx.pointer.x - n.bx) * pull;
              ty += (ctx.pointer.y - n.by) * pull;
            }
          }
          n.x += (tx - n.x) * k;
          n.y += (ty - n.y) * k;
        }
    },
    draw(g, alpha) {
      g.globalAlpha = alpha * num(ctx, 'alpha', 0.16);
      g.strokeStyle = hex;
      g.lineWidth = 0.8;
      g.beginPath();
      for (const spoke of nodes) {
        g.moveTo(anchor.x, anchor.y);
        for (const n of spoke) g.lineTo(n.x, n.y);
      }
      for (let j = 0; j < rings; j++) {
        for (let i = 0; i < spokes - 1; i++) {
          const a = nodes[i][j],
            b = nodes[i + 1][j];
          // Threads sag slightly toward the anchor, like a real web.
          const mx = (a.x + b.x) / 2,
            my = (a.y + b.y) / 2;
          g.moveTo(a.x, a.y);
          g.quadraticCurveTo(mx + (anchor.x - mx) * 0.06, my + (anchor.y - my) * 0.06, b.x, b.y);
        }
      }
      g.stroke();
    },
  };
};

/** Retro perspective grid rolling toward the viewer, with an optional banded sun on the horizon. */
export const neonGrid: FxModule = ctx => {
  const hex = color(ctx, 'color', 'secondary');
  const sunHex = color(ctx, 'sun', 'accent');
  let phase = 0;
  return {
    update(dt) {
      phase = (phase + dt * 0.25 * ctx.speed) % 1;
    },
    draw(g, alpha) {
      const w = ctx.width,
        h = ctx.height,
        horizon = h * num(ctx, 'horizon', 0.66);
      if (str(ctx, 'sunMode', 'on') === 'on') {
        const r = Math.min(w, h) * 0.18,
          cx = w * 0.5;
        const sun = g.createLinearGradient(0, horizon - r, 0, horizon);
        sun.addColorStop(0, rgba(sunHex, 0.38));
        sun.addColorStop(1, rgba(hex, 0.18));
        g.globalAlpha = alpha;
        g.fillStyle = sun;
        for (let i = 0; i < 7; i++) {
          // Horizontal bands with growing gaps: a generic retro-sun motif built from arc slices.
          const y0 = horizon - r + i * (r / 7),
            y1 = y0 + (r / 7) * (1 - i * 0.1);
          g.save();
          g.beginPath();
          g.rect(cx - r, y0, r * 2, y1 - y0);
          g.clip();
          g.beginPath();
          g.arc(cx, horizon, r, Math.PI, 0);
          g.fill();
          g.restore();
        }
      }
      g.strokeStyle = hex;
      g.lineWidth = 1;
      g.beginPath();
      for (let i = 0; i < 14; i++) {
        const z = (i + phase) / 14;
        const y = horizon + (h - horizon) * z * z;
        g.moveTo(0, y);
        g.lineTo(w, y);
      }
      for (let i = -12; i <= 12; i++) {
        g.moveTo(w / 2 + i * (w / 48), horizon);
        g.lineTo(w / 2 + i * (w / 6), h);
      }
      g.globalAlpha = alpha * num(ctx, 'alpha', 0.32);
      g.stroke();
    },
  };
};

/** Equaliser bars along the bottom edge; lively while playing, settling low when paused. */
export const eqBars: FxModule = ctx => {
  const hexes = [color(ctx, 'color', 'accent'), color(ctx, 'color2', 'secondary')];
  const bars = clamp(Math.round(num(ctx, 'bars', 28)), 8, 48);
  const level = new Float32Array(bars);
  const seeds = Array.from({length: bars}, () => ctx.rand() * TAU);
  return {
    update(dt, t) {
      for (let i = 0; i < bars; i++) {
        const target = ctx.state.playing
          ? 0.25 +
            0.75 * Math.abs(Math.sin(t * (1.1 + (i % 5) * 0.23) * ctx.speed + seeds[i]) * Math.cos(t * 0.37 + i * 0.5))
          : 0.06;
        level[i] += (target - level[i]) * Math.min(1, dt * 5);
      }
    },
    draw(g, alpha) {
      const maxH = ctx.height * num(ctx, 'height', 0.16),
        gap = 4;
      const bw = (ctx.width - gap * (bars - 1)) / bars;
      g.globalAlpha = alpha * num(ctx, 'alpha', 0.22);
      for (let i = 0; i < bars; i++) {
        g.fillStyle = hexes[i % 2];
        const bh = Math.max(2, level[i] * maxH);
        g.fillRect(i * (bw + gap), ctx.height - bh, bw, bh);
      }
    },
  };
};

function glyph(ctx: ModuleContext) {
  return Array.from(
    {length: 2 + Math.floor(ctx.rand() * 3)},
    () => [ctx.rand() * 8 - 4, ctx.rand() * 12 - 6, ctx.rand() * 8 - 4, ctx.rand() * 12 - 6] as const,
  );
}

/** Small angular marks around the viewport edge, with a shimmer travelling slowly around the border. */
export const runeShimmer: FxModule = ctx => {
  const hex = color(ctx, 'color', 'accent');
  const spacing = num(ctx, 'spacing', 46);
  let marks: {x: number; y: number; at: number; strokes: ReturnType<typeof glyph>}[] = [];
  let head = 0;
  function resize() {
    const perimeter = 2 * (ctx.width + ctx.height);
    const n = Math.min(160, Math.floor(perimeter / spacing));
    marks = Array.from({length: n}, (_, i) => {
      const d = (i / n) * perimeter,
        inset = 14;
      const {width: w, height: h} = ctx;
      const [x, y] =
        d < w
          ? [d, inset]
          : d < w + h
            ? [w - inset, d - w]
            : d < 2 * w + h
              ? [w - (d - w - h), h - inset]
              : [inset, h - (d - 2 * w - h)];
      return {x, y, at: i / n, strokes: glyph(ctx)};
    });
  }
  resize();
  return {
    resize,
    update(dt) {
      head = (head + (dt * ctx.speed) / num(ctx, 'period', 14)) % 1;
    },
    draw(g, alpha) {
      g.strokeStyle = hex;
      g.lineWidth = 1.2;
      for (const m of marks) {
        const dist = Math.min(Math.abs(m.at - head), 1 - Math.abs(m.at - head));
        const glow = Math.max(0, 1 - dist / 0.08);
        g.globalAlpha = alpha * (num(ctx, 'base', 0.1) + 0.55 * glow * glow);
        g.beginPath();
        for (const [x0, y0, x1, y1] of m.strokes) {
          g.moveTo(m.x + x0, m.y + y0);
          g.lineTo(m.x + x1, m.y + y1);
        }
        g.stroke();
      }
    },
  };
};
