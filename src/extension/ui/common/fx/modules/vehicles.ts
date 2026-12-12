import {TAU, rgba} from '../util.ts';

/**
 * Original, procedural vehicle and character silhouettes for the coastal-crime scenes: a low wedge
 * sports car (convertible, coupe or police cruiser), its rear view, a speedboat and an outlaw duo.
 * Everything is drawn from simple paths; no footage, logos or official artwork.
 */

export interface CarStyle {
  body: string;
  trim?: string;
  /** 0 = empty, 1 = driver, 2 = driver and passenger (convertible only shows heads). */
  people?: 0 | 1 | 2;
  roof?: boolean;
  police?: boolean;
  lights?: boolean;
  /** Wheel spin and hair motion clock. */
  t: number;
}

function wheel(g: CanvasRenderingContext2D, cx: number, cy: number, r: number, spin: number) {
  g.fillStyle = '#07050b';
  g.beginPath();
  g.arc(cx, cy, r, 0, TAU);
  g.fill();
  g.fillStyle = '#2b2733';
  g.beginPath();
  g.arc(cx, cy, r * 0.62, 0, TAU);
  g.fill();
  g.strokeStyle = 'rgba(220,220,235,.55)';
  g.lineWidth = Math.max(0.8, r * 0.09);
  g.beginPath();
  for (let i = 0; i < 5; i++) {
    const a = spin + (i / 5) * TAU;
    g.moveTo(cx, cy);
    g.lineTo(cx + Math.cos(a) * r * 0.58, cy + Math.sin(a) * r * 0.58);
  }
  g.stroke();
}

/** Flowing long hair: a few wavy strands trailing behind a head (dir -1 trails left). */
function hair(g: CanvasRenderingContext2D, x: number, y: number, r: number, t: number, dir: number, wind: number) {
  g.lineCap = 'round';
  g.lineWidth = Math.max(1, r * 0.55);
  for (let i = 0; i < 3; i++) {
    const len = r * (2.2 + i * 0.5) * (0.6 + wind * 0.6);
    const wave = Math.sin(t * 6 + i * 1.7) * r * 0.35 * wind;
    g.beginPath();
    g.moveTo(x, y - r * 0.4 + i * r * 0.35);
    g.quadraticCurveTo(x + dir * len * 0.5, y + i * r * 0.4 + wave, x + dir * len, y + r * (0.2 + i * 0.5) - wave);
    g.stroke();
  }
}

