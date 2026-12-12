import test from 'node:test';
import assert from 'node:assert/strict';
import {ThemeFxEngine, LEVEL_PROFILE, CROSSFADE_MS, POOR_WINDOW_MS} from '../../src/extension/ui/common/fx/engine.ts';
import {MODULES} from '../../src/extension/ui/common/fx/modules/index.ts';
import {MODULE_IDS} from '../../src/extension/ui/common/fx/types.ts';
import {validateScene} from '../../src/extension/ui/common/fx/scene-schema.ts';
import {sceneFor, paletteFor} from '../../src/extension/ui/common/fx/scenes.ts';
import {THEME_SKINS} from '../../src/extension/ui/common/theme-skins.ts';
import {normalizePrefs, resolveReadingAppearance} from '../../src/extension/ui/common/reading-prefs.ts';
import {rng} from '../../src/extension/ui/common/fx/util.ts';

/** A 2D context stand-in: records calls, returns gradient/pattern stubs, rejects non-finite geometry. */
function fakeContext(log = {calls: 0, nonFinite: []}) {
  const gradient = {addColorStop() {}};
  return new Proxy(
    {log},
    {
      get(target, key) {
        if (key in target) return target[key];
        if (key === 'createLinearGradient' || key === 'createRadialGradient') return () => gradient;
        if (key === 'createPattern') return () => ({});
        return (...args) => {
          log.calls++;
          if (args.some(a => typeof a === 'number' && !Number.isFinite(a))) log.nonFinite.push(String(key));
        };
      },
      set(target, key, value) {
        target[key] = value;
        return true;
      },
    },
  );
}

function harness({surface = 'player', size = {width: 1280, height: 800}, dpr = 2, onDegrade, buffer} = {}) {
  const frames = [];
  const timers = [];
  const cancelled = new Set();
  let id = 0,
    now = 0,
    rafRequests = 0;
  const g = fakeContext();
  const canvas = {width: 0, height: 0, getContext: () => g};
  const engine = new ThemeFxEngine({
    canvas,
    surface,
    size: () => size,
    dpr: () => dpr,
    sprite: () => null,
    onDegrade,
    buffer: buffer ?? (() => null),
    raf: cb => {
      rafRequests++;
      frames.push({id: ++id, cb});
      return id;
    },
    caf: n => cancelled.add(n),
    timeout: (cb, ms) => {
      timers.push({id: ++id, due: now + ms, cb});
      return id;
    },
    clearTimeout: n => cancelled.add(n),
  });
  /** Fires timers due by `time`, then pending rAF callbacks — like one display refresh at `time`. */
  function tick(time) {
    now = time;
    for (const t of timers.splice(0)) {
      if (cancelled.has(t.id)) continue;
      if (t.due <= time) t.cb();
      else timers.push(t);
    }
    const due = frames.splice(0).filter(f => !cancelled.has(f.id));
    for (const f of due) f.cb(time);
    return due.length;
  }
  const live = list => list.filter(f => !cancelled.has(f.id)).length;
  return {engine, canvas, g, tick, pending: () => live(frames) + live(timers), rafRequests: () => rafRequests};
}

const skin = THEME_SKINS.find(s => s.id === 'gotham-noir');
const scene = sceneFor(skin.id);
const palette = paletteFor(skin);

test('registry exposes exactly the declared modules', () => {
  assert.deepEqual(Object.keys(MODULES).sort(), [...MODULE_IDS].sort());
});

test('every module renders finite geometry, resizes, and accepts triggers', () => {
  for (const id of MODULE_IDS) {
    const log = {calls: 0, nonFinite: []};
    const g = fakeContext(log);
    const ctx = {
      width: 1280,
      height: 800,
      density: 1,
      speed: 1,
      params: {},
      palette,
      rand: rng(7),
      pointer: {x: 640, y: 300, active: true},
      state: {playing: true},
      sprite: () => null,
    };
    const fx = MODULES[id](ctx);
    for (let i = 1; i <= 90; i++) {
      fx.update(1 / 30, i / 30);
      if (i === 30) fx.trigger?.('scene-enter');
      if (i === 45) {
        ctx.width = 390;
        ctx.height = 844;
        fx.resize?.();
      }
      fx.draw(g, 0.8);
    }
    assert.deepEqual(log.nonFinite, [], `${id} produced non-finite drawing arguments`);
  }
});

