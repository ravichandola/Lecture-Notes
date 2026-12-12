import test from 'node:test';
import assert from 'node:assert/strict';
import {readHistory, writeHistory} from '../../src/extension/backend/database/history.ts';
import {installMockEnv} from './helpers/mock-env.js';
import {DEFAULT_READING_PREFS, normalizePrefs, resolveTheme} from '../../src/extension/ui/common/theme.ts';

test('History v1 compatibility: loads legacy v1 records and ignores unknown future part keys idempotently', async () => {
  const {dbStore} = installMockEnv({videoId: 'hist1'});
  // Legacy v1 records without newer keys like edits: / chat: / revision:
  dbStore.set('hist1::progress', {
    title: 'Legacy V1',
    duration: 300,
    watchedThrough: 120,
    chapters: [],
    fullTranscript: false,
  });
  dbStore.set('hist1::rows:0', [{start: 5, text: 'Legacy caption'}]);
  dbStore.set('hist1::notes:english:0', {
    topics: [{heading: 'V1 Topic', explanation: 'Ok', caption: {start: 5, text: 'Legacy caption'}, points: []}],
    signature: 'legacy',
    first: 5,
    last: 5,
  });
  dbStore.set('hist1::future_unknown_v3_part', {extra: [1, 2, 3]});

  const firstRead = await readHistory('hist1');
  const secondRead = await readHistory('hist1');
  assert.equal(firstRead.length, 4);
  assert.deepEqual(firstRead, secondRead, 'reads are idempotent');

  // Writing a new part must not corrupt or remove existing v1 records or unknown keys
  await writeHistory('hist1', [['edits:english:0', {userLines: [{id: '1', text: 'Note'}], ratings: {}, locked: true}]]);
  const afterWrite = await readHistory('hist1');
  assert.equal(afterWrite.length, 5);
  assert.equal(afterWrite.find(r => r.part === 'progress')?.value?.title, 'Legacy V1');
  assert.deepEqual(afterWrite.find(r => r.part === 'future_unknown_v3_part')?.value, {extra: [1, 2, 3]});
});

test('CMF Reading Comfort: defaults, clock-based Auto theme windows, and malformed fallback', () => {
  assert.deepEqual(normalizePrefs(null), DEFAULT_READING_PREFS);
  assert.deepEqual(normalizePrefs({theme: 'invalid', fontSize: 99, lineHeight: 3.1}), DEFAULT_READING_PREFS);
  assert.deepEqual(normalizePrefs({theme: 'sepia', fontSize: 20, lineHeight: 1.9, reduceMotion: true}), {
    ...DEFAULT_READING_PREFS,
    theme: 'sepia',
    autoMethod: 'time',
    fontSize: 20,
    lineHeight: 1.9,
    reduceMotion: true,
  });

  // Time-of-day Auto windows: 7..16 -> light, 17..19 -> sepia, 20..6 -> dark
  const morning = new Date(2026, 0, 1, 9, 0, 0);
  const evening = new Date(2026, 0, 1, 18, 0, 0);
  const night = new Date(2026, 0, 1, 22, 0, 0);
  assert.equal(resolveTheme('auto', 'time', morning), 'light');
  assert.equal(resolveTheme('auto', 'time', evening), 'sepia');
  assert.equal(resolveTheme('auto', 'time', night), 'dark');
  assert.equal(resolveTheme('sepia', 'time', night), 'sepia');
  assert.equal(resolveTheme('ember', 'time', morning), 'ember');
  assert.equal(normalizePrefs({theme: 'ember'}).theme, 'ember');
});

test('saved note projection reads legacy notes with missing optional fields and skips damaged frames', async () => {
  const {buildLectureNotes} = await import('../../src/extension/backend/study/library-data.ts');
  const videoId = 'old-lecture';
  const records = [
    {videoId, part: 'notes:english:30', value: {topics: [{heading: 'An old note', explanation: 'Saved explanation.'}]}},
    {videoId, part: 'frame:30', value: {start: 30, image: null}},
  ];
  const built = buildLectureNotes(videoId, records, 'english');
  assert.equal(built.entries[0].start, 30);
  assert.equal(built.entries[0].topics[0].caption.start, 30);
  assert.deepEqual(built.entries[0].topics[0].points, []);
  assert.deepEqual(built.entries[0].frames, []);
});
