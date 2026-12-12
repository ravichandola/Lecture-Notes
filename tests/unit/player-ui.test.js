import test from 'node:test';
import assert from 'node:assert/strict';
import {
  KEYBOARD_SHORTCUTS,
  PLAYBACK_SPEEDS,
  activeCueIndex,
  chapterSegments,
  clampTime,
  filterCaptionRows,
  shouldLoopAb,
  sortFilesNaturally,
  stepPlaybackSpeed,
} from '../../src/extension/ui/features/player/player-helpers.ts';
import {parseChaptersText} from '../../src/extension/backend/domain/subtitles.ts';

test('player time clamping and playback speed stepping work across bounds', () => {
  assert.equal(clampTime(-5, 120), 0);
  assert.equal(clampTime(45, 120), 45);
  assert.equal(clampTime(200, 120), 120);
  assert.equal(clampTime(NaN, 120), 0);

  assert.equal(stepPlaybackSpeed(1, 1), 1.25);
  assert.equal(stepPlaybackSpeed(1, -1), 0.75);
  assert.equal(stepPlaybackSpeed(PLAYBACK_SPEEDS[0], -1), PLAYBACK_SPEEDS[0]);
  assert.equal(stepPlaybackSpeed(PLAYBACK_SPEEDS.at(-1), 1), PLAYBACK_SPEEDS.at(-1));
  assert.ok(KEYBOARD_SHORTCUTS.length >= 10);
});

test('parseChaptersText and chapterSegments normalize chapter timelines cleanly', () => {
  const chapters = parseChaptersText('00:15 Arrays\n01:30 Linked Lists\n03:00 Trees');
  assert.equal(chapters.length, 4);
  assert.equal(chapters[0].title, 'Intro');
  assert.equal(chapters[1].title, 'Arrays');
  assert.equal(chapters[1].start, 15);
  assert.equal(chapters[1].end, 90);

  const segments = chapterSegments(chapters, 240);
  assert.equal(segments.length, 4);
  const totalWidth = segments.reduce((sum, seg) => sum + seg.widthPct, 0);
  assert.ok(Math.abs(totalWidth - 100) < 0.01);
});

test('activeCueIndex and filterCaptionRows track live captions and search queries', () => {
  const rows = [
    {start: 2, text: 'Welcome to graph traversal'},
    {start: 8, text: 'BFS uses a queue'},
    {start: 18, text: 'DFS uses a stack or recursion'},
  ];
  assert.equal(activeCueIndex(rows, 1), -1);
  assert.equal(activeCueIndex(rows, 4), 0);
  assert.equal(activeCueIndex(rows, 9.5), 1);
  assert.equal(activeCueIndex(rows, 20), 2);
  assert.equal(activeCueIndex(rows, 40), -1);

  assert.equal(filterCaptionRows(rows, 'queue').length, 1);
  assert.equal(filterCaptionRows(rows, 'USES').length, 2);
  assert.equal(filterCaptionRows(rows, '').length, 3);
});

test('shouldLoopAb and sortFilesNaturally handle A-B repeats and numbered lecture queues', () => {
  assert.equal(shouldLoopAb(15, {enabled: false, start: 10, end: 20}), null);
  assert.equal(shouldLoopAb(15, {enabled: true, start: 10, end: 20}), null);
  assert.equal(shouldLoopAb(20.1, {enabled: true, start: 10, end: 20}), 10);
  assert.equal(shouldLoopAb(8, {enabled: true, start: 10, end: 20}), 10);

  const sorted = sortFilesNaturally([
    {name: 'Lecture 10.mp4'},
    {name: 'Lecture 2.mp4'},
    {name: 'Lecture 1.mp4'},
  ]);
  assert.deepEqual(sorted.map(f => f.name), ['Lecture 1.mp4', 'Lecture 2.mp4', 'Lecture 10.mp4']);
});
