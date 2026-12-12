import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeAiMode,
  probeChromeAiCapabilities,
  readAiMode,
  resolveActiveEngine,
  writeAiMode,
} from '../../src/extension/backend/platform/ai/capabilities.ts';
import {getAiRuntimeState} from '../../src/extension/backend/platform/ai/router.ts';

test('probeChromeAiCapabilities reports unavailable cleanly when Chrome AI globals are absent', async () => {
  const caps = await probeChromeAiCapabilities();
  assert.equal(caps.languageModel, 'unavailable');
  assert.equal(caps.languageModelVision, 'unavailable');
  assert.equal(caps.summarizer, 'unavailable');
  assert.equal(caps.writer, 'unavailable');
  assert.equal(caps.rewriter, 'unavailable');
  assert.equal(caps.proofreader, 'unavailable');
  assert.equal(caps.translator, false);
  assert.equal(caps.languageDetector, 'unavailable');
});

test('probeChromeAiCapabilities detects available and downloadable Chrome Built-in AI APIs', async () => {
  globalThis.LanguageModel = {
    availability: async opts => (opts?.expectedInputs?.some(i => i.type === 'image') ? 'downloadable' : 'available'),
    create: async () => ({prompt: async () => '', destroy: () => {}}),
  };
  globalThis.Summarizer = {
    availability: async () => 'available',
    create: async () => ({summarize: async () => '', destroy: () => {}}),
  };
  globalThis.Translator = {
    availability: async () => 'available',
    create: async () => ({translate: async () => '', destroy: () => {}}),
  };
  try {
    const caps = await probeChromeAiCapabilities();
    assert.equal(caps.languageModel, 'available');
    assert.equal(caps.languageModelVision, 'downloadable');
    assert.equal(caps.summarizer, 'available');
    assert.equal(caps.translator, true);
    assert.equal(caps.writer, 'unavailable');
  } finally {
    delete globalThis.LanguageModel;
    delete globalThis.Summarizer;
    delete globalThis.Translator;
  }
});

test('resolveActiveEngine respects auto, chrome, and gemini switcher modes', async () => {
  const supported = {
    languageModel: 'available',
    languageModelVision: 'unavailable',
    summarizer: 'available',
    writer: 'unavailable',
    rewriter: 'unavailable',
    proofreader: 'unavailable',
    translator: false,
    languageDetector: 'unavailable',
  };
  const unsupported = {
    ...supported,
    languageModel: 'unavailable',
    summarizer: 'unavailable',
  };

  assert.equal(resolveActiveEngine('auto', true, supported), 'gemini');
  assert.equal(resolveActiveEngine('auto', false, supported), 'chrome');
  assert.equal(resolveActiveEngine('auto', false, unsupported), 'none');
  assert.equal(resolveActiveEngine('chrome', true, supported), 'chrome');
  assert.equal(resolveActiveEngine('gemini', false, supported), 'none');
  assert.equal(resolveActiveEngine('gemini', true, unsupported), 'gemini');
  assert.equal(normalizeAiMode('invalid'), 'auto');
});

test('AI mode persists in chrome.storage.local and getAiRuntimeState resolves engine', async () => {
  const localStore = {};
  globalThis.chrome = {
    storage: {
      local: {
        get: async key => ({[key]: localStore[key]}),
        set: async items => Object.assign(localStore, items),
      },
      session: {
        get: async () => ({geminiKey: 'test-key'}),
      },
    },
  };
  globalThis.LanguageModel = {
    availability: async () => 'available',
    create: async () => ({prompt: async () => '', destroy: () => {}}),
  };
  try {
    await writeAiMode('chrome');
    assert.equal(await readAiMode(), 'chrome');
    const state = await getAiRuntimeState();
    assert.equal(state.mode, 'chrome');
    assert.equal(state.hasGeminiKey, true);
    assert.equal(state.engine, 'chrome');
    assert.equal(state.chromeReady, true);
  } finally {
    delete globalThis.chrome;
    delete globalThis.LanguageModel;
  }
});