/** Side-view sports car facing right; `x` is the rear edge, `ground` the road line, `len` its length. */
export function sportsCar(g: CanvasRenderingContext2D, x: number, ground: number, len: number, s: CarStyle) {
  const L = (f: number) => x + f * len;
  const Y = (f: number) => ground - f * len;
  const r = len * 0.085;
  const roof = s.roof || s.police;
  // Ground shadow.
  g.fillStyle = 'rgba(0,0,0,.45)';
  g.beginPath();
  g.ellipse(L(0.5), ground, len * 0.52, len * 0.025, 0, 0, TAU);
  g.fill();
  // Headlight beam.
  if (s.lights) {
    const beam = g.createLinearGradient(L(1), 0, L(1.9), 0);
    beam.addColorStop(0, 'rgba(255,246,216,.55)');
    beam.addColorStop(1, 'rgba(255,246,216,0)');
    g.fillStyle = beam;
    g.beginPath();
    g.moveTo(L(0.99), Y(0.13));
    g.lineTo(L(1.9), Y(0.2));
    g.lineTo(L(1.9), Y(-0.02));
    g.closePath();
    g.fill();
  }
  // People sit behind the windshield, drawn first so the door line covers their bodies.
  const people = roof ? 0 : (s.people ?? 0);
  if (people > 0) {
    g.fillStyle = '#0a0610';
    g.strokeStyle = '#0a0610';
    const hr = len * 0.035;
    // Driver: short hair, shoulders.
    g.beginPath();
    g.ellipse(L(0.5), Y(0.29), len * 0.05, len * 0.04, 0, 0, TAU);
    g.fill();
    g.beginPath();
    g.arc(L(0.5), Y(0.36), hr, 0, TAU);
    g.fill();
    if (people > 1) {
      g.beginPath();
      g.ellipse(L(0.36), Y(0.28), len * 0.045, len * 0.035, 0, 0, TAU);
      g.fill();
      g.beginPath();
      g.arc(L(0.36), Y(0.345), hr * 0.92, 0, TAU);
      g.fill();
      hair(g, L(0.35), Y(0.345), hr * 0.7, s.t, -1, 1);
    }
  }
  // Body: a low wedge with a long hood.
  g.fillStyle = s.body;
  g.beginPath();
  g.moveTo(L(0.01), Y(0.07));
  g.lineTo(L(0.0), Y(0.17));
  g.lineTo(L(0.05), Y(0.23));
  g.lineTo(L(0.3), Y(0.245));
  if (roof) {
    g.quadraticCurveTo(L(0.4), Y(0.37), L(0.52), Y(0.36));
    g.lineTo(L(0.66), Y(0.25));
  } else {
    g.lineTo(L(0.6), Y(0.245));
    g.lineTo(L(0.64), Y(0.33));
    g.lineTo(L(0.66), Y(0.33));
    g.lineTo(L(0.64), Y(0.24));
  }
  g.lineTo(L(0.95), Y(0.175));
  g.lineTo(L(1.0), Y(0.12));
  g.lineTo(L(0.99), Y(0.06));
  g.closePath();
  g.fill();
  // Glass.
  g.fillStyle = s.police ? 'rgba(130,170,220,.35)' : 'rgba(150,220,255,.28)';
  g.beginPath();
  if (roof) {
    g.moveTo(L(0.33), Y(0.25));
    g.quadraticCurveTo(L(0.41), Y(0.345), L(0.51), Y(0.34));
    g.lineTo(L(0.62), Y(0.255));
    g.closePath();
  } else {
    g.moveTo(L(0.605), Y(0.25));
    g.lineTo(L(0.638), Y(0.322));
    g.lineTo(L(0.65), Y(0.322));
    g.lineTo(L(0.628), Y(0.25));
    g.closePath();
  }
  g.fill();
  if (s.police) {
    g.fillStyle = '#e8ecf4';
    g.fillRect(L(0.3), Y(0.2), len * 0.36, len * 0.11);
    g.fillStyle = s.body;
    g.font = `700 ${Math.max(5, len * 0.05)}px system-ui, sans-serif`;
    g.textBaseline = 'middle';
    g.fillText('POLICE', L(0.33), Y(0.145));
    const on = Math.floor(s.t * 8) % 2 === 0;
    for (const [fx, hex, lit] of [
      [0.4, '#ff2d55', on],
      [0.48, '#2d8cff', !on],
    ] as const) {
      g.fillStyle = lit ? hex : rgba(hex, 0.3);
      g.fillRect(L(fx), Y(0.385), len * 0.07, len * 0.025);
      if (lit) {
        const glow = g.createRadialGradient(L(fx + 0.035), Y(0.375), 0, L(fx + 0.035), Y(0.375), len * 0.5);
        glow.addColorStop(0, rgba(hex, 0.55));
        glow.addColorStop(1, rgba(hex, 0));
        g.fillStyle = glow;
        g.fillRect(L(fx + 0.035) - len * 0.5, Y(0.375) - len * 0.5, len, len);
      }
    }
  }
  // Beltline highlight.
  g.strokeStyle = rgba(s.trim ?? '#ffb38a', 0.75);
  g.lineWidth = Math.max(0.8, len * 0.008);
  g.beginPath();
  g.moveTo(L(0.04), Y(0.205));
  g.lineTo(L(0.3), Y(0.22));
  g.lineTo(L(0.95), Y(0.16));
  g.stroke();
  // Lights.
  g.fillStyle = '#fff6d8';
  g.fillRect(L(0.955), Y(0.15), len * 0.04, len * 0.018);
  g.fillStyle = '#ff2d55';
  g.fillRect(L(0.0), Y(0.17), len * 0.025, len * 0.03);
  // Wheels with arches.
  const spin = s.t * 14;
  g.fillStyle = '#05030a';
  for (const fx of [0.2, 0.8]) {
    g.beginPath();
    g.arc(L(fx), ground - r, r * 1.18, Math.PI, 0);
    g.fill();
  }
  wheel(g, L(0.2), ground - r, r, spin);
  wheel(g, L(0.8), ground - r, r, spin);
}

