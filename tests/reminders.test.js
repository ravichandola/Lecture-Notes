import test from 'node:test';
import assert from 'node:assert/strict';
import {DEFAULT_REMINDER_SETTINGS, badgeText, nextBadgeRefresh, normalizeReminderSettings} from '../src/domain/reminders.ts';
import {createBadgeRefresher, refreshBadge} from '../src/extension/review-badge.ts';

const HOUR = 3_600_000;

test('badge text: empty when nothing is due, capped at 99+', () => {
  assert.equal(badgeText(0), '');
  assert.equal(badgeText(-3), '');
  assert.equal(badgeText(Number.NaN), '');
  assert.equal(badgeText(1), '1');
  assert.equal(badgeText(99), '99');
  assert.equal(badgeText(100), '99+');
});

test('reminder settings: badge on by default, stored values read defensively', () => {
  assert.deepEqual(DEFAULT_REMINDER_SETTINGS, {badge: true});
  assert.deepEqual(normalizeReminderSettings(undefined), {badge: true});
  assert.deepEqual(normalizeReminderSettings({badge: 'no'}), {badge: true});
  assert.deepEqual(normalizeReminderSettings([false]), {badge: true});
  assert.deepEqual(normalizeReminderSettings({badge: false, time: '19:00'}), {badge: false});
});

test('refresh alarm: within the hour, or just after local midnight when that comes first', () => {
  const noon = new Date(2026, 11, 8, 12).getTime();
  assert.equal(nextBadgeRefresh(noon), noon + HOUR);
  const late = new Date(2026, 11, 8, 23, 40).getTime();
  assert.equal(nextBadgeRefresh(late), new Date(2026, 11, 9).getTime() + 5_000);
});

test('refreshBadge shows the due count, or nothing when the badge is off', async () => {
  const shown = [];
  const deps = (enabled, count) => ({enabled: async () => enabled, count: async () => count, show: async text => { shown.push(text); }});
  await refreshBadge(deps(true, 14));
  await refreshBadge(deps(true, 0));
  await refreshBadge(deps(true, 250));
  let counted = false;
  await refreshBadge({...deps(false, 5), count: async () => { counted = true; return 5; }});
  assert.deepEqual(shown, ['14', '', '99+', '']);
  assert.equal(counted, false, 'no deck is built while the badge is off');
});

test('badge refresher: a burst costs one refresh, and a change during a refresh is not lost', async () => {
  let calls = 0;
  let release;
  const refresher = createBadgeRefresher(async () => {
    calls++;
    if (calls === 1) await new Promise(resolve => { release = resolve; });
  }, 10);

  refresher.soon();
  refresher.soon();
  refresher.soon();
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.equal(calls, 1, 'debounced into one refresh');

  const pending = refresher.now(); // arrives while the first one runs
  refresher.now();
  release();
  await pending;
  assert.equal(calls, 2, 'one more run afterwards, not one per request');
});

test('badge refresher: a failed refresh does not stop later ones', async () => {
  let calls = 0;
  const warn = console.warn;
  console.warn = () => {};
  try {
    const refresher = createBadgeRefresher(async () => { calls++; if (calls === 1) throw new Error('IndexedDB closed'); }, 0);
    await refresher.now();
    await refresher.now();
  } finally {
    console.warn = warn;
  }
  assert.equal(calls, 2);
});
