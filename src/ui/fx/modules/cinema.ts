import type {FxModule, Rect} from '../types.ts';
import {TAU, clamp, num, rgba, rng} from '../util.ts';

/**
 * Small "video" tiles that play wherever the page has empty space: procedural, original mini-cinematics
 * (a sunset highway drive, a beach at dusk, a night skyline over water, a rainy neon street) that cut
 * between shots with wipe, flash, whip-pan and panel transitions. No footage, logos or official artwork.
 */

type Shot = (g: CanvasRenderingContext2D, w: number, h: number, t: number, seed: number) => void;
type Transition = 'wipe' | 'flash' | 'whip' | 'panels';

const SUN_TOP = '#ffe08a';
const SUN_LOW = '#ff5fa2';
const NIGHT = '#120a22';

function palm(g: CanvasRenderingContext2D, x: number, base: number, size: number, sway: number) {
  const top = base - size;
  const lean = size * 0.18 + sway * size * 0.05;
  g.lineWidth = Math.max(1, size * 0.05);
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(x, base);
  g.quadraticCurveTo(x + lean * 0.2, base - size * 0.55, x + lean, top);
  g.stroke();
  g.lineWidth = Math.max(1, size * 0.035);
  for (let i = 0; i < 7; i++) {
    const a = -Math.PI / 2 + (i - 3) * 0.48 + sway * 0.12;
    const len = size * (0.42 + (i % 2) * 0.08);
    g.beginPath();
    g.moveTo(x + lean, top);
    g.quadraticCurveTo(
      x + lean + Math.cos(a) * len * 0.6, top + Math.sin(a) * len * 0.6 - size * 0.06,
      x + lean + Math.cos(a) * len, top + Math.sin(a) * len * 0.35 + len * 0.35,
    );
    g.stroke();
  }
}

function skyGradient(g: CanvasRenderingContext2D, h: number, stops: [number, string][]) {
  const grad = g.createLinearGradient(0, 0, 0, h);
  for (const [at, c] of stops) grad.addColorStop(at, c);
  return grad;
}

/** Synthwave-style sun with cut stripes, sitting on the horizon. */
function sun(g: CanvasRenderingContext2D, cx: number, cy: number, r: number, sky: string) {
  const grad = g.createLinearGradient(0, cy - r, 0, cy + r);
  grad.addColorStop(0, SUN_TOP);
  grad.addColorStop(1, SUN_LOW);
  g.fillStyle = grad;
  g.beginPath();
  g.arc(cx, cy, r, 0, TAU);
  g.fill();
  g.fillStyle = sky;
  for (let i = 0; i < 5; i++) {
    const y = cy + r * (0.1 + i * 0.2);
    g.fillRect(cx - r, y, r * 2, r * (0.03 + i * 0.025));
  }
}

const highway: Shot = (g, w, h, t) => {
  const horizon = h * 0.52;
  g.fillStyle = skyGradient(g, horizon, [[0, '#2b1650'], [0.55, '#c2408f'], [1, '#ff9a6b']]);
  g.fillRect(0, 0, w, horizon);
  sun(g, w * 0.5, horizon, h * 0.2, '#e0628e');
  // Distant hills.
  g.fillStyle = '#3a1640';
  g.beginPath();
  g.moveTo(0, horizon);
  for (let x = 0; x <= w; x += w / 12) g.lineTo(x, horizon - h * (0.03 + 0.03 * Math.abs(Math.sin(x * 0.03 + 1))));
  g.lineTo(w, horizon);
  g.fill();
  g.fillStyle = '#1b0d26';
  g.fillRect(0, horizon, w, h - horizon);
  const sway = Math.sin(t * 0.6) * w * 0.015;
  const cx = w * 0.5 + sway;
  // Road.
  g.fillStyle = '#2a1733';
  g.beginPath();
  g.moveTo(cx - w * 0.02, horizon);
  g.lineTo(cx + w * 0.02, horizon);
  g.lineTo(cx + w * 0.62, h);
  g.lineTo(cx - w * 0.62, h);
  g.fill();
  g.strokeStyle = rgba('#ff7ab8', 0.8);
  g.lineWidth = 1.5;
  g.beginPath();
  g.moveTo(cx - w * 0.02, horizon); g.lineTo(cx - w * 0.62, h);
  g.moveTo(cx + w * 0.02, horizon); g.lineTo(cx + w * 0.62, h);
  g.stroke();
  // Lane dashes rushing towards the camera.
  g.fillStyle = rgba('#ffe7b0', 0.85);
  for (let i = 0; i < 6; i++) {
    const p = ((t * 0.55 + i / 6) % 1);
    const y0 = horizon + (h - horizon) * p * p;
    const y1 = horizon + (h - horizon) * Math.min(1, (p + 0.07) ** 2);
    const half = 0.5 + p * 2.5;
    g.fillRect(cx - half, y0, half * 2, y1 - y0);
  }
  // Tail lights of a car ahead.
  const carY = horizon + (h - horizon) * 0.34;
  const carX = cx + Math.sin(t * 0.4) * w * 0.04;
  g.fillStyle = '#12080f';
  g.fillRect(carX - w * 0.05, carY - h * 0.035, w * 0.1, h * 0.05);
  g.fillStyle = rgba('#ff2d55', 0.95);
  g.fillRect(carX - w * 0.045, carY - h * 0.012, w * 0.018, h * 0.012);
  g.fillRect(carX + w * 0.027, carY - h * 0.012, w * 0.018, h * 0.012);
  // Palms passing both shoulders.
  g.strokeStyle = '#0e0614';
  for (let i = 0; i < 4; i++) {
    const p = ((t * 0.32 + i / 4) % 1);
    const size = h * (0.08 + p * p * 0.9);
    const y = horizon + (h - horizon) * p * p;
    const off = w * (0.04 + p * p * 0.75);
    palm(g, cx - off, y, size, Math.sin(t + i));
    palm(g, cx + off, y, size, Math.sin(t * 1.1 + i));
  }
};

