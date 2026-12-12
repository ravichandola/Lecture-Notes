import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {EXT_DIR} from './ext-dir.js';

function watchHtml() {
  const initialData = {
    currentVideoEndpoint: {watchEndpoint: {videoId: 'chromeAiVid1'}},
    playerOverlays: {},
  };
  return `<!doctype html>
<html>
<head><meta charset="utf-8"><title>Chrome Built-in AI Lecture - YouTube</title></head>
<body>
  <script>window.ytInitialData = ${JSON.stringify(initialData)};</script>
  <ytd-watch-flexy video-id="chromeAiVid1">
    <ytd-watch-metadata><h1>Chrome Built-in AI Lecture</h1></ytd-watch-metadata>
    <div id="movie_player">
      <video class="html5-main-video" muted playsinline style="width:320px;height:180px;"></video>
      <button class="ytp-subtitles-button" aria-pressed="true"></button>
      <div class="ytp-caption-window-container">
        <div class="caption-window"><span class="caption-visual-line">Binary trees organize data hierarchically.</span></div>
      </div>
    </div>
    <div id="transcript">
      <ytd-transcript-segment-renderer><span class="segment-timestamp">0:00</span><span class="segment-text">Binary trees organize data hierarchically.</span></ytd-transcript-segment-renderer>
      <ytd-transcript-segment-renderer><span class="segment-timestamp">0:16</span><span class="segment-text">Left child is smaller than root in BST.</span></ytd-transcript-segment-renderer>
    </div>
  </ytd-watch-flexy>
  <script>
    (async () => {
      const canvas = document.createElement('canvas');
      canvas.width = 320;
      canvas.height = 180;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, 320, 180);
      ctx.fillStyle = '#1a132b';
      ctx.font = 'bold 18px sans-serif';
      ctx.fillText('BST Root = 10', 40, 90);
      const rec = new MediaRecorder(canvas.captureStream(10), {mimeType: 'video/webm'});
      const chunks = [];
      rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
      rec.start(100);
      await new Promise(r => setTimeout(r, 450));
      rec.stop();
      await new Promise(r => { rec.onstop = r; });
      const video = document.querySelector('video.html5-main-video');
      video.src = URL.createObjectURL(new Blob(chunks, {type: 'video/webm'}));
      await new Promise(r => video.addEventListener('canplay', r, {once: true}));
      await video.play().catch(() => {});
      if (!video.ended) {
        await new Promise(r => {
          video.addEventListener('ended', r, {once: true});
          setTimeout(r, 1200);
        });
      }
      window.__videoReady = true;
    })();
  </script>
</body>
</html>`;
}

