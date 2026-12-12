import test from 'node:test';
import assert from 'node:assert/strict';
import {
  seasonalTheme,
  resolveSkin,
  resolveActiveSkin,
  manualSkin,
  monthKey,
} from '../../src/extension/ui/common/seasonal-calendar.ts';
import {normalizePrefs} from '../../src/extension/ui/common/reading-prefs.ts';
import {getThemeSkin, themeSkinsFor} from '../../src/extension/ui/common/theme-skins.ts';

test('with franchise skins, the seasonal calendar rotates through all twelve local months', () => {
  const expected = [
    'dualsense-pulse',
    'midnight-lofi',
    'matcha-sanctuary',
    'web-verse',
    'galactic-saber',
    'vice-horizon',
    'neon-edgerunner',
    'scholar-ascent',
    'wizarding-hall',
    'gotham-noir',
    'winterfell-frost',
    'cosmic-desk',
  ];
  expected.forEach((skin, month) => assert.equal(seasonalTheme(new Date(2026, month, 4), null, true).skin, skin));
});
test('by default, April and October fall back to non-franchise skins', () => {
  const hidden = new Set(
    themeSkinsFor({franchise: true})
      .filter(s => s.franchise)
      .map(s => s.id),
  );
  for (let month = 0; month < 12; month++)
    assert.ok(!hidden.has(seasonalTheme(new Date(2026, month, 4)).skin), String(month));
  assert.deepEqual(seasonalTheme(new Date(2026, 3, 4)), {skin: 'sunrise-sprint', spirit: 'Build Momentum'});
  assert.deepEqual(seasonalTheme(new Date(2026, 9, 4)), {skin: 'cursed-indigo', spirit: 'Night Owl Study Sessions'});
  assert.equal(seasonalTheme(new Date(2026, 2, 4), '2026-03').skin, 'sunrise-sprint', 'skipping into a fallback month');
});
test('pin overrides rotation; unpin resumes; skip expires after this month and wraps December', () => {
  const date = new Date(2026, 11, 31, 23, 59);
  const prefs = normalizePrefs({seasonal: true, skin: 'heavy-chrome', seasonalPinned: true});
  assert.equal(resolveSkin(prefs, date), 'heavy-chrome');
  assert.equal(resolveSkin({...prefs, seasonalPinned: false}, date), 'cosmic-desk');
  assert.equal(seasonalTheme(date, monthKey(date)).skin, 'dualsense-pulse');
  assert.equal(seasonalTheme(new Date(2027, 11, 1), '2026-12').skin, 'cosmic-desk');
  assert.equal(resolveSkin({...prefs, seasonal: false}, date), 'heavy-chrome');
  assert.equal(normalizePrefs({seasonalSkip: '2026-13', seasonal: 'true'}).seasonalSkip, null);
  assert.equal(normalizePrefs({seasonal: 'true'}).seasonal, false);
});
test('a hidden skin is ignored but stays stored, and works again when franchise skins are on', () => {
  const date = new Date(2026, 11, 12);
  const manual = normalizePrefs({skin: 'dark-prism'});
  const pinned = normalizePrefs({skin: 'dark-prism', seasonal: true, seasonalPinned: true});
  const assignment = {skin: 'gotham-noir', locked: true};
  assert.equal(manual.skin, 'dark-prism', 'the stored preference is not rewritten');
  assert.equal(getThemeSkin('dark-prism'), undefined);
  assert.equal(getThemeSkin('dark-prism', true).id, 'dark-prism');
  for (const [franchise, own, seasonal, locked] of [
    [false, null, 'cosmic-desk', null],
    [true, 'dark-prism', 'dark-prism', 'gotham-noir'],
  ]) {
    assert.equal(manualSkin(manual, franchise), own);
    assert.equal(resolveActiveSkin(manual, null, date, franchise), own);
    assert.equal(resolveActiveSkin(pinned, null, date, franchise), seasonal);
    assert.equal(resolveActiveSkin(manual, assignment, date, franchise), locked);
  }
});