const beach: Shot = (g, w, h, t) => {
  const horizon = h * 0.56;
  g.fillStyle = skyGradient(g, horizon, [[0, '#3b1d5e'], [0.6, '#e0568f'], [1, '#ffb070']]);
  g.fillRect(0, 0, w, horizon);
  const sunY = horizon - h * 0.04 + Math.sin(t * 0.05) * h * 0.02;
  g.fillStyle = rgba(SUN_TOP, 0.95);
  g.beginPath();
  g.arc(w * 0.68, sunY, h * 0.11, 0, TAU);
  g.fill();
  // Sea.
  g.fillStyle = skyGradient(g, h, [[0, '#4a1f5c'], [0.56, '#6b2a6e'], [1, '#102a3a']]);
  g.fillRect(0, horizon, w, h - horizon);
  // Glitter column under the sun.
  for (let i = 0; i < 14; i++) {
    const y = horizon + 3 + i * (h - horizon) * 0.055;
    const len = w * (0.03 + 0.05 * Math.abs(Math.sin(t * 2 + i * 1.7)));
    g.fillStyle = rgba('#ffd08a', 0.7 - i * 0.04);
    g.fillRect(w * 0.68 - len / 2 + Math.sin(t * 1.3 + i) * 4, y, len, 1.5);
  }
  // Rolling wave lines.
  g.strokeStyle = rgba('#ffc4e1', 0.35);
  g.lineWidth = 1;
  for (let i = 0; i < 5; i++) {
    const y = horizon + (h - horizon) * (0.2 + i * 0.16);
    g.beginPath();
    for (let x = 0; x <= w; x += 8) g.lineTo(x, y + Math.sin(x * 0.05 + t * 1.5 + i) * 1.5);
    g.stroke();
  }
  // Foam at the shoreline.
  const shore = h * 0.9 + Math.sin(t * 0.9) * h * 0.025;
  g.fillStyle = '#2a1426';
  g.beginPath();
  g.moveTo(0, h);
  for (let x = 0; x <= w; x += 10) g.lineTo(x, shore + Math.sin(x * 0.04 + t) * 3);
  g.lineTo(w, h);
  g.fill();
  g.strokeStyle = rgba('#ffffff', 0.55);
  g.beginPath();
  for (let x = 0; x <= w; x += 10) g.lineTo(x, shore + Math.sin(x * 0.04 + t) * 3);
  g.stroke();
  g.strokeStyle = '#0d0612';
  palm(g, w * 0.14, h * 1.02, h * 0.95, Math.sin(t * 0.8));
  palm(g, w * 0.28, h * 1.02, h * 0.62, Math.sin(t * 0.8 + 1.2));
};

