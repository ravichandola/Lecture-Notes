import test from 'node:test';
import assert from 'node:assert/strict';
import {
  lectureId,
  lectureSource,
  localLectureId,
  makeLocalLectureId,
} from '../../src/extension/backend/domain/lecture-source.ts';
import {videoLink} from '../../src/extension/backend/domain/transcript.ts';
import {parseSubtitles, parseSubtitleTimestamp, toWebVtt} from '../../src/extension/backend/domain/subtitles.ts';
import {
  encodeWav16k,
  sliceAudioChunks,
  TARGET_SAMPLE_RATE,
} from '../../src/extension/backend/platform/local/audio-extractor.ts';
import {transcribeAudioChunk} from '../../src/extension/backend/platform/gemini.ts';
import {resolveTranscriptionEngine} from '../../src/extension/backend/platform/local/transcribe.ts';
import {
  captureLocalFrame,
  readLocalLecture,
  seekLocalLecture,
} from '../../src/extension/backend/platform/local/player.ts';

test('local lecture IDs, URL parsing, and videoLink work consistently', () => {
  const fileId = makeLocalLectureId({name: 'OS Lecture #1 (Intro).mp4', size: 1048576, lastModified: 1733500000000});
  assert.match(fileId, /^local:os-lecture-1-intro-mp4-/);
  assert.equal(
    fileId,
    makeLocalLectureId({name: 'OS Lecture #1 (Intro).mp4', size: 1048576, lastModified: 1733500000000}),
  );
  assert.equal(localLectureId(fileId), fileId);
  assert.equal(lectureSource(fileId), 'local');
  assert.equal(localLectureId('youtubeId123'), null);

  globalThis.chrome = {runtime: {id: 'ext123', getURL: path => 'chrome-extension://ext123/' + path}};
  const playerUrl = new URL(
    'chrome-extension://ext123/extension/pages/player.html?video=' + encodeURIComponent(fileId) + '&t=42',
  );
  assert.equal(lectureId(playerUrl), fileId);
  assert.equal(
    lectureId(new URL('chrome-extension://other-ext/extension/pages/player.html?video=' + encodeURIComponent(fileId))),
    null,
  );
  assert.equal(
    videoLink(fileId, 42.9),
    'chrome-extension://ext123/extension/pages/player.html?video=' + encodeURIComponent(fileId) + '&t=42',
  );
  delete globalThis.chrome;
});

test('subtitle parser handles VTT, SRT, timestamped TXT, and WebVTT round-trip', () => {
  assert.equal(parseSubtitleTimestamp('01:02:03.500'), 3723.5);
  assert.equal(parseSubtitleTimestamp('02:15,250'), 135.25);

  const vtt = `WEBVTT

NOTE comment ignored

00:00:01.000 --> 00:00:04.000 align:start
<v Teacher>Welcome to <b>CPU</b> scheduling.</v>

00:00:05.500 --> 00:00:09.000
Round robin uses a time quantum.`;

  const fromVtt = parseSubtitles(vtt);
  assert.deepEqual(fromVtt, [
    {start: 1, text: 'Welcome to CPU scheduling.'},
    {start: 5.5, text: 'Round robin uses a time quantum.'},
  ]);

  const srt = `1
00:00:10,000 --> 00:00:13,500
<i>First line</i>
Second line

2
00:01:05,200 --> 00:01:08,000
Deadlock conditions.`;

  assert.deepEqual(parseSubtitles(srt), [
    {start: 10, text: 'First line Second line'},
    {start: 65.2, text: 'Deadlock conditions.'},
  ]);

  const txt = `[00:05] Intro overview\n01:15 - Memory paging`;
  assert.deepEqual(parseSubtitles(txt), [
    {start: 5, text: 'Intro overview'},
    {start: 75, text: 'Memory paging'},
  ]);

  const exportedVtt = toWebVtt(fromVtt, 20);
  assert.deepEqual(parseSubtitles(exportedVtt), fromVtt);
});

test('audio chunk slicing and 16kHz mono WAV encoding produce valid RIFF/WAVE payload', async () => {
  const samples = new Float32Array(TARGET_SAMPLE_RATE * 2);
  samples[0] = 1.5;
  samples[1] = -1.5;
  const chunks = sliceAudioChunks(samples, 1);
  assert.equal(chunks.length, 2);
  assert.equal(chunks[0].startOffset, 0);
  assert.equal(chunks[1].startOffset, 1);

  const wav = encodeWav16k(chunks[0].samples);
  assert.equal(wav.type, 'audio/wav');
  const buf = new Uint8Array(await wav.arrayBuffer());
  assert.equal(String.fromCharCode(...buf.slice(0, 4)), 'RIFF');
  assert.equal(String.fromCharCode(...buf.slice(8, 12)), 'WAVE');
  assert.equal(buf.length, 44 + TARGET_SAMPLE_RATE * 2);
});

