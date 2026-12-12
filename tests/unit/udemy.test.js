import test from 'node:test';
import assert from 'node:assert/strict';
import {lectureId, udemyLecturePath} from '../../src/extension/backend/domain/lecture-source.ts';
import {videoLink} from '../../src/extension/backend/domain/transcript.ts';
import {readUdemyLecture, seekUdemyLecture} from '../../src/extension/backend/platform/udemy/player.ts';

test('Udemy lecture URLs get separate history identities and reopen on Udemy', () => {
  const url = 'https://www.udemy.com/course/aws/learn/lecture/123';
  const id = lectureId(new URL(url + '/?start=7#overview'));
  assert.equal(videoLink(id, 7), url);
  assert.notEqual(id, lectureId(new URL(url.replace('123', '124'))));
  assert.equal(lectureId(new URL('https://www.udemy.com/course/aws/')), null);
  assert.equal(lectureId(new URL(url.replace('www.udemy.com', 'udemy.example'))), null);
  assert.equal(lectureId(new URL('https://www.youtube.com/watch?v=sample')), 'sample');
});

test('Udemy player reads overlay captions and timed tracks, scopes capture and seek to the lecture', async () => {
  const url = new URL('https://www.udemy.com/course/aws/learn/lecture/123');
  const id = lectureId(url);
  const path = udemyLecturePath(id);
  const video = {getClientRects: () => [1], readyState: 4, duration: 100, currentTime: 7, textTracks: []};
  const caption = {innerText: 'Set a budget', getClientRects: () => [1], closest: () => null};
  globalThis.location = url;
  globalThis.document = {
    title: 'AWS course',
    querySelector: () => null,
    querySelectorAll: selector => (selector === 'video' ? [video] : [caption]),
  };
  globalThis.chrome = {scripting: {executeScript: async ({func, args}) => [{result: func(...args)}]}};
  const read = () => readUdemyLecture(1, id, path);
  assert.deepEqual((await read()).captions, [{start: 7, text: 'Set a budget'}]);
  video.currentTime = 8;
  assert.equal((await read()).captions.length, 1);
  assert.equal(await seekUdemyLecture(1, path, 25), true);
  assert.equal(video.currentTime, 25);
  video.textTracks = [
    {kind: 'subtitles', mode: 'showing', cues: [{startTime: 24, endTime: 27, text: 'Create an alarm'}]},
  ];
  assert.deepEqual((await read()).cues, [{start: 24, text: 'Create an alarm'}]);
  url.pathname = path.replace('123', '124');
  assert.equal(await read(), null);
  assert.equal(await seekUdemyLecture(1, path, 0), false);
  video.textTracks = [];
  caption.innerText = 'Next lecture';
  assert.deepEqual((await readUdemyLecture(1, lectureId(url), url.pathname)).captions, [
    {start: 25, text: 'Next lecture'},
  ]);
});
