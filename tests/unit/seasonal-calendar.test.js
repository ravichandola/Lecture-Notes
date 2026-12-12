import test from 'node:test';
import assert from 'node:assert/strict';
import {seasonalTheme, resolveSkin, monthKey} from '../../src/extension/ui/common/seasonal-calendar.ts';
import {normalizePrefs} from '../../src/extension/ui/common/reading-prefs.ts';

test('seasonal calendar rotates through all twelve local months', () => {
  const expected = ['dualsense-pulse', 'midnight-lofi', 'matcha-sanctuary', 'web-verse', 'galactic-saber', 'vice-horizon', 'neon-edgerunner', 'scholar-ascent', 'wizarding-hall', 'gotham-noir', 'winterfell-frost', 'cosmic-desk'];
  expected.forEach((skin, month) => assert.equal(seasonalTheme(new Date(2026, month, 4)).skin, skin));
});
test('pin overrides rotation; unpin resumes; skip expires after this month and wraps December', () => {
  const date = new Date(2026, 11, 31, 23, 59);
  const prefs = normalizePrefs({seasonal: true, skin: 'dark-prism', seasonalPinned: true});
  assert.equal(resolveSkin(prefs, date), 'dark-prism');
  assert.equal(resolveSkin({...prefs, seasonalPinned: false}, date), 'cosmic-desk');
  assert.equal(seasonalTheme(date, monthKey(date)).skin, 'dualsense-pulse');
  assert.equal(seasonalTheme(new Date(2027, 11, 1), '2026-12').skin, 'cosmic-desk');
  assert.equal(resolveSkin({...prefs, seasonal: false}, date), 'dark-prism');
  assert.equal(normalizePrefs({seasonalSkip: '2026-13', seasonal: 'true'}).seasonalSkip, null);
  assert.equal(normalizePrefs({seasonal: 'true'}).seasonal, false);
});