test('particle counts scale with density so Low draws less than Full', () => {
  const draws = density => {
    const log = {calls: 0, nonFinite: []};
    const fx = MODULES.snowfall({
      width: 1280,
      height: 800,
      density,
      speed: 1,
      params: {},
      palette,
      rand: rng(3),
      pointer: {x: 0, y: 0, active: false},
      state: {playing: false},
      sprite: () => null,
    });
    fx.draw(fakeContext(log), 1);
    return log.calls;
  };
  assert.ok(draws(0.5 * 0.6) < draws(1 * 0.6));
  assert.equal(draws(0), 0);
});

test('engine starts with a scene, throttles Low to 30 fps, and caps devicePixelRatio per level', () => {
  const {engine, canvas, tick} = harness({dpr: 3});
  assert.equal(engine.running, false, 'no scene → no loop');
  engine.setScene(scene, palette);
  assert.equal(engine.running, true);
  assert.equal(canvas.width, 1280 * LEVEL_PROFILE.low.dprCap);
  for (let t = 0; t <= 1000; t += 1000 / 60) tick(t);
  assert.ok(engine.frames >= 29 && engine.frames <= 32, `low drew ${engine.frames} frames in 1s`);
  engine.setLevel('full');
  assert.equal(canvas.width, 1280 * LEVEL_PROFILE.full.dprCap);
  const before = engine.frames;
  for (let t = 2000; t <= 3000; t += 1000 / 60) tick(t);
  assert.ok(engine.frames - before >= 58, 'full runs at display rate');
});

test('Low sleeps on a timer between frames instead of waking every vsync', () => {
  const low = harness();
  low.engine.setScene(scene, palette);
  for (let t = 0; t <= 1000; t += 1000 / 60) low.tick(t);
  assert.ok(low.rafRequests() <= 34, `low requested ${low.rafRequests()} animation frames in 1s`);
  assert.ok(low.engine.frames >= 29, 'still draws ~30 fps');

  const full = harness();
  full.engine.setLevel('full');
  full.engine.setScene(scene, palette);
  for (let t = 0; t <= 1000; t += 1000 / 60) full.tick(t);
  assert.ok(full.rafRequests() >= 58);
});

test('soft layers render into a low-res buffer at most ~15 times a second', () => {
  const softCalls = {count: 0};
  const softCtx = fakeContext();
  const buffer = (w, h) => ({
    width: w,
    height: h,
    getContext: () => new Proxy(softCtx, {get: (t, k) => (k === 'clearRect' ? () => softCalls.count++ : t[k])}),
  });
  const {engine, tick} = harness({buffer});
  engine.setLevel('full');
  engine.setScene(sceneFor('cursed-indigo'), paletteFor(THEME_SKINS.find(s => s.id === 'cursed-indigo')), {
    crossfade: false,
  });
  for (let t = 0; t <= 1000; t += 1000 / 60) tick(t);
  assert.ok(softCalls.count >= 13 && softCalls.count <= 17, `soft buffer redrawn ${softCalls.count}× in 1s`);
  assert.ok(engine.frames >= 58, 'main canvas still runs at full rate');
});

test('pause reasons stop the loop and only clear together; resume does not jump time', () => {
  const {engine, tick, pending} = harness();
  engine.setScene(scene, palette);
  tick(0);
  engine.pause('hidden');
  engine.pause('idle');
  assert.equal(engine.running, false);
  assert.equal(pending(), 0, 'no frames requested while paused');
  const frozen = engine.frames;
  tick(500);
  assert.equal(engine.frames, frozen);
  engine.resume('hidden');
  assert.equal(engine.running, false, 'still idle');
  assert.deepEqual(engine.pauseReasons, ['idle']);
  engine.resume('idle');
  assert.equal(engine.running, true);
  tick(60_000);
  assert.equal(engine.frames, frozen + 1, 'first frame after resume draws immediately');
});