/** The same car seen from behind (chase-cam), with a full-width light bar and the duo in the seats. */
export function carRear(g: CanvasRenderingContext2D, cx: number, base: number, w: number, t: number, body = '#1a0f24') {
  const h = w * 0.36;
  g.fillStyle = 'rgba(0,0,0,.5)';
  g.beginPath();
  g.ellipse(cx, base, w * 0.58, h * 0.12, 0, 0, TAU);
  g.fill();
  // Tyres.
  g.fillStyle = '#050307';
  g.fillRect(cx - w * 0.47, base - h * 0.32, w * 0.16, h * 0.32);
  g.fillRect(cx + w * 0.31, base - h * 0.32, w * 0.16, h * 0.32);
  // Heads above the rear deck: driver left (short hair), passenger right (long hair in the wind).
  const hr = w * 0.07;
  g.fillStyle = '#0a0610';
  g.strokeStyle = '#0a0610';
  g.beginPath();
  g.arc(cx - w * 0.16, base - h * 1.12, hr, 0, TAU);
  g.fill();
  g.beginPath();
  g.ellipse(cx - w * 0.16, base - h * 0.88, hr * 1.6, hr * 0.9, 0, 0, TAU);
  g.fill();
  g.beginPath();
  g.arc(cx + w * 0.16, base - h * 1.08, hr * 0.92, 0, TAU);
  g.fill();
  g.beginPath();
  g.ellipse(cx + w * 0.16, base - h * 0.86, hr * 1.4, hr * 0.85, 0, 0, TAU);
  g.fill();
  hair(g, cx + w * 0.17, base - h * 1.06, hr * 0.6, t, 1, 0.8);
  // Windshield frame seen through.
  g.strokeStyle = rgba('#9fdcff', 0.35);
  g.lineWidth = Math.max(1, w * 0.012);
  g.beginPath();
  g.moveTo(cx - w * 0.36, base - h * 0.72);
  g.lineTo(cx - w * 0.3, base - h * 1.2);
  g.lineTo(cx + w * 0.3, base - h * 1.2);
  g.lineTo(cx + w * 0.36, base - h * 0.72);
  g.stroke();
  // Body.
  g.fillStyle = body;
  g.beginPath();
  g.moveTo(cx - w * 0.5, base - h * 0.15);
  g.lineTo(cx - w * 0.48, base - h * 0.62);
  g.quadraticCurveTo(cx - w * 0.44, base - h * 0.8, cx - w * 0.32, base - h * 0.8);
  g.lineTo(cx + w * 0.32, base - h * 0.8);
  g.quadraticCurveTo(cx + w * 0.44, base - h * 0.8, cx + w * 0.48, base - h * 0.62);
  g.lineTo(cx + w * 0.5, base - h * 0.15);
  g.closePath();
  g.fill();
  // Light bar with glow, brake pulse now and then.
  const brake = Math.sin(t * 0.9) > 0.75 ? 1 : 0.65;
  const glow = g.createRadialGradient(cx, base - h * 0.55, 0, cx, base - h * 0.55, w * 0.9);
  glow.addColorStop(0, rgba('#ff2d55', 0.35 * brake));
  glow.addColorStop(1, rgba('#ff2d55', 0));
  g.fillStyle = glow;
  g.fillRect(cx - w * 0.9, base - h * 1.45, w * 1.8, h * 1.8);
  g.fillStyle = rgba('#ff3b5c', brake);
  g.fillRect(cx - w * 0.44, base - h * 0.6, w * 0.88, h * 0.07);
  g.fillStyle = '#0b0710';
  g.fillRect(cx - w * 0.14, base - h * 0.42, w * 0.28, h * 0.12);
  // Exhaust tips.
  g.fillStyle = '#3a3440';
  g.beginPath();
  g.arc(cx - w * 0.3, base - h * 0.2, w * 0.025, 0, TAU);
  g.arc(cx + w * 0.3, base - h * 0.2, w * 0.025, 0, TAU);
  g.fill();
}