const skyline: Shot = (g, w, h, t, seed) => {
  const water = h * 0.66;
  g.fillStyle = skyGradient(g, water, [[0, '#0b0a24'], [0.7, '#3a1a5a'], [1, '#c2407f']]);
  g.fillRect(0, 0, w, water);
  const rand = rng(seed);
  g.fillStyle = rgba('#ffffff', 0.7);
  for (let i = 0; i < 18; i++) g.fillRect(rand() * w, rand() * water * 0.5, 1, 1);
  const pan = (t * 6) % (w * 0.5);
  // Buildings with flickering windows; drawn twice for a seamless pan.
  const towers: {x: number; bw: number; bh: number}[] = [];
  let x = 0;
  while (x < w * 1.5) {
    const bw = w * (0.04 + rand() * 0.06);
    towers.push({x, bw, bh: h * (0.15 + rand() * 0.38)});
    x += bw + 1;
  }
  const drawCity = (scaleY: number, alpha: number) => {
    for (const tower of towers) {
      const bx = tower.x - pan;
      if (bx > w || bx + tower.bw < 0) continue;
      g.fillStyle = rgba('#090614', alpha);
      g.fillRect(bx, water - tower.bh * scaleY, tower.bw, tower.bh * scaleY);
      for (let wy = 6; wy < tower.bh - 4; wy += 7) {
        for (let wx = 3; wx < tower.bw - 3; wx += 5) {
          const lit = Math.sin(tower.x * 13.1 + wy * 7.7 + wx * 3.3) > 0.45;
          const flick = Math.sin(t * 0.7 + tower.x + wy) > -0.95;
          if (!lit || !flick) continue;
          g.fillStyle = rgba((wx + wy) % 3 ? '#ffd38a' : '#7fe3ff', alpha * 0.8);
          g.fillRect(bx + wx, water - wy * scaleY, 2, 2 * scaleY);
        }
      }
    }
  };
  drawCity(1, 1);
  // Water and wobbly reflection.
  g.fillStyle = '#0c0a1e';
  g.fillRect(0, water, w, h - water);
  g.save();
  g.translate(0, water * 2);
  g.scale(1, -1);
  g.globalAlpha *= 0.35;
  drawCity(1, 1);
  g.restore();
  g.fillStyle = rgba('#0c0a1e', 0.35);
  for (let y = water; y < h; y += 3) g.fillRect(Math.sin(y * 0.4 + t * 2) * 3, y, w, 1);
  // Bridge with traffic light-trails.
  const bridge = water - h * 0.05;
  g.strokeStyle = rgba('#ff7ab8', 0.55);
  g.lineWidth = 1;
  g.beginPath(); g.moveTo(0, bridge); g.lineTo(w, bridge); g.stroke();
  for (let i = 0; i < 7; i++) {
    const p = (t * 0.12 + i / 7) % 1;
    g.fillStyle = rgba(i % 2 ? '#ffffff' : '#ff3b5c', 0.9);
    const cx = i % 2 ? p * w : w - p * w;
    g.fillRect(cx - 5, bridge - 2, 10, 1.6);
  }
};

const neonStreet: Shot = (g, w, h, t, seed) => {
  g.fillStyle = skyGradient(g, h, [[0, '#0a0718'], [0.5, '#180c2a'], [1, '#0a0614']]);
  g.fillRect(0, 0, w, h);
  const vx = w * 0.5, vy = h * 0.46;
  const rand = rng(seed + 7);
  const colors = ['#ff4fa3', '#4ff3ff', '#ffb347', '#b78cff'];
  // Neon signs on both facades, in one-point perspective, drifting towards the camera.
  for (let i = 0; i < 10; i++) {
    const p = (t * 0.08 + i / 10) % 1;
    const s = 0.15 + p * 1.1;
    const side = i % 2 ? 1 : -1;
    const sx = vx + side * w * (0.08 + p * 0.55);
    const sy = vy - h * (0.05 + rand() * 0.28) * s;
    const c = colors[i % colors.length];
    const on = Math.sin(t * 3 + i * 5) > -0.85;
    g.strokeStyle = rgba(c, on ? 0.9 : 0.25);
    g.lineWidth = Math.max(1, 1.6 * s);
    if (i % 3 === 0) {
      g.beginPath(); g.arc(sx, sy, 7 * s, 0, TAU); g.stroke();
    } else {
      g.strokeRect(sx - 12 * s, sy - 5 * s, 24 * s, 10 * s);
    }
    // Wet-street reflection.
    g.fillStyle = rgba(c, on ? 0.18 : 0.05);
    g.fillRect(sx - 4 * s, h - (h - vy) * (1 - p) * 0.6, 8 * s, (h - vy) * 0.5 * s);
  }
  // Street.
  g.strokeStyle = rgba('#ff7ab8', 0.25);
  g.beginPath();
  g.moveTo(vx, vy); g.lineTo(0, h);
  g.moveTo(vx, vy); g.lineTo(w, h);
  g.stroke();
  // Oncoming headlights.
  const p = (t * 0.25) % 1;
  const hy = vy + (h - vy) * p * p;
  const spread = 4 + p * w * 0.08;
  g.fillStyle = rgba('#fff6d8', 0.4 + p * 0.5);
  g.beginPath(); g.arc(vx - spread, hy, 1 + p * 4, 0, TAU); g.arc(vx + spread, hy, 1 + p * 4, 0, TAU); g.fill();
  // Rain.
  g.strokeStyle = rgba('#c9e8ff', 0.28);
  g.lineWidth = 1;
  g.beginPath();
  for (let i = 0; i < 40; i++) {
    const rx = (rand() * w + t * 30) % w;
    const ry = (rand() * h + t * 260) % h;
    g.moveTo(rx, ry); g.lineTo(rx - 2, ry + 9);
  }
  g.stroke();
};

