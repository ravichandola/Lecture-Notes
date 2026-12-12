import test from 'node:test';
import assert from 'node:assert/strict';
import {
  EXAM_PACK_FORMAT,
  MAX_PACK_BYTES,
  findPackPlaylist,
  packEntries,
  packVideoId,
  parseExamPack,
} from '../../src/extension/backend/domain/exam-pack.ts';

const pack = (patch = {}) => ({
  format: EXAM_PACK_FORMAT,
  version: 1,
  title: 'GATE CSE · Operating Systems',
  suggestedDailyMinutes: 120,
  lectures: [
    {videoId: 'aaaaaaaaaaa', title: 'Processes', duration: 2710, weight: 3},
    {videoId: 'bbbbbbbbbbb', title: 'Threads', duration: 1800},
  ],
  ...patch,
});

test('a valid pack is read from file text, in order, with the suggested study time', () => {
  const read = parseExamPack('﻿' + JSON.stringify(pack({notes: 'later'})));
  assert.equal(read.ok, true);
  assert.deepEqual(read.pack, {
    title: 'GATE CSE · Operating Systems',
    suggestedDailyMinutes: 120,
    lectures: [
      {videoId: 'aaaaaaaaaaa', title: 'Processes', duration: 2710},
      {videoId: 'bbbbbbbbbbb', title: 'Threads', duration: 1800},
    ],
  });
  assert.equal(read.skipped, 0);
});

test('a pack that cannot be used says why', () => {
  const error = input => parseExamPack(input).error;
  assert.match(error('{not json'), /not valid JSON/);
  assert.match(error(JSON.stringify({...pack(), format: 'something-else'})), /not a NoteStream exam pack/);
  assert.match(error(JSON.stringify([pack()])), /not a NoteStream exam pack/);
  assert.match(error(pack({version: '1'})), /no valid version/);
  assert.match(error(pack({version: 2})), /newer version of NoteStream/);
  assert.match(error(pack({lectures: [{videoId: 'udemy:/course/x'}, {title: 'no id'}]})), /no YouTube lectures/);
  assert.match(error(pack({lectures: 'all of them'})), /no YouTube lectures/);
  assert.match(
    error(pack({lectures: Array.from({length: 501}, (_, i) => ({videoId: String(i).padStart(11, 'v')}))})),
    /at most 500/,
  );
  assert.match(error('x'.repeat(MAX_PACK_BYTES + 1)), /too large/);
});

test('bad and repeated lectures are skipped and counted; fields are cleaned', () => {
  const read = parseExamPack(
    pack({
      title: '   ',
      suggestedDailyMinutes: 5,
      lectures: [
        {
          videoId: 'https://www.youtube.com/watch?v=ccccccccccc&list=PL123',
          title: '  Paging ',
          duration: -40,
          channel: ' OS Guru ',
        },
        {url: 'youtu.be/ddddddddddd'},
        {videoId: 'ccccccccccc', title: 'Paging again'},
        {videoId: 'local:file.mp4'},
        null,
        {videoId: 'eeeeeeeeeee', duration: 'long'},
      ],
    }),
  );
  assert.equal(read.ok, true);
  assert.equal(read.pack.title, 'Exam pack');
  assert.equal(read.pack.suggestedDailyMinutes, undefined, 'unrealistic study time is ignored');
  assert.deepEqual(read.pack.lectures, [
    {videoId: 'ccccccccccc', title: 'Paging', duration: 0, channel: 'OS Guru'},
    {videoId: 'ddddddddddd', title: 'ddddddddddd', duration: 0},
    {videoId: 'eeeeeeeeeee', title: 'eeeeeeeeeee', duration: 0},
  ]);
  assert.equal(read.skipped, 3);
});

test('video ids come from ids and YouTube URLs only', () => {
  assert.equal(packVideoId('aaaaaaaaaaa'), 'aaaaaaaaaaa');
  assert.equal(packVideoId(' https://m.youtube.com/watch?v=aaaaaaaaaaa '), 'aaaaaaaaaaa');
  assert.equal(packVideoId('https://www.youtube.com/shorts/aaaaaaaaaaa'), 'aaaaaaaaaaa');
  assert.equal(packVideoId('https://www.youtube.com/embed/aaaaaaaaaaa?start=4'), 'aaaaaaaaaaa');
  assert.equal(packVideoId('https://youtu.be/aaaaaaaaaaa?t=30'), 'aaaaaaaaaaa');
  assert.equal(packVideoId('https://evil.example/watch?v=aaaaaaaaaaa'), undefined);
  assert.equal(packVideoId('https://www.youtube.com/playlist?list=PL123'), undefined);
  assert.equal(packVideoId('aaaa'), undefined);
  assert.equal(packVideoId(42), undefined);
});

test('pack lectures become playlist entries, and a repeat import finds the same playlist', () => {
  const {pack: read} = parseExamPack(pack());
  const entries = packEntries(read);
  assert.deepEqual(entries[0], {
    videoId: 'aaaaaaaaaaa',
    title: 'Processes',
    duration: 2710,
    thumbnail: 'https://i.ytimg.com/vi/aaaaaaaaaaa/mqdefault.jpg',
  });
  const playlist = (title, ids) => ({
    id: title + ids.join(),
    title,
    description: '',
    createdAt: 0,
    updatedAt: 0,
    items: ids.map(videoId => ({videoId, title: videoId, duration: 0, addedAt: 0})),
  });
  const same = playlist(read.title, ['aaaaaaaaaaa', 'bbbbbbbbbbb']);
  assert.equal(
    findPackPlaylist(read, [
      playlist(read.title, ['bbbbbbbbbbb', 'aaaaaaaaaaa']),
      playlist('Other', ['aaaaaaaaaaa', 'bbbbbbbbbbb']),
      same,
    ]),
    same,
  );
  assert.equal(findPackPlaylist(read, [playlist(read.title, ['aaaaaaaaaaa'])]), undefined);
});