/** A planing speedboat facing right, hull at `water`, with two silhouettes aboard. */
export function speedboat(g: CanvasRenderingContext2D, x: number, water: number, len: number, t: number) {
  const L = (f: number) => x + f * len;
  const Y = (f: number) => water - f * len;
  const tilt = -0.06 + Math.sin(t * 2.4) * 0.015;
  g.save();
  g.translate(L(0.5), water);
  g.rotate(tilt);
  g.translate(-L(0.5), -water);
  g.fillStyle = '#0a0610';
  g.beginPath();
  g.arc(L(0.48), Y(0.2), len * 0.03, 0, TAU);
  g.fill();
  g.fillRect(L(0.45), Y(0.17), len * 0.06, len * 0.08);
  g.beginPath();
  g.arc(L(0.34), Y(0.19), len * 0.028, 0, TAU);
  g.fill();
  g.fillRect(L(0.31), Y(0.16), len * 0.055, len * 0.07);
  hair(g, L(0.335), Y(0.19), len * 0.02, t, -1, 1);
  g.fillStyle = 'rgba(150,220,255,.4)';
  g.beginPath();
  g.moveTo(L(0.55), Y(0.09));
  g.lineTo(L(0.6), Y(0.17));
  g.lineTo(L(0.63), Y(0.09));
  g.closePath();
  g.fill();
  g.fillStyle = '#f2e8f4';
  g.beginPath();
  g.moveTo(L(0), Y(0.1));
  g.lineTo(L(0.7), Y(0.1));
  g.lineTo(L(1), Y(0.04));
  g.lineTo(L(0.82), Y(-0.02));
  g.lineTo(L(0.04), Y(-0.02));
  g.closePath();
  g.fill();
  g.fillStyle = '#ff4fa3';
  g.fillRect(L(0.02), Y(0.045), len * 0.78, len * 0.022);
  g.fillStyle = '#4ff3ff';
  g.fillRect(L(0.02), Y(0.02), len * 0.7, len * 0.012);
  g.restore();
}

export type Figure = 'him' | 'her';

