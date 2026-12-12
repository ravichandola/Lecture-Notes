import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_WIDTH, isInterlacedLog } from '../../src/extension/backend/platform/local/mpeg-convert.ts';

const stream = video => [
  '  Duration: 01:00:00.00, start: 0.000000, bitrate: 4500 kb/s',
  `    Stream #0:0[0x1e0]: Video: ${video}, 720x576 [SAR 16:15 DAR 4:3], 25 fps`,
  '    Stream #0:1[0x1c0]: Audio: mp2, 48000 Hz, stereo',
];

test('MPEG-2 video marked progressive is not deinterlaced', () => {
  assert.equal(isInterlacedLog(stream('mpeg2video (Main), yuv420p(tv, progressive)')), false);
});

test('interlaced MPEG-2 video (top or bottom field first) is deinterlaced', () => {
  assert.equal(isInterlacedLog(stream('mpeg2video (Main), yuv420p(tv, top first)')), true);
  assert.equal(isInterlacedLog(stream('mpeg2video (Main), yuv420p(tv, bottom first)')), true);
});

test('when the listing does not say, deinterlace to be safe', () => {
  assert.equal(isInterlacedLog(stream('mpeg2video (Main), yuv420p')), true);
  assert.equal(isInterlacedLog(['Input #0, mpeg, from input']), true);
});

test('the listing lines before the video stream are ignored', () => {
  assert.equal(isInterlacedLog(['Stream #0:0: Audio: mp2', ...stream('mpeg1video, yuv420p(progressive)')]), false);
});

test('output is at most 854 px wide, which keeps encoding time down', () => {
  assert.equal(MAX_WIDTH, 854);
});
