import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {SCENES, sceneFor} from '../../src/extension/ui/common/fx/scenes.ts';
import {MODULE_IDS} from '../../src/extension/ui/common/fx/types.ts';
import {validateScene} from '../../src/extension/ui/common/fx/scene-schema.ts';
import {THEME_SKINS, SKIN_APPEARANCE, SCRUBBER_SKINS, applySkin} from '../../src/extension/ui/common/theme-skins.ts';

const css = readFileSync(new URL('../../src/extension/ui/styles/theme-fx.css', import.meta.url), 'utf8');

test('every theme has its own valid scene — not a shared recolor', () => {
  const signatures = new Set();
  for (const skin of THEME_SKINS) {
    const scene = SCENES[skin.id];
    assert.ok(scene, `${skin.id} has a scene`);
    assert.deepEqual(validateScene(scene), [], skin.id);
    assert.ok(scene.layers.length >= 2, `${skin.id} composes at least two layers`);
    const signature = JSON.stringify(scene.layers.map(l => [l.module, l.params ?? {}, l.density ?? null]));
    assert.ok(!signatures.has(signature), `${skin.id} duplicates another theme's scene`);
    signatures.add(signature);
    assert.equal(sceneFor(skin.id), scene);
  }
});

test('every effect module is used by at least one theme', () => {
  const used = new Set(Object.values(SCENES).flatMap(scene => scene.layers.map(l => l.module)));
  assert.deepEqual(
    MODULE_IDS.filter(id => !used.has(id)),
    [],
  );
});

test('reading surfaces stay dim: panel and study ≤ 0.4 for every layer', () => {
  for (const [id, scene] of Object.entries(SCENES)) {
    for (const layer of scene.layers) {
      assert.ok(layer.intensity.panel <= 0.4 && layer.intensity.study <= 0.4, `${id}/${layer.module}`);
    }
  }
});

test('lightning (the only flash-like effect) never appears on reading surfaces and keeps a long gap', () => {
  for (const [id, scene] of Object.entries(SCENES)) {
    for (const layer of scene.layers.filter(l => l.module === 'lightning')) {
      assert.equal(layer.intensity.panel, 0, id);
      assert.equal(layer.intensity.study, 0, id);
      assert.ok((layer.params?.minGap ?? 22) >= 15, id);
    }
  }
});

test('every theme has appearance data and every scrubber style has CSS', () => {
  for (const skin of THEME_SKINS) assert.ok(SCRUBBER_SKINS.includes(SKIN_APPEARANCE[skin.id]?.scrubber), skin.id);
  for (const style of SCRUBBER_SKINS) assert.match(css, new RegExp(`\\[data-scrubber="${style}"\\]`), style);
  for (const texture of new Set(
    Object.values(SKIN_APPEARANCE)
      .map(a => a.texture)
      .filter(Boolean),
  )) {
    assert.match(css, new RegExp(`\\[data-texture="${texture}"\\]`), texture);
  }
});

test('scrubber animations run only with effects on; still scenes and CSS reference no external assets', () => {
  assert.match(
    css,
    /:root:is\(\[data-fx="low"\], \[data-fx="full"\]\)\[data-scrubber\] \.player-scrubber-played \{\s*animation/,
  );
  assert.doesNotMatch(css, /url\(|https?:\/\/|@import/);
});

test('applying a skin sets its scrubber and texture; classic themes clear them', () => {
  const root = {dataset: {}, style: {setProperty() {}, removeProperty() {}}};
  applySkin(root, 'wizarding-hall');
  assert.equal(root.dataset.scrubber, 'gold');
  assert.equal(root.dataset.texture, 'parchment');
  applySkin(root, 'galactic-saber');
  assert.equal(root.dataset.scrubber, 'blade');
  assert.equal(root.dataset.texture, undefined, 'texture from the previous theme is cleared');
  applySkin(root, null);
  assert.equal(root.dataset.scrubber, undefined);
});
