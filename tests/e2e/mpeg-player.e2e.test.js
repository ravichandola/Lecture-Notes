import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {EXT_DIR} from './ext-dir.js';

// Builds a real MPEG-1 program stream with the bundled ffmpeg worker, so the
// test needs no binary fixture and no system ffmpeg.
async function createSampleMpeg(page, outputPath) {
  const base64 = await page.evaluate(async () => {
    const worker = new Worker(chrome.runtime.getURL('build/ffmpeg/worker.js'), {type: 'module'});
    let next = 0;
    const pending = new Map();
    const logs = [];
    worker.onmessage = ({data: {id, type, data}}) => {
      if (type === 'LOG') logs.push(data.message);
      const entry = pending.get(id);
      if (!entry) return;
      pending.delete(id);
      if (type === 'ERROR') entry.reject(new Error(String(data)));
      else entry.resolve(data);
    };
    const send = (type, data) =>
      new Promise((resolve, reject) => {
        const id = next++;
        pending.set(id, {resolve, reject});
        worker.postMessage({id, type, data});
      });
    await send('LOAD', {
      coreURL: chrome.runtime.getURL('build/ffmpeg/ffmpeg-core.js'),
      wasmURL: chrome.runtime.getURL('build/ffmpeg/ffmpeg-core.wasm'),
    });
    const code = await send('EXEC', {
      args: [
        '-f',
        'lavfi',
        '-i',
        'testsrc=size=320x180:rate=25',
        '-f',
        'lavfi',
        '-i',
        'sine=frequency=440:sample_rate=44100',
        '-t',
        '3',
        '-c:v',
        'mpeg1video',
        '-c:a',
        'mp2',
        '-f',
        'mpeg',
        '/sample.mpeg',
      ],
    });
    if (code !== 0) throw new Error('ffmpeg exited with ' + code + '\n' + logs.slice(-12).join('\n'));
    const bytes = await send('READ_FILE', {path: '/sample.mpeg'});
    worker.terminate();
    let binary = '';
    for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    return btoa(binary);
  });
  writeFileSync(outputPath, Buffer.from(base64, 'base64'));
}

test(
  'NoteStream Player converts an .mpeg lecture to MP4, plays it, and reuses the cached conversion',
  {timeout: 120000},
  async () => {
    const userDataDir = mkdtempSync(join(tmpdir(), 'ln-mpeg-e2e-'));
    const workDir = mkdtempSync(join(tmpdir(), 'ln-mpeg-files-'));
    const videoPath = join(workDir, 'mpeg-lecture.mpeg');
    const context = await chromium.launchPersistentContext(userDataDir, {
      channel: 'chromium',
      headless: true,
      args: ['--disable-extensions-except=' + EXT_DIR, '--load-extension=' + EXT_DIR, '--no-sandbox'],
    });
    try {
      let [sw] = context.serviceWorkers();
      if (!sw) sw = await context.waitForEvent('serviceworker', {timeout: 15000});
      const extId = new URL(sw.url()).host;
      const player = await context.newPage();
      await player.goto(`chrome-extension://${extId}/extension/pages/player.html`, {waitUntil: 'domcontentloaded'});

      await createSampleMpeg(player, videoPath);
      assert.equal(
        await player.evaluate(() => document.createElement('video').canPlayType('video/mpeg')),
        '',
        'Chrome cannot play MPEG natively, so conversion is required',
      );

      await player.setInputFiles('#local-video-input', videoPath);
      await player.waitForSelector('#mpeg-conversion', {timeout: 15000});
      await player.waitForFunction(
        () => {
          const video = document.getElementById('local-video-element');
          return video && video.readyState >= 2 && video.videoWidth === 320;
        },
        undefined,
        {timeout: 90000},
      );
      assert.equal(await player.locator('#mpeg-conversion').count(), 0);
      assert.equal(await player.locator('.player-error').count(), 0);
      const duration = await player.evaluate(() => document.getElementById('local-video-element').duration);
      assert.ok(duration > 2.5 && duration < 3.5, `converted duration ${duration}`);
      assert.match(
        new URL(player.url()).searchParams.get('video') || '',
        /mpeg-lecture-mpeg/,
        'lecture id comes from the original file',
      );

      const cached = await player.evaluate(async () => {
        const dir = await (await navigator.storage.getDirectory()).getDirectoryHandle('converted-videos');
        const names = [];
        for await (const name of dir.keys()) names.push(name);
        return names;
      });
      assert.equal(cached.length, 1, 'converted MP4 is cached in OPFS');

      // Reopening the same file uses the cached MP4 without showing the converter again.
      let sawConverter = false;
      await player.exposeFunction('__sawConverter', () => {
        sawConverter = true;
      });
      await player.reload({waitUntil: 'domcontentloaded'});
      await player.evaluate(() =>
        new MutationObserver(() => {
          if (document.getElementById('mpeg-conversion')) globalThis.__sawConverter();
        }).observe(document.body, {childList: true, subtree: true}),
      );
      const started = Date.now();
      await player.setInputFiles('#local-video-input', videoPath);
      await player.waitForFunction(
        () => {
          const video = document.getElementById('local-video-element');
          return video && video.readyState >= 2 && video.videoWidth === 320;
        },
        undefined,
        {timeout: 15000},
      );
      assert.ok(Date.now() - started < 10000, 'cached conversion opens quickly');
      assert.equal(sawConverter, false, 'no second conversion');
    } finally {
      await context.close();
      rmSync(userDataDir, {recursive: true, force: true});
      rmSync(workDir, {recursive: true, force: true});
    }
  },
);
