import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {EXT_DIR} from './ext-dir.js';

// Code CDNs resolve to nothing, so the run only works if the ONNX Runtime ships in the package.
const NO_CDNS = ['*.jsdelivr.net', 'unpkg.com', '*.unpkg.com', 'cdnjs.cloudflare.com', 'esm.sh']
  .map(host => `MAP ${host} ~NOTFOUND`)
  .join(', ');

test('Whisper loads its runtime from the package and transcribes on the WASM backend', {timeout: 240000}, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ln-whisper-e2e-'));
  const context = await chromium.launchPersistentContext(dir, {
    channel: 'chromium',
    headless: true,
    args: [
      '--disable-extensions-except=' + EXT_DIR,
      '--load-extension=' + EXT_DIR,
      '--no-sandbox',
      // No WebGPU, so the WASM runtime from build/ort/ is the one that runs.
      '--disable-gpu',
      '--host-resolver-rules=' + NO_CDNS,
    ],
  });
  try {
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    const page = await context.newPage();
    await page.goto(new URL('/extension/pages/study.html', worker.url()).href);
    const result = await page.evaluate(async () => {
      const whisper = new Worker(chrome.runtime.getURL('build/whisper-worker.js'), {type: 'module'});
      const next = type =>
        new Promise((resolve, reject) => {
          whisper.onmessage = ({data}) => {
            if (data.type === type) resolve(data);
            else if (data.type.endsWith('error')) reject(new Error(data.type + ': ' + data.error));
          };
          whisper.onerror = event => reject(new Error('worker crashed: ' + event.message));
        });
      whisper.postMessage({type: 'init', ortBaseUrl: chrome.runtime.getURL('build/ort/')});
      await next('ready');
      // Two seconds of a quiet tone: enough to run the model end to end.
      const samples = Float32Array.from({length: 32000}, (_, i) => 0.01 * Math.sin(i / 10));
      whisper.postMessage({type: 'transcribe', id: 1, samples, offsetSeconds: 0, durationSeconds: 2});
      const done = await next('chunk-result');
      whisper.terminate();
      const adapter = await navigator.gpu?.requestAdapter().catch(() => null);
      return {gpu: Boolean(adapter), rows: done.rows};
    });
    assert.equal(result.gpu, false, 'WebGPU is off, so the WASM backend ran');
    assert.ok(Array.isArray(result.rows));
  } finally {
    await context.close();
    rmSync(dir, {recursive: true, force: true});
  }
});