/** Standing figure silhouette with a sunset rim light on one side. `h` is full height. */
export function figure(
  g: CanvasRenderingContext2D,
  x: number,
  ground: number,
  h: number,
  kind: Figure,
  t: number,
  rim: string,
) {
  const shoulder = kind === 'him' ? h * 0.13 : h * 0.1;
  const hip = kind === 'him' ? h * 0.09 : h * 0.1;
  const waist = kind === 'him' ? h * 0.085 : h * 0.065;
  const headR = h * 0.065;
  const neckY = ground - h * 0.83;
  const waistY = ground - h * 0.55;
  const hipY = ground - h * 0.47;
  const breathe = Math.sin(t * 1.4) * h * 0.004;
  g.fillStyle = '#0a0610';
  g.beginPath();
  // Legs.
  g.moveTo(x - hip, hipY);
  g.lineTo(x - hip * 0.75, ground);
  g.lineTo(x - hip * 0.15, ground);
  g.lineTo(x, hipY + h * 0.08);
  g.lineTo(x + hip * 0.15, ground);
  g.lineTo(x + hip * 0.75, ground);
  g.lineTo(x + hip, hipY);
  // Torso.
  g.lineTo(x + waist, waistY);
  g.lineTo(x + shoulder, neckY + h * 0.03 + breathe);
  g.lineTo(x - shoulder, neckY + h * 0.03 + breathe);
  g.lineTo(x - waist, waistY);
  g.closePath();
  g.fill();
  // Arms: him crossed-ish at sides, her one hand on hip.
  g.lineCap = 'round';
  g.lineWidth = h * (kind === 'him' ? 0.05 : 0.038);
  g.strokeStyle = '#0a0610';
  g.beginPath();
  g.moveTo(x - shoulder * 0.9, neckY + h * 0.05);
  g.lineTo(x - shoulder * 1.05, waistY + h * 0.02);
  g.lineTo(x - shoulder * (kind === 'him' ? 0.95 : 1.0), hipY + h * 0.04);
  g.moveTo(x + shoulder * 0.9, neckY + h * 0.05);
  if (kind === 'her') {
    g.lineTo(x + shoulder * 1.55, waistY - h * 0.02);
    g.lineTo(x + hip * 0.95, hipY - h * 0.01);
  } else {
    g.lineTo(x + shoulder * 1.05, waistY + h * 0.02);
    g.lineTo(x + shoulder * 0.95, hipY + h * 0.04);
  }
  g.stroke();
  // Neck and head.
  g.fillRect(x - headR * 0.4, neckY - headR * 0.6, headR * 0.8, headR);
  g.beginPath();
  g.arc(x, neckY - headR * 1.2, headR, 0, TAU);
  g.fill();
  if (kind === 'her') {
    // Long hair falling past the shoulders, moving in the sea breeze.
    const sway = Math.sin(t * 1.3) * headR * 0.4;
    g.beginPath();
    g.moveTo(x - headR * 1.05, neckY - headR * 1.4);
    g.quadraticCurveTo(x - headR * 1.6 + sway, neckY + h * 0.05, x - headR * 1.3 + sway * 1.5, neckY + h * 0.12);
    g.lineTo(x - headR * 0.2, neckY + h * 0.02);
    g.lineTo(x + headR * 0.9, neckY - headR * 0.6);
    g.quadraticCurveTo(x + headR * 1.2, neckY - headR * 2.4, x - headR * 0.1, neckY - headR * 2.3);
    g.closePath();
    g.fill();
    // Hoop earring catching the light.
    g.strokeStyle = rgba('#ffd27a', 0.9);
    g.lineWidth = Math.max(0.8, h * 0.006);
    g.beginPath();
    g.arc(x + headR * 0.75, neckY - headR * 0.6, headR * 0.28, 0, TAU);
    g.stroke();
  } else {
    // Short cropped hair and a light beard line.
    g.beginPath();
    g.ellipse(x - headR * 0.1, neckY - headR * 1.75, headR * 1.05, headR * 0.6, -0.15, Math.PI, 0);
    g.fill();
  }
  // Rim light down the sun-facing (right) edge.
  g.strokeStyle = rgba(rim, 0.85);
  g.lineWidth = Math.max(1, h * 0.008);
  g.beginPath();
  g.arc(x, neckY - headR * 1.2, headR, -Math.PI * 0.45, Math.PI * 0.3);
  g.moveTo(x + shoulder, neckY + h * 0.035 + breathe);
  g.lineTo(x + waist, waistY);
  g.lineTo(x + hip, hipY);
  g.lineTo(x + hip * 0.75, ground);
  g.stroke();
}

/** Small five-point star path for HUD-style heat meters. */
export function starPath(g: CanvasRenderingContext2D, cx: number, cy: number, r: number) {
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const rr = i % 2 ? r * 0.45 : r;
    g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
  }
  g.closePath();
}