test('scene switch crossfades: both scenes coexist, then the old one is released', () => {
  const {engine, tick} = harness();
  engine.setScene(scene, palette);
  const first = engine.layerCount;
  tick(0);
  const next = sceneFor('winterfell-frost');
  engine.setScene(next, paletteFor(THEME_SKINS.find(s => s.id === 'winterfell-frost')));
  assert.equal(engine.layerCount, first + next.layers.length);
  for (let t = 34; t <= CROSSFADE_MS + 200; t += 34) tick(t);
  assert.equal(engine.layerCount, next.layers.length);
  engine.setScene(null, null);
  for (let t = 1000; t <= 1000 + CROSSFADE_MS + 200; t += 34) tick(t);
  assert.equal(engine.layerCount, 0);
  assert.equal(engine.running, false, 'loop stops once nothing is left to draw');
});

test('reading surfaces skip layers with zero intensity', () => {
  const custom = {...scene, layers: [{module: 'rain', intensity: {player: 1, panel: 0, study: 0}}]};
  const panel = harness({surface: 'panel'});
  panel.engine.setScene(custom, palette);
  assert.equal(panel.engine.layerCount, 0);
  assert.equal(panel.engine.running, false);
});

test('sustained poor frame rate at Full degrades once; Low never degrades', () => {
  let degraded = 0;
  const {engine, tick} = harness({onDegrade: () => degraded++});
  engine.setLevel('full');
  engine.setScene(scene, palette);
  for (let t = 0; t <= POOR_WINDOW_MS + 1000; t += 45) tick(t);
  assert.equal(degraded, 1);
  for (let t = 10_000; t <= 20_000; t += 45) tick(t);
  assert.equal(degraded, 1, 'fires only once');

  let lowDegraded = 0;
  const low = harness({onDegrade: () => lowDegraded++});
  low.engine.setScene(scene, palette);
  for (let t = 0; t <= 10_000; t += 45) low.tick(t);
  assert.equal(lowDegraded, 0);
});

test('a single long hitch (tab switch, GC) does not count as poor frame rate', () => {
  let degraded = 0;
  const {engine, tick} = harness({onDegrade: () => degraded++});
  engine.setLevel('full');
  engine.setScene(scene, palette);
  let t = 0;
  for (; t < 1000; t += 16.7) tick(t);
  tick((t += 5000));
  for (const end = t + 4000; t < end; t += 16.7) tick(t);
  assert.equal(degraded, 0);
});

test('destroy cancels the loop', () => {
  const {engine, pending} = harness();
  engine.setScene(scene, palette);
  engine.destroy();
  assert.equal(engine.running, false);
  assert.equal(pending(), 0);
});

test('every theme resolves to a valid scene with dim reading surfaces and asset-free still scene', () => {
  for (const s of THEME_SKINS) {
    const config = sceneFor(s.id);
    assert.deepEqual(validateScene(config), [], s.id);
  }
  assert.equal(sceneFor('not-a-theme'), null);
});

test('validator rejects bright reading surfaces, unknown modules and remote assets', () => {
  const bad = {
    layers: [
      {module: 'lasers', intensity: {player: 1, panel: 0.9, study: 0.2}, params: {img: 'url(https://x.test/a.png)'}},
    ],
    scrim: {vignette: 0.3, underText: 2},
    staticScene: 'url(https://x.test/bg.png)',
  };
  const errors = validateScene(bad).join('\n');
  for (const fragment of ['unknown module', 'panel intensity exceeds', 'external assets', 'scrim', 'gradients only']) {
    assert.match(errors, new RegExp(fragment));
  }
});

test('effects preference: defaults to Low, rejects junk, and drives data-fx (static under reduced motion)', () => {
  assert.equal(normalizePrefs(null).effects, 'low');
  assert.equal(normalizePrefs({effects: 'ultra'}).effects, 'low');
  assert.equal(normalizePrefs({effects: 'full'}).effects, 'full');
  const root = () => ({dataset: {}, style: {setProperty() {}, removeProperty() {}}});
  const apply = prefs => {
    const r = root();
    resolveReadingAppearance(normalizePrefs(prefs), r);
    return r.dataset.fx;
  };
  assert.equal(apply({skin: 'heavy-chrome', effects: 'full'}), 'full');
  assert.equal(apply({skin: 'heavy-chrome', effects: 'off'}), undefined, 'Off mounts nothing');
  assert.equal(apply({skin: 'heavy-chrome', effects: 'full', reduceMotion: true}), 'static');
  assert.equal(apply({theme: 'dark', effects: 'full'}), undefined, 'classic themes have no scene');
});