test('transcribeAudioChunk sends inlineData WAV and shifts offsets cleanly', async () => {
  const originalFetch = globalThis.fetch;
  let capturedBody;
  globalThis.fetch = async (_url, init) => {
    capturedBody = JSON.parse(init.body);
    return {
      ok: true,
      status: 200,
      headers: {get: () => null},
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    segments: [
                      {offset: 2, text: 'First spoken phrase.'},
                      {offset: 18, text: 'Second spoken phrase.'},
                      {offset: 99, text: 'Out of bounds should be ignored.'},
                    ],
                  }),
                },
              ],
            },
          },
        ],
      }),
    };
  };
  try {
    const wav = encodeWav16k(new Float32Array(1600));
    const rows = await transcribeAudioChunk('key-123', wav, 45, 30);
    assert.equal(capturedBody.contents[0].parts[1].inlineData.mimeType, 'audio/wav');
    assert.deepEqual(rows, [
      {start: 47, text: 'First spoken phrase.'},
      {start: 63, text: 'Second spoken phrase.'},
    ]);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('resolveTranscriptionEngine selects whisper without Gemini key and gemini with key', async () => {
  globalThis.chrome = {
    storage: {session: {get: async () => ({})}},
    permissions: {contains: async () => true},
  };
  assert.deepEqual(await resolveTranscriptionEngine(), {engine: 'whisper'});

  globalThis.chrome = {
    storage: {session: {get: async () => ({geminiKey: 'gm-test-key'})}},
    permissions: {contains: async () => true},
  };
  assert.deepEqual(await resolveTranscriptionEngine(), {engine: 'gemini', geminiKey: 'gm-test-key'});
  delete globalThis.chrome;
});

test('NoteStream Player messaging helpers read, seek, and capture frames', async () => {
  const calls = [];
  globalThis.chrome = {
    tabs: {
      sendMessage: async (tabId, payload) => {
        calls.push({tabId, payload});
        if (payload.type === 'notestream:local-read') {
          return {
            id: payload.videoId,
            title: 'Local Lecture',
            time: 12,
            duration: 120,
            paused: false,
            ended: false,
            seeking: false,
            ad: false,
            cues: [{start: 1, text: 'Hello'}],
            captions: [],
            transcript: [{start: 1, text: 'Hello'}],
            fullTrack: true,
          };
        }
        if (payload.type === 'notestream:local-seek') return {ok: true};
        if (payload.type === 'notestream:local-frame') return {start: 12, image: 'data:image/jpeg;base64,abc'};
        return null;
      },
    },
  };
  try {
    const snap = await readLocalLecture(7, 'local:demo-1-1');
    assert.equal(snap?.title, 'Local Lecture');
    assert.equal(await seekLocalLecture(7, 'local:demo-1-1', 35), true);
    assert.deepEqual(await captureLocalFrame(7, 'local:demo-1-1'), {start: 12, image: 'data:image/jpeg;base64,abc'});
    assert.equal(calls.length, 3);
  } finally {
    delete globalThis.chrome;
  }
});

test('MPEG detection, converted names and ffmpeg duration parsing', async () => {
  const {convertedFileName, isMpegFile, parseLogDuration} =
    await import('../../src/extension/backend/platform/local/mpeg-convert.ts');
  assert.equal(isMpegFile({name: 'Lecture 1.MPEG'}), true);
  assert.equal(isMpegFile({name: 'lecture.mpg'}), true);
  assert.equal(isMpegFile({name: 'clip', type: 'video/mpeg'}), true);
  assert.equal(isMpegFile({name: 'lecture.mp4', type: 'video/mp4'}), false);
  assert.equal(convertedFileName('Week 3 - Graphs.mpeg'), 'Week 3 - Graphs.mp4');
  assert.equal(parseLogDuration('  Duration: 01:02:03.50, start: 0.5, bitrate: 1500 kb/s'), 3723.5);
  assert.equal(parseLogDuration('  Duration: N/A, start: 0.000000'), null);
});

test('old root page addresses are stubs that forward to extension/pages and keep the query', async () => {
  const {readFileSync} = await import('node:fs');
  for (const page of ['panel', 'player', 'study', 'library']) {
    const stub = readFileSync('src/extension/ui/pages/legacy/' + page + '.html', 'utf8');
    assert.match(stub, /src="extension\/pages\/legacy-redirect\.js"/);
    assert.ok(!/<script>/.test(stub), 'inline scripts are blocked by the extension CSP');
    assert.ok(readFileSync('src/extension/ui/pages/' + page + '.html', 'utf8').length > 200);
  }
  const redirect = readFileSync('src/extension/ui/pages/legacy-redirect.js', 'utf8');
  assert.match(redirect, /location\.search \+ location\.hash/);
});