test(
  'Chrome Built-in AI E2E: generates notes, explains slide, switches modes, and runs Ask/Quiz without Gemini key',
  {timeout: 90000},
  async () => {
    const userDataDir = mkdtempSync(join(tmpdir(), 'ln-chromeai-e2e-'));
    const context = await chromium.launchPersistentContext(userDataDir, {
      channel: 'chromium',
      headless: true,
      args: ['--disable-extensions-except=' + EXT_DIR, '--load-extension=' + EXT_DIR, '--no-sandbox'],
    });

    await context.route('https://www.youtube.com/watch*', async route => {
      await route.fulfill({status: 200, contentType: 'text/html', body: watchHtml()});
    });

    try {
      let [sw] = context.serviceWorkers();
      if (!sw) sw = await context.waitForEvent('serviceworker', {timeout: 15000});
      const extId = new URL(sw.url()).host;

      await context.addInitScript(() => {
        if (globalThis.chrome?.permissions) {
          globalThis.chrome.permissions.request = async () => true;
          globalThis.chrome.permissions.contains = async () => true;
        }
        globalThis.LanguageDetector = {
          availability: async () => 'available',
          create: async () => ({detect: async () => [{detectedLanguage: 'en', confidence: 0.99}], destroy: () => {}}),
        };
        globalThis.Summarizer = {
          availability: async () => 'available',
          create: async () => ({summarize: async () => '- Binary trees organize data.', destroy: () => {}}),
        };
        globalThis.Rewriter = {
          availability: async () => 'available',
          create: async () => ({rewrite: async text => `Concise: ${text}`, destroy: () => {}}),
        };
        globalThis.LanguageModel = {
          availability: async () => 'available',
          create: async () => ({
            prompt: async input => {
              if (Array.isArray(input)) {
                return 'Slide shows BST root value 10.';
              }
              if (typeof input === 'string' && input.includes('"question"')) {
                return JSON.stringify({
                  found: true,
                  segments: [{text: 'BST places smaller nodes on the left.', cues: [0]}],
                });
              }
              if (typeof input === 'string' && input.includes('"batch"')) {
                return JSON.stringify({
                  questions: [
                    {
                      question: 'Where are smaller keys stored in a BST?',
                      source: 0,
                      options: ['Left subtree', 'Right subtree', 'Root only', 'Heap tail'],
                      correctIndex: 0,
                      explanation: 'BST invariant keeps smaller keys left.',
                    },
                  ],
                });
              }
              return JSON.stringify({
                topics: [
                  {
                    heading: 'Binary Search Trees (On-Device)',
                    explanation: '**Binary trees** organize nodes so smaller keys go left.',
                    cue: 0,
                    points: [{text: 'Left child < root in a BST.', cue: 0}],
                  },
                ],
              });
            },
            destroy: () => {},
          }),
        };
      });

      const ytPage = await context.newPage();
      await ytPage.goto('https://www.youtube.com/watch?v=chromeAiVid1', {waitUntil: 'domcontentloaded'});
      await ytPage.waitForFunction(() => window.__videoReady === true, undefined, {timeout: 10000});

      const panelPage = await context.newPage();
      await panelPage.goto(`chrome-extension://${extId}/extension/pages/panel.html`, {waitUntil: 'domcontentloaded'});
      await ytPage.bringToFront();

      // Without any Gemini key, notes generate automatically via Chrome Built-in AI.
      await panelPage.waitForFunction(
        () => (document.getElementById('notes')?.textContent || '').includes('Binary Search Trees (On-Device)'),
        undefined,
        {timeout: 15000},
      );

      // Settings shows Built-in AI active and allows switching modes.
      await panelPage.click('#settings summary');
      assert.equal(await panelPage.textContent('#ai-engine-badge'), 'Built-in AI');
      await panelPage.click('#ai-engine-section summary');
      await panelPage.click('#ai-mode-gemini');
      await panelPage.waitForFunction(
        () => document.getElementById('ai-engine-badge')?.textContent === 'Off',
        undefined,
        {timeout: 5000},
      );
      await panelPage.click('#ai-mode-auto');
      await panelPage.waitForFunction(
        () => document.getElementById('ai-engine-badge')?.textContent === 'Built-in AI',
        undefined,
        {timeout: 5000},
      );

      // Screenshot + Explain slide with on-device multimodal Prompt API.
      await ytPage.bringToFront();
      await panelPage.click('#capture');
      await panelPage.waitForFunction(
        () => /Screenshot saved/.test(document.getElementById('frame-status')?.textContent || ''),
        undefined,
        {timeout: 10000},
      );
      await panelPage.click('.frame-explain-btn');
      await panelPage.waitForFunction(
        () => (document.querySelector('.frame-explanation')?.textContent || '').includes('BST root value 10'),
        undefined,
        {timeout: 10000},
      );

      // Open Study Studio without Gemini key -> Ask & Quiz run on Chrome Built-in AI.
      const studyPage = await context.newPage();
      await studyPage.goto(
        `chrome-extension://${extId}/extension/pages/study.html?video=chromeAiVid1&lang=hinglish&tab=ask`,
        {waitUntil: 'domcontentloaded'},
      );
      await studyPage.waitForSelector('#ask-input', {timeout: 10000});
      await studyPage.fill('#ask-input', 'How do binary trees organize data?');
      await studyPage.click('.ask-form button[type="submit"]');
      await studyPage.waitForFunction(
        () => (document.body.textContent || '').includes('BST places smaller nodes on the left.'),
        undefined,
        {timeout: 15000},
      );

      await studyPage.click('#study-tab-quiz');
      await studyPage.click('button:has-text("Generate quiz")');
      await studyPage.waitForFunction(
        () => (document.body.textContent || '').includes('Where are smaller keys stored in a BST?'),
        undefined,
        {timeout: 15000},
      );
    } finally {
      await context.close();
      rmSync(userDataDir, {recursive: true, force: true});
    }
  },
);