export const SHOTS: readonly Shot[] = [highway, beach, skyline, neonStreet];
export const TRANSITIONS: readonly Transition[] = ['wipe', 'flash', 'whip', 'panels'];
export const TRANSITION_S = 0.8;

interface Tile extends Rect {
  alpha: number;
  target: number;
  shot: number;
  prev: number;
  cutAt: number;
  nextCut: number;
  transition: Transition;
  seed: number;
}

function roundedPath(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

export const cinemaClips: FxModule = ctx => {
  const shotLength = num(ctx, 'shot', 9);
  const radius = num(ctx, 'radius', 12);
  let tiles: Tile[] = [];
  let version = -1;
  let clock = 0;
  let seq = 0;
  let grain: CanvasImageSource | null | undefined;

  function cutTo(tile: Tile, at: number) {
    tile.prev = tile.shot;
    tile.shot = (tile.shot + 1) % SHOTS.length;
    tile.cutAt = at;
    tile.transition = TRANSITIONS[(tile.seed + tile.shot) % TRANSITIONS.length];
    tile.nextCut = at + shotLength * (0.8 + ctx.rand() * 0.5);
  }

  function syncTiles() {
    const next = ctx.space?.tiles ?? [];
    const kept: Tile[] = [];
    for (const rect of next) {
      const cx = rect.x + rect.w / 2, cy = rect.y + rect.h / 2;
      const match = tiles.find(tile => tile.target > 0 && !kept.includes(tile) &&
        Math.hypot(tile.x + tile.w / 2 - cx, tile.y + tile.h / 2 - cy) < 60 && Math.abs(tile.w - rect.w) < 80);
      if (match) {
        Object.assign(match, rect);
        kept.push(match);
      } else {
        const id = seq++;
        const shot = id % SHOTS.length;
        kept.push({...rect, alpha: 0, target: 1, shot, prev: shot, cutAt: -10, nextCut: clock + shotLength * (0.5 + ctx.rand()), transition: 'wipe', seed: id});
      }
    }
    for (const tile of tiles) if (!kept.includes(tile)) tile.target = 0;
    tiles = [...kept, ...tiles.filter(tile => !kept.includes(tile) && tile.alpha > 0)];
  }

  function drawTransition(g: CanvasRenderingContext2D, tile: Tile, p: number, t: number) {
    const {w, h} = tile;
    const from = SHOTS[tile.prev], to = SHOTS[tile.shot];
    const ease = p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2;
    if (tile.transition === 'flash') {
      (ease < 0.5 ? from : to)(g, w, h, t, tile.seed);
      g.fillStyle = rgba('#ffe3f0', 1 - Math.abs(ease - 0.5) * 2);
      g.fillRect(0, 0, w, h);
    } else if (tile.transition === 'whip') {
      g.save(); g.translate(-ease * w, 0); from(g, w, h, t, tile.seed); g.restore();
      g.save(); g.translate((1 - ease) * w, 0); to(g, w, h, t, tile.seed); g.restore();
      g.fillStyle = rgba('#ffffff', Math.sin(p * Math.PI) * 0.35);
      for (let y = 0; y < h; y += 4) g.fillRect(0, y, w, 1);
    } else if (tile.transition === 'panels') {
      from(g, w, h, t, tile.seed);
      for (let i = 0; i < 3; i++) {
        const local = clamp((p - i * 0.15) / 0.55);
        const k = 1 - (1 - local) ** 3;
        if (k <= 0) continue;
        g.save();
        g.beginPath();
        g.rect(i * w / 3, 0, w / 3 + 1, h * k);
        g.clip();
        to(g, w, h, t, tile.seed);
        g.restore();
        g.fillStyle = rgba(i === 1 ? '#4ff3ff' : '#ff4fa3', 0.8 * (1 - local));
        g.fillRect(i * w / 3, h * k - 2, w / 3, 2);
      }
    } else {
      from(g, w, h, t, tile.seed);
      const edge = -h * 0.4 + ease * (w + h * 0.8);
      g.save();
      g.beginPath();
      g.moveTo(0, 0); g.lineTo(edge, 0); g.lineTo(edge - h * 0.4, h); g.lineTo(0, h);
      g.closePath();
      g.clip();
      to(g, w, h, t, tile.seed);
      g.restore();
      g.strokeStyle = rgba('#ffb38a', 0.9);
      g.lineWidth = 3;
      g.beginPath(); g.moveTo(edge, 0); g.lineTo(edge - h * 0.4, h); g.stroke();
    }
  }

  function paintTile(g: CanvasRenderingContext2D, tile: Tile, alpha: number) {
    const {x, y, w, h} = tile;
    g.save();
    g.globalAlpha = alpha;
    g.translate(x, y);
    roundedPath(g, 0, 0, w, h, radius);
    g.save();
    g.clip();
    const since = clock - tile.cutAt;
    if (since < TRANSITION_S) drawTransition(g, tile, since / TRANSITION_S, clock);
    else SHOTS[tile.shot](g, w, h, clock, tile.seed);
    // Cinematic letterbox, grain and inner vignette make each tile read as footage.
    g.fillStyle = '#000000';
    g.fillRect(0, 0, w, h * 0.07);
    g.fillRect(0, h * 0.93, w, h * 0.07);
    if (grain === undefined) {
      const r = rng(99);
      grain = ctx.sprite(96, 96, sg => {
        for (let i = 0; i < 900; i++) {
          sg.fillStyle = r() < 0.5 ? 'rgba(255,255,255,.5)' : 'rgba(0,0,0,.5)';
          sg.fillRect(r() * 96, r() * 96, 1, 1);
        }
      });
    }
    if (grain) {
      g.globalAlpha = alpha * 0.18;
      const ox = -((clock * 977) % 96), oy = -((clock * 613) % 96);
      for (let gx = ox; gx < w; gx += 96) for (let gy = oy; gy < h; gy += 96) g.drawImage(grain, gx, gy);
      g.globalAlpha = alpha;
    }
    const vignette = g.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.max(w, h) * 0.7);
    vignette.addColorStop(0, 'rgba(0,0,0,0)');
    vignette.addColorStop(1, 'rgba(0,0,0,.45)');
    g.fillStyle = vignette;
    g.fillRect(0, 0, w, h);
    // Playback chrome: blinking dot and running timecode.
    const fontSize = Math.max(9, Math.round(h * 0.07));
    if (Math.floor(clock * 1.2) % 2 === 0) {
      g.fillStyle = '#ff3b5c';
      g.beginPath(); g.arc(w - fontSize * 4.6, h * 0.035 + fontSize * 0.1, fontSize * 0.3, 0, TAU); g.fill();
    }
    const secs = Math.floor(since);
    g.font = `600 ${fontSize}px ui-monospace, SFMono-Regular, Menlo, monospace`;
    g.textBaseline = 'middle';
    g.fillStyle = 'rgba(255,255,255,.8)';
    g.fillText(`00:${String(secs % 60).padStart(2, '0')}`, w - fontSize * 4, h * 0.035 + fontSize * 0.1);
    g.restore();
    roundedPath(g, 0.5, 0.5, w - 1, h - 1, radius);
    g.lineWidth = 1;
    g.strokeStyle = rgba(ctx.palette.accent, 0.55);
    g.stroke();
    roundedPath(g, -2.5, -2.5, w + 5, h + 5, radius + 3);
    g.strokeStyle = rgba(ctx.palette.secondary, 0.18);
    g.lineWidth = 3;
    g.stroke();
    g.restore();
  }

  return {
    update(dt) {
      clock += dt * ctx.speed;
      const current = ctx.space?.version ?? 0;
      if (current !== version) { version = current; syncTiles(); }
      const fade = dt / 0.7;
      for (const tile of tiles) {
        tile.alpha += clamp(tile.target - tile.alpha, -fade, fade);
        if (tile.target > 0 && clock >= tile.nextCut) cutTo(tile, clock);
      }
      tiles = tiles.filter(tile => tile.target > 0 || tile.alpha > 0);
    },
    draw(g, alpha) {
      for (const tile of tiles) if (tile.alpha > 0.01) paintTile(g, tile, alpha * tile.alpha);
    },
    trigger(name) {
      if (name === 'scene-enter' || name === 'lecture-start' || name === 'transition') {
        for (const tile of tiles) if (tile.target > 0) cutTo(tile, clock);
      }
    },
  };
};
