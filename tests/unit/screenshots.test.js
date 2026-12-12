import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {captureFrame, usefulFrame} from '../../src/extension/backend/platform/youtube/frames.ts';
import {lectureId} from '../../src/extension/backend/domain/lecture-source.ts';
import {buildLectureNotes} from '../../src/extension/backend/study/library-data.ts';
import {installMockEnv} from './helpers/mock-env.js';

function captureEnvironment({platform = 'udemy', blocked = false, blank = false, onCapture, onDecode} = {}) {
  const location = new URL(
    platform === 'udemy'
      ? 'https://www.udemy.com/course/test/learn/lecture/123/'
      : 'https://www.youtube.com/watch?v=lecture123',
  );
  const id = lectureId(location);
  const state = {active: 1, captures: 0, reads: 0, draws: [], ad: false};
  const image = 'data:image/jpeg;base64,AA==';
  const video = {
    currentTime: 42,
    readyState: 4,
    videoWidth: 1280,
    videoHeight: 720,
    seeking: false,
    getClientRects: () => [1],
    getBoundingClientRect: () => ({left: 100, top: 50, right: 900, bottom: 500}),
  };
  const invisible = {...video, getClientRects: () => []};
  const canvas = () => ({
    width: 0,
    height: 0,
    getContext: () => ({
      drawImage: (...args) => {
        state.draws.push(args);
      },
      getImageData: () => ({
        data: Uint8ClampedArray.from({length: 80 * 45 * 4}, (_, index) =>
          blank ? 0 : Math.floor(index / 4) % 8 < 4 ? 240 : 30,
        ),
      }),
    }),
    toDataURL: () => image,
  });
  const unready = {...video, readyState: 1, videoWidth: 0};
  const pageDocument = {
    visibilityState: 'visible',
    querySelectorAll: () => [invisible, unready, video],
    querySelector: () => ({querySelector: () => video, classList: {contains: () => state.ad}}),
    createElement: () => ({
      ...canvas(),
      toDataURL: () => {
        if (blocked) throw new Error('Canvas readback blocked');
        return image;
      },
    }),
  };
  const page = vm.createContext({document: pageDocument, location, URL, innerWidth: 1000, innerHeight: 600});
  globalThis.fetch = async url => ({blob: async () => new Blob([String(url)])});
  globalThis.document = {createElement: canvas};
  globalThis.createImageBitmap = async () => {
    onDecode?.(location, state);
    return {width: 2000, height: 1200, close() {}};
  };
  globalThis.chrome = {
    tabs: {
      query: async () => [{id: state.active}],
      captureVisibleTab: async (windowId, options) => {
        assert.equal(windowId, 2);
        assert.equal(options.format, 'jpeg');
        state.captures++;
        onCapture?.(location, state, video);
        return image;
      },
    },
    scripting: {
      executeScript: async ({func, args, target}) => {
        assert.equal(target.tabId, 1);
        state.reads++;
        // Execute only serialized code, just like Chrome. No module closure is available.
        page.args = args;
        return [{result: vm.runInContext(`(${func.toString()})(...args)`, page)}];
      },
    },
  };
  return {id, state, location, video, pageDocument, image};
}

test('Udemy captures the visible lecture video at its timestamp without needing captions or Gemini', async () => {
  const env = captureEnvironment();
  const frame = await captureFrame(1, 2, env.id);
  assert.equal(frame.start, 42);
  assert.equal(frame.image, env.image);
  assert.equal(env.state.captures, 0, 'Readable video does not capture unrelated page content');
  assert.equal(usefulFrame(frame, [], false, true), true);
  assert.equal(usefulFrame(frame, [frame], true, true), false, 'Auto capture skips duplicate slides');
});

test('Udemy falls back to a cropped visible player when canvas readback is blocked', async () => {
  const env = captureEnvironment({blocked: true});
  const frame = await captureFrame(1, 2, env.id);
  assert.equal(frame.start, 42);
  assert.equal(env.state.captures, 1);
  const crop = env.state.draws.find(args => args.length === 9);
  assert.deepEqual(crop.slice(1), [200, 100, 1600, 900, 0, 0, 720, 405], 'Crop accounts for device pixel ratio');
});

test('Capture rejects stale Udemy lectures, inactive tabs, seeking and a player that moves during fallback', async () => {
  let env = captureEnvironment();
  env.location.pathname = '/course/test/learn/lecture/124';
  assert.equal(await captureFrame(1, 2, env.id), null);
  env = captureEnvironment();
  env.state.active = 7;
  assert.equal(await captureFrame(1, 2, env.id), null);
  assert.equal(env.state.reads, 0);
  env = captureEnvironment();
  env.video.seeking = true;
  assert.equal(await captureFrame(1, 2, env.id), null);
  env = captureEnvironment({
    blocked: true,
    onCapture: location => {
      location.pathname = '/course/test/learn/lecture/124';
    },
  });
  assert.equal(await captureFrame(1, 2, env.id), null);
  env = captureEnvironment({
    blocked: true,
    onCapture: (_, state) => {
      state.active = 9;
    },
  });
  assert.equal(await captureFrame(1, 2, env.id), null);
  env = captureEnvironment({
    blocked: true,
    onCapture: (_, __, video) => {
      video.getBoundingClientRect = () => ({left: 150, top: 50, right: 950, bottom: 500});
    },
  });
  assert.equal(await captureFrame(1, 2, env.id), null);
  env = captureEnvironment({
    onDecode: location => {
      location.pathname = '/course/test/learn/lecture/124';
    },
  });
  assert.equal(await captureFrame(1, 2, env.id), null, 'Direct captures also recheck lecture identity');
});

test('Blank captures show a useful error and YouTube capture still skips advertisements', async () => {
  let env = captureEnvironment({blank: true});
  await assert.rejects(captureFrame(1, 2, env.id), /video capture is blank/);
  env = captureEnvironment({platform: 'youtube'});
  assert.equal((await captureFrame(1, 2, env.id)).start, 42);
  env.state.ad = true;
  assert.equal(await captureFrame(1, 2, env.id), null);
});

test('Captured Udemy screenshots persist per lecture and appear in saved Study Studio notes', async () => {
  installMockEnv();
  const env = captureEnvironment();
  const frame = await captureFrame(1, 2, env.id);
  const {writeHistory, readHistory} = await import('../../src/extension/backend/database/history.ts');
  await writeHistory(env.id, [['frame:42', frame]]);
  const saved = await readHistory(env.id);
  for (const language of ['english', 'hinglish', 'hindi']) {
    const notes = buildLectureNotes(env.id, saved, language);
    assert.equal(notes.entries[0].frames[0].start, 42);
    assert.equal(notes.entries[0].frames[0].image, frame.image);
  }
  assert.deepEqual(await readHistory(env.id.replace('123', '124')), []);
});
