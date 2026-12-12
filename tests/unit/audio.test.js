import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CUE_EVENT,
  DEFAULT_SOUND_SETTINGS,
  SOUND_EVENTS,
  SOUND_PACK_IDS,
  SOUND_PACK_LABELS,
  VOICES,
  cueGain,
  cueNotes,
  normalizeSoundSettings,
  resolvePack,
} from '../../src/extension/ui/audio/index.ts';

const CUES = ['click', 'xp', 'milestone', 'reward', 'complete', 'error'];
const on = (patch = {}) => ({...DEFAULT_SOUND_SETTINGS, enabled: true, ...patch});

test('cues: short, ordered and audible in every pack', () => {
  for (const pack of SOUND_PACK_IDS) {
    for (const cue of CUES) {
      const notes = cueNotes(pack, cue);
      assert.ok(notes.length >= 1 && notes.length <= 7, pack + ' ' + cue);
      const end = Math.max(...notes.map(n => n.at + n.length));
      assert.ok(end <= 2.6, `${pack} ${cue} lasts ${end}s`);
      assert.ok(
        notes.every(n => n.freq >= 80 && n.freq <= 4200),
        pack + ' ' + cue + ' pitch',
      );
      assert.ok(
        notes.every((n, i) => i === 0 || n.at >= notes[i - 1].at),
        pack + ' ' + cue + ' order',
      );
    }
  }
});

test('cues: each moment has its own shape and bigger moments last longer', () => {
  for (const pack of SOUND_PACK_IDS) {
    const shapes = ['xp', 'milestone', 'reward', 'complete'].map(cue => JSON.stringify(cueNotes(pack, cue)));
    assert.equal(new Set(shapes).size, shapes.length, pack);
    const length = cue => Math.max(...cueNotes(pack, cue).map(n => n.at + n.length));
    assert.ok(length('xp') < length('reward') && length('reward') < length('complete'), pack);
  }
});

test('voices: every pack has a recipe and a label', () => {
  assert.deepEqual(Object.keys(SOUND_PACK_LABELS).sort(), Object.keys(VOICES).sort());
});

test('mixer: master × event × cue, silent when switched off, preview ignores switches', () => {
  assert.equal(cueGain(DEFAULT_SOUND_SETTINGS, 'reward'), 0, 'off by default');
  const loud = cueGain(on({volume: 1}), 'complete');
  const half = cueGain(on({volume: 0.5}), 'complete');
  assert.ok(loud > 0 && Math.abs(half - loud / 2) < 1e-9, 'master scales linearly');
  assert.ok(cueGain(on(), 'click') < cueGain(on(), 'complete'), 'clicks sit under big moments');
  const xpOff = on({events: {...DEFAULT_SOUND_SETTINGS.events, xp: {on: false, volume: 0.7}}});
  assert.equal(cueGain(xpOff, 'xp'), 0);
  assert.ok(cueGain(xpOff, 'reward') > 0, 'other events still play');
  assert.ok(cueGain(xpOff, 'xp', {preview: true}) > 0, 'preview plays a switched-off event');
  assert.ok(cueGain(DEFAULT_SOUND_SETTINGS, 'xp', {preview: true}) > 0, 'preview plays with the master off');
  assert.equal(cueGain(on({volume: 0}), 'reward', {preview: true}), 0, 'volume 0 is silent even in preview');
  assert.equal(CUE_EVENT.error, null);
  for (const event of SOUND_EVENTS) assert.ok(Object.values(CUE_EVENT).includes(event), event + ' has a cue');
});

test('mixer: the learner pack overrides the theme pack', () => {
  assert.equal(resolvePack(on(), 'koto'), 'koto');
  assert.equal(resolvePack(on({pack: 'taiko'}), 'koto'), 'taiko');
});

test('settings: defaults, rounding, fallbacks and legacy keys', () => {
  const defaults = normalizeSoundSettings(undefined);
  assert.deepEqual(defaults, {...DEFAULT_SOUND_SETTINGS, events: {...DEFAULT_SOUND_SETTINGS.events}});
  assert.deepEqual(Object.keys(defaults.events), SOUND_EVENTS);
  const custom = normalizeSoundSettings({
    enabled: true,
    volume: 0.73,
    pack: 'taiko',
    events: {xp: {on: false, volume: 0.3}, click: {volume: 2}},
  });
  assert.equal(custom.volume, 0.75, 'rounded to 5% steps');
  assert.equal(custom.pack, 'taiko');
  assert.deepEqual(custom.events.xp, {on: false, volume: 0.3});
  assert.equal(custom.events.click.volume, DEFAULT_SOUND_SETTINGS.events.click.volume, 'out-of-range falls back');
  assert.deepEqual(custom.events.reward, DEFAULT_SOUND_SETTINGS.events.reward);
  assert.equal(normalizeSoundSettings({pack: 'kazoo'}).pack, 'theme');
  assert.equal(normalizeSoundSettings({volume: 0}).volume, 0);
  assert.equal(normalizeSoundSettings({enabled: 'yes'}).enabled, false);
  const legacy = normalizeSoundSettings(undefined, {sounds: true, soundVolume: 0.4});
  assert.equal(legacy.enabled, true);
  assert.equal(legacy.volume, 0.4);
  assert.equal(normalizeSoundSettings({enabled: false}, {sounds: true}).enabled, false, 'new keys win over legacy');
});

test('boundary: outside src/audio, code imports only its public entries', async () => {
  const {readdirSync, readFileSync} = await import('node:fs');
  const {join} = await import('node:path');
  const files = readdirSync('src/extension', {recursive: true})
    .map(String)
    .filter(f => /\.tsx?$/.test(f) && !f.startsWith('ui/audio/') && !f.startsWith('ui\\audio\\'));
  const offenders = files.flatMap(file =>
    [...readFileSync(join('src/extension', file), 'utf8').matchAll(/from '([^']*\/audio\/[^']+)'/g)]
      .map(m => m[1])
      .filter(path => !/\/audio\/(index\.ts|sound-settings\.tsx)$/.test(path))
      .map(path => `${file} → ${path}`),
  );
  assert.deepEqual(offenders, [], 'import from src/audio/index.ts (or sound-settings.tsx for the panel)');
  // And the layer does not reach back into the app.
  for (const file of readdirSync('src/extension/ui/audio').filter(f => /\.tsx?$/.test(f))) {
    const imports = [...readFileSync(join('src/extension/ui/audio', file), 'utf8').matchAll(/from '([^']+)'/g)].map(
      m => m[1],
    );
    assert.ok(
      imports.every(i => i.startsWith('./') || i === 'react'),
      `${file} imports only from src/audio: ${imports}`,
    );
  }
});
