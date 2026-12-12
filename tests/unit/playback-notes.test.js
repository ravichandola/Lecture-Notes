import test from 'node:test';
import assert from 'node:assert/strict';
import {findPlaybackNote} from '../../src/extension/backend/domain/playback-notes.ts';
import {isManualNoteScroll, playbackScrollDelta} from '../../src/extension/backend/platform/note-scroll.ts';

test('playback follows the latest available note and advances to its currently cited topic', () => {
  const topic = start => ({caption: {start}});
  const first = {id: 0, start: 0, state: 'ready', topics: [topic(1), topic(20)]};
  const waiting = {id: 30, start: 31, state: 'pending'};
  const next = {...waiting, state: 'ready', topics: [topic(31), topic(50)]};
  const future = {id: 60, start: 64, state: 'ready', topics: [topic(64)]};
  assert.deepEqual(findPlaybackNote([first, waiting, future], [], 34), {entry: first, topicIndex: 1});
  assert.deepEqual(findPlaybackNote([first, next, future], [], 34), {entry: next, topicIndex: 0});
  assert.deepEqual(findPlaybackNote([first, next, future], [], 50), {entry: next, topicIndex: 1});
  assert.deepEqual(findPlaybackNote([first, next, future], [], 5), {entry: first, topicIndex: 0});
  assert.equal(findPlaybackNote([future], [], 5), null);
  const captions = {...waiting, state: 'captions'};
  assert.equal(findPlaybackNote([first, captions], [], 35).entry, captions);
});

test('chapter bucket boundaries and future topic timestamps do not pull notes ahead of playback', () => {
  const entry = {id: 15, start: 15, topics: [{caption: {start: 18}}]};
  const chapters = [{start: 15, end: 80}];
  assert.equal(findPlaybackNote([entry], chapters, 14), null);
  assert.deepEqual(findPlaybackNote([entry], chapters, 15), {entry, topicIndex: undefined});
  assert.deepEqual(findPlaybackNote([entry], chapters, 18), {entry, topicIndex: 0});
});

test('scrolls for content clipped by the sticky header or below the view, and lets manual reading take over', () => {
  const viewport = {visibleTop: 70, visibleBottom: 600};
  assert.equal(playbackScrollDelta({top: 90, bottom: 160}, viewport), 0);
  assert.equal(playbackScrollDelta({top: 44, bottom: 110}, viewport), -26);
  assert.equal(playbackScrollDelta({top: 540, bottom: 640}, viewport), 470);
  assert.equal(isManualNoteScroll({type: 'wheel', deltaY: -40}), true);
  assert.equal(isManualNoteScroll({type: 'touchmove'}), true);
  assert.equal(isManualNoteScroll({type: 'keydown', key: 'PageDown'}), true);
  assert.equal(isManualNoteScroll({type: 'keydown', key: 'PageDown', target: {closest: () => ({})}}), false);
  assert.equal(isManualNoteScroll({type: 'wheel', deltaY: 0}), false);
});
