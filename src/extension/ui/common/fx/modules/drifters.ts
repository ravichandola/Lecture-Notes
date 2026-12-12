import type {FxModule, ModuleContext, Params} from '../types.ts';
import {TAU, color, count, glowSprite, num, str} from '../util.ts';

type Shape = 'dot' | 'glow' | 'flake' | 'leaf' | 'ember' | 'candle' | 'bokeh' | 'geo';
interface Drifter {
  x: number;
  y: number;
  vy: number;
  size: number;
  phase: number;
  alpha: number;
  rot: number;
  spin: number;
  tint: number;
}

/**
 * Generic drifting-particle field. Snow, embers, leaves, candles and bokeh are presets of this one module
 * with different direction, shape and sway, so every theme reuses the same tested motion code.
 */
function drifters(defaults: Params): FxModule {
  return (ctx: ModuleContext) => {
    const merged: ModuleContext = {...ctx, params: {...defaults, ...ctx.params}};
    const p = (key: string, fallback: number) => num(merged, key, fallback);
    const shape = str(merged, 'shape', 'dot') as Shape;
    const up = str(merged, 'direction', 'up') === 'up';
    const colors = [color(merged, 'color', 'accent'), color(merged, 'color2', 'secondary')];
    const sprites = colors.map(hex =>
      shape === 'dot' || shape === 'leaf'
        ? null
        : glowSprite(merged, hex, 64, shape === 'bokeh' ? 0.55 : shape === 'flake' ? 0.35 : 0.12),
    );
    let items: Drifter[] = [];
    let now = 0;

    function spawn(anywhere: boolean): Drifter {
      const [min, max] = [p('minSize', 1.5), p('maxSize', 3.5)];
      const depth = ctx.rand();
      return {
        x: ctx.rand() * ctx.width,
        y: anywhere ? ctx.rand() * ctx.height : up ? ctx.height + 20 : -20,
        vy: p('fall', 30) * (0.5 + depth) * (up ? -1 : 1),
        size: min + (max - min) * depth,
        phase: ctx.rand() * TAU,
        alpha: p('minAlpha', 0.25) + ctx.rand() * (p('maxAlpha', 0.7) - p('minAlpha', 0.25)),
        rot: ctx.rand() * TAU,
        spin: (ctx.rand() - 0.5) * p('spin', 0),
        tint: ctx.rand() < p('mix', 0.25) ? 1 : 0,
      };
    }
    function resize() {
      const n = count(ctx, p('count', 60));
      items = items.slice(0, n);
      while (items.length < n) items.push(spawn(true));
    }
    resize();

    return {
      resize,
      update(dt, t) {
        now = t;
        const wind = p('wind', 0),
          sway = p('sway', 12),
          swayHz = p('swayHz', 0.15);
        for (const d of items) {
          d.y += d.vy * dt * ctx.speed;
          d.x += (wind + Math.sin(t * swayHz * TAU + d.phase) * sway) * dt * ctx.speed;
          d.rot += d.spin * dt;
          if (d.x < -30) d.x += ctx.width + 60;
          else if (d.x > ctx.width + 30) d.x -= ctx.width + 60;
          if (up ? d.y < -30 : d.y > ctx.height + 30) Object.assign(d, spawn(false));
        }
      },
      draw(g, alpha) {
        const twinkle = p('twinkle', 0);
        for (const d of items) {
          // Flicker stays below 2 Hz and ±30 % so candles and embers never read as flashing.
          const flick = twinkle
            ? 1 - twinkle * (0.5 + 0.5 * Math.sin(now * 1.1 * TAU * (0.6 + d.phase / TAU) + d.phase))
            : 1;
          g.globalAlpha = alpha * d.alpha * flick;
          const sprite = sprites[d.tint];
          if (shape === 'geo') {
            // Outlined circle / diamond / hexagon with a faint halo — generic geometry, no console glyphs.
            const sides = [0, 4, 6][Math.floor(d.phase) % 3];
            if (sprite) {
              const s = d.size * 5;
              g.globalAlpha = alpha * d.alpha * 0.35;
              g.drawImage(sprite, d.x - s / 2, d.y - s / 2, s, s);
              g.globalAlpha = alpha * d.alpha;
            }
            g.strokeStyle = colors[d.tint];
            g.lineWidth = 1.4;
            g.beginPath();
            if (!sides) g.arc(d.x, d.y, d.size, 0, TAU);
            else
              for (let k = 0; k <= sides; k++) {
                const a = d.rot + (k / sides) * TAU;
                const x = d.x + Math.cos(a) * d.size,
                  y = d.y + Math.sin(a) * d.size;
                if (k) g.lineTo(x, y);
                else g.moveTo(x, y);
              }
            g.stroke();
          } else if (shape === 'leaf') {
            g.fillStyle = colors[d.tint];
            g.save();
            g.translate(d.x, d.y);
            g.rotate(d.rot);
            g.beginPath();
            g.ellipse(0, 0, d.size * 1.8, d.size * 0.8, 0, 0, TAU);
            g.fill();
            g.restore();
          } else if (sprite) {
            const scale = shape === 'candle' ? 7 : shape === 'bokeh' ? 6 : shape === 'ember' ? 4 : 3;
            const s = d.size * scale;
            g.drawImage(sprite, d.x - s / 2, d.y - s / 2, s, s);
            if (shape === 'candle') {
              g.fillStyle = colors[0];
              g.globalAlpha = alpha * Math.min(1, d.alpha * 1.4) * flick;
              g.beginPath();
              g.ellipse(d.x, d.y, d.size * 0.35, d.size * 0.7, 0, 0, TAU);
              g.fill();
            }
          } else {
            g.fillStyle = colors[d.tint];
            g.beginPath();
            g.arc(d.x, d.y, d.size, 0, TAU);
            g.fill();
          }
        }
      },
    };
  };
}

export const particles = drifters({
  shape: 'glow',
  direction: 'up',
  count: 50,
  fall: 14,
  sway: 8,
  minSize: 1,
  maxSize: 3,
});
export const snowfall = drifters({
  shape: 'flake',
  direction: 'down',
  count: 90,
  fall: 38,
  wind: 14,
  sway: 16,
  swayHz: 0.12,
  minSize: 1,
  maxSize: 3.2,
  minAlpha: 0.35,
  maxAlpha: 0.85,
  color: 'ink',
  color2: 'accent',
  mix: 0.2,
});
export const embers = drifters({
  shape: 'ember',
  direction: 'up',
  count: 55,
  fall: 34,
  sway: 18,
  swayHz: 0.3,
  minSize: 1,
  maxSize: 2.6,
  twinkle: 0.3,
  color: '#fdba74',
  color2: 'accent',
  mix: 0.35,
});
export const leaves = drifters({
  shape: 'leaf',
  direction: 'down',
  count: 22,
  fall: 22,
  wind: 10,
  sway: 26,
  swayHz: 0.1,
  minSize: 2.5,
  maxSize: 5,
  spin: 1.2,
  minAlpha: 0.25,
  maxAlpha: 0.55,
});
export const floatingLights = drifters({
  shape: 'candle',
  direction: 'up',
  count: 14,
  fall: 5,
  sway: 6,
  swayHz: 0.05,
  minSize: 3,
  maxSize: 6,
  twinkle: 0.25,
  minAlpha: 0.35,
  maxAlpha: 0.75,
  mix: 0,
});
