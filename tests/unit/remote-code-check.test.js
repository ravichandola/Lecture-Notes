import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {REQUIRED_RUNTIME, findRemoteCode} from '../../scripts/check-remote-code.mjs';

const manifest = {
  manifest_version: 3,
  background: {service_worker: 'extension/background.js'},
  content_security_policy: {extension_pages: "script-src 'self' 'wasm-unsafe-eval'; object-src 'self';"},
};

function makePackage(files = {}, overrides = {}) {
  const root = mkdtempSync(join(tmpdir(), 'ln-remote-code-'));
  const all = {
    'manifest.json': JSON.stringify({...manifest, ...overrides}),
    'extension/background.js': 'fetch("https://generativelanguage.googleapis.com/v1beta/models")',
    ...Object.fromEntries(REQUIRED_RUNTIME.map(path => [path, 'local'])),
    ...files,
  };
  for (const [path, content] of Object.entries(all)) {
    mkdirSync(dirname(join(root, path)), {recursive: true});
    writeFileSync(join(root, path), content);
  }
  return root;
}

async function problemsFor(files, overrides) {
  const root = makePackage(files, overrides);
  try {
    return await findRemoteCode(root);
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
}

test('a package with only local code and remote data passes', async () => {
  assert.deepEqual(
    await problemsFor({
      'build/a.js': 'fetch("https://huggingface.co/onnx-community/whisper-tiny/resolve/main/x.onnx")',
    }),
    [],
  );
});

test('the CDN fallbacks Chrome Web Store rejected are caught', async () => {
  const problems = await problemsFor({
    'build/ffmpeg/const.js': 'export const CORE_URL = `https://unpkg.com/@ffmpeg/core@${v}/dist/umd/ffmpeg-core.js`;',
    'build/whisper-worker.js': 'const p=`https://cdn.jsdelivr.net/npm/onnxruntime-web@${v}/dist/`;',
  });
  assert.ok(problems.some(p => p.startsWith('build/ffmpeg/const.js') && p.includes('unpkg.com')));
  assert.ok(problems.some(p => p.startsWith('build/whisper-worker.js') && p.includes('jsdelivr.net')));
});

test('remote scripts, WebAssembly and loaders are caught on any host', async () => {
  const problems = await problemsFor({
    'build/a.js': 'WebAssembly.instantiateStreaming(fetch("https://example.com/core.wasm"))',
    'build/b.js': 'importScripts("https://example.com/lib")',
    'extension/pages/p.html': '<script src="//example.com/x"></script>',
  });
  assert.equal(problems.length, 3, problems.join('\n'));
});

test('CDN hosts are found inside binaries', async () => {
  const problems = await problemsFor({'build/x.wasm': '\0\0https://unpkg.com/pkg\0'});
  assert.ok(problems.some(p => p.startsWith('build/x.wasm')));
});

test('a missing runtime file or a relaxed CSP fails', async () => {
  const root = makePackage({}, {content_security_policy: {extension_pages: "script-src 'self' https://cdn.example"}});
  rmSync(join(root, 'build/ort/ort-wasm-simd-threaded.asyncify.wasm'));
  try {
    const problems = await findRemoteCode(root);
    assert.ok(problems.some(p => p.includes('asyncify.wasm is missing')));
    assert.ok(problems.some(p => p.includes('https://cdn.example')));
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
});
