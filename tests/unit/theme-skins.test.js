import test from 'node:test';
import assert from 'node:assert/strict';
import {THEME_SKINS, THEME_CATEGORIES, applySkin} from '../../src/extension/ui/common/theme-skins.ts';
import {normalizePrefs} from '../../src/extension/ui/common/reading-prefs.ts';

function luminance(hex) {
  const channels = hex
    .slice(1)
    .match(/../g)
    .map(v => parseInt(v, 16) / 255)
    .map(v => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
}
function contrast(a, b) {
  const [lo, hi] = [luminance(a), luminance(b)].sort((a, b) => a - b);
  return (hi + 0.05) / (lo + 0.05);
}
test('all 20 curated palettes provide AA reading and accent contrast across five packs', () => {
  assert.equal(THEME_SKINS.length, 20);
  assert.equal(new Set(THEME_SKINS.map(s => s.id)).size, 20);
  assert.deepEqual(new Set(THEME_SKINS.map(s => s.category)), new Set(THEME_CATEGORIES));
  for (const skin of THEME_SKINS) {
    for (const background of [skin.canvas, skin.surface]) {
      for (const foreground of [skin.ink, skin.muted, skin.accent, skin.secondary]) {
        assert.ok(contrast(background, foreground) >= 4.5, `${skin.id}: ${foreground} on ${background}`);
      }
    }
  }
});
test('normalization validates skins and applying a classic theme clears every palette override', () => {
  assert.equal(normalizePrefs({skin: 'unknown'}).skin, null);
  assert.equal(normalizePrefs({skin: 'dark-prism'}).skin, 'dark-prism');
  const values = new Map();
  const root = {dataset: {}, style: {setProperty: (k, v) => values.set(k, v), removeProperty: k => values.delete(k)}};
  applySkin(root, 'scholar-ascent');
  assert.equal(root.dataset.theme, 'dark');
  assert.equal(values.get('--canvas'), '#081c18');
  applySkin(root, null);
  assert.equal(values.size, 0);
  assert.equal(root.dataset.skin, undefined);
});
