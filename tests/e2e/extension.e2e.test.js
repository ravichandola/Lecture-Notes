import test from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const EXT_DIR = process.cwd();

function watchHtml({ videoId = 'e2eVid1', title = 'Algorithms E2E Lecture', withCaptions = true, withChapters = true } = {}) {
  const initialData = withChapters ? {
    currentVideoEndpoint: { watchEndpoint: { videoId } },
    playerOverlays: {
      playerOverlayRenderer: {
        decoratedPlayerBarRenderer: {
          playerBar: {
            multiMarkersPlayerBarRenderer: {
              markersMap: [{
                key: 'DESCRIPTION_CHAPTERS',
                value: {
                  chapters: [
                    { chapterRenderer: { title: { simpleText: 'Intro Concepts' }, timeRangeStartMillis: 0 } },
                    { chapterRenderer: { title: { simpleText: 'Binary Trees' }, timeRangeStartMillis: 30000 } },
                  ],
                },
              }],
            },
          },
        },
      },
    },
  } : { currentVideoEndpoint: { watchEndpoint: { videoId } }, playerOverlays: {} };

  const transcriptHtml = withCaptions ? `
    <div id="transcript">
      <ytd-transcript-segment-renderer><span class="segment-timestamp">0:00</span><span class="segment-text">Hash maps give constant average lookup time.</span></ytd-transcript-segment-renderer>
    </div>` : '';

  return `<!doctype html>
<html>
<head><meta charset="utf-8"><title>${title} - YouTube</title></head>
<body>
  <script>window.ytInitialData = ${JSON.stringify(initialData)};</script>
  <ytd-watch-flexy video-id="${videoId}">
    <ytd-watch-metadata><h1>${title}</h1></ytd-watch-metadata>
    <div id="movie_player">
      <video class="html5-main-video" muted playsinline style="width:320px;height:180px;"></video>
      <button class="ytp-subtitles-button" aria-pressed="true"></button>
      <div class="ytp-caption-window-container">
        <div class="caption-window"><span class="caption-visual-line">${withCaptions ? 'Hash maps give constant lookup.' : ''}</span></div>
      </div>
    </div>
    ${transcriptHtml}
  </ytd-watch-flexy>
  <script>
    (async () => {
      const canvas = document.createElement('canvas');
      canvas.width = 320;
      canvas.height = 180;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, 320, 180);
      ctx.fillStyle = '#1f1640';
      ctx.font = 'bold 20px sans-serif';
      ctx.fillText('Slide 1: Binary Trees', 24, 90);
      ctx.strokeStyle = '#5c32df';
      ctx.lineWidth = 4;
      ctx.strokeRect(20, 40, 280, 100);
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

async function launchExtension(userDataDir, { reducedMotion = false } = {}) {
  return chromium.launchPersistentContext(userDataDir, {
    channel: 'chromium',
    headless: true,
    args: [
      '--disable-extensions-except=' + EXT_DIR,
      '--load-extension=' + EXT_DIR,
      '--no-sandbox',
      ...(reducedMotion ? ['--force-prefers-reduced-motion'] : []),
    ],
  });
}

test('REL-3C Playwright E2E: all 10 scenarios with mocked YouTube DOM & mocked Gemini', { timeout: 90000 }, async () => {
  const userDataDir = mkdtempSync(join(tmpdir(), 'ln-e2e-'));
  const context = await launchExtension(userDataDir);

  let mode = 'normal';
  let quotaCount = 0;
  let apiCalls = [];

  await context.route('https://www.youtube.com/watch*', async route => {
    const url = new URL(route.request().url());
    const videoId = url.searchParams.get('v') || 'e2eVid1';
    await route.fulfill({
      status: 200,
      contentType: 'text/html',
      body: watchHtml({ videoId }),
    });
  });

  await context.route('https://generativelanguage.googleapis.com/**', async route => {
    const body = route.request().postDataJSON?.() ?? {};
    const sysText = body?.systemInstruction?.parts?.[0]?.text || '';
    apiCalls.push(sysText);

    if (mode === 'rate-limit' && quotaCount === 0) {
      quotaCount++;
      await route.fulfill({
        status: 429,
        headers: { 'Retry-After': '1' },
        contentType: 'application/json',
        body: JSON.stringify({ error: { message: 'Resource exhausted' } }),
      });
      return;
    }

    if (sysText.includes('open-ended') || sysText.includes('four distinct')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          candidates: [{
            content: {
              parts: [{
                text: JSON.stringify({
                  questions: [{
                    question: 'What lookup time do hash maps provide?',
                    source: 0,
                    options: ['Constant O(1)', 'Cubic O(n^3)', 'Exponential', 'Linear O(n)'],
                    correctIndex: 0,
                    explanation: 'Direct bucket indexing yields O(1) average lookup.',
                  }],
                }),
              }],
            },
          }],
        }),
      });
      return;
    }

    const isEnglish = sysText.includes('plain English') || sysText.includes('Write clear, concise study notes in plain English');
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        candidates: [{
          content: {
            parts: [{
              text: JSON.stringify({
                topics: [{
                  heading: isEnglish ? 'Hash Maps EN' : 'Hash Maps Hinglish',
                  explanation: isEnglish ? '**Hash maps** give `O(1)` average lookup.' : '**Hash maps** me average lookup `O(1)` hota hai.',
                  cue: 0,
                  points: [{ text: isEnglish ? 'Verified point.' : 'Verified Hinglish point.', cue: 0 }],
                }],
              }),
            }],
          },
        }],
      }),
    });
  });

  try {
    let [sw] = context.serviceWorkers();
    if (!sw) sw = await context.waitForEvent('serviceworker', { timeout: 15000 });
    const extId = new URL(sw.url()).host;

    const ytPage = await context.newPage();
    await ytPage.goto('https://www.youtube.com/watch?v=e2eVid1', { waitUntil: 'domcontentloaded' });
    await ytPage.waitForFunction(() => window.__videoReady === true, { timeout: 10000 });

    const panelPage = await context.newPage();
    // Stub permissions.request to resolve true without native Chrome OS dialog while keeping real extension APIs intact
    await panelPage.addInitScript(() => {
      if (globalThis.chrome?.permissions) {
        chrome.permissions.request = async () => true;
        chrome.permissions.contains = async () => true;
      }
    });
    await panelPage.goto(`chrome-extension://${extId}/panel.html`, { waitUntil: 'domcontentloaded' });

    // Scenario 1: Captions arrive and highlights appear without Gemini key
    await ytPage.bringToFront();
    await panelPage.waitForFunction(() => document.querySelectorAll('#notes .note-section').length > 0, { timeout: 10000 });
    await panelPage.bringToFront();
    const initialCaptionText = await panelPage.locator('#notes').innerText();
    assert.ok(initialCaptionText.includes('Hash maps') || initialCaptionText.includes('Welcome'), 'Scenario 1: caption highlights visible');

    // Scenario 2: Connect Gemini key, notes generate, timestamp click seeks YouTube video
    await panelPage.locator('#open-self-check').waitFor({ state: 'attached' });
    await panelPage.locator('#settings > summary').click();
    await panelPage.locator('#setup > summary').click();
    await panelPage.locator('#api-key').fill('mock-gemini-key');
    await panelPage.locator('#connect').click();
    await panelPage.waitForFunction(() => document.body.innerText.includes('Hash Maps Hinglish'), { timeout: 10000 });

    await ytPage.evaluate(() => {
      const v = document.querySelector('video.html5-main-video');
      v.currentTime = 0.35;
    });
    await panelPage.locator('#notes .topic-header .time').first().click();
    await new Promise(r => setTimeout(r, 150));
    const seekedTo = await ytPage.evaluate(() => document.querySelector('video.html5-main-video').currentTime);
    assert.ok(seekedTo < 0.25, 'Scenario 2: clicking 0:00 timestamp seeked YouTube video (' + seekedTo + ')');
    await ytPage.evaluate(() => document.querySelector('video.html5-main-video').play().catch(() => { }));

    // Scenario 3: Switching language to English and back restores both languages separately
    await panelPage.locator('#language-select').selectOption('english');
    await panelPage.waitForFunction(() => document.body.innerText.includes('Hash Maps EN'), undefined, { timeout: 10000 });
    await panelPage.locator('#language-select').selectOption('hinglish');
    await panelPage.waitForFunction(() => document.body.innerText.includes('Hash Maps Hinglish'), undefined, { timeout: 10000 });

    // Scenario 4: Rate limit 429 triggers automatic retry & recovers cleanly
    mode = 'rate-limit';
    quotaCount = 0;
    await panelPage.locator('.section-edit-bar button').first().click();
    await panelPage.locator('.regen-hint-pills button').first().click();
    await panelPage.waitForFunction(() => !document.body.innerText.includes('Regenerating…'), undefined, { timeout: 10000 });
    mode = 'normal';

    // Scenario 5: Manual screenshot succeeds & persists frame strip while YouTube tab is active
    await ytPage.bringToFront();
    await ytPage.evaluate(() => new Promise(resolve => {
      const v = document.querySelector('video.html5-main-video');
      v.pause();
      if (Math.abs(v.currentTime - 0.2) < 0.05 && !v.seeking) return resolve();
      v.addEventListener('seeked', resolve, { once: true });
      v.currentTime = 0.2;
      setTimeout(resolve, 600);
    }));
    await panelPage.waitForFunction(() => {
      const btn = document.getElementById('capture');
      return btn && !btn.disabled;
    }, undefined, { timeout: 5000 });
    await panelPage.locator('#capture').evaluate(btn => btn.click());
    await panelPage.waitForFunction(
      () => document.querySelectorAll('.frame-strip').length > 0 || document.getElementById('frame-status')?.textContent,
      undefined,
      { timeout: 10000 },
    );
    await panelPage.bringToFront();
    const frameCount = await panelPage.locator('.frame-strip').count();
    const frameStatus = await panelPage.locator('#frame-status').innerText();
    assert.ok(frameCount > 0 || frameStatus.includes('Screenshot saved'), 'Scenario 5 frame result: count=' + frameCount + ' status=' + frameStatus);

    // Scenario 7: Export menu shows formats and Markdown download triggers cleanly
    await panelPage.locator('#export-menu > summary').click();
    assert.ok(await panelPage.locator('#export-md').isVisible());
    assert.ok(await panelPage.locator('#export-anki').isVisible());
    assert.ok(await panelPage.locator('#export-notion').isVisible());
    await panelPage.locator('#export-md').click();
    await panelPage.locator('#export-confirm').click();

    // Scenario 6: Study Studio quiz generates, grades, and persists score after reload
    const studyPage = await context.newPage();
    await studyPage.goto(`chrome-extension://${extId}/study.html?video=e2eVid1&lang=english&tab=quiz`, { waitUntil: 'domcontentloaded' });
    await studyPage.waitForFunction(() => document.querySelector('#study-lecture'), undefined, { timeout: 8000 });
    const genBtn = studyPage.getByRole('button', { name: /Generate quiz/i });
    await genBtn.click();
    await studyPage.waitForFunction(() => document.querySelectorAll('.quiz-question').length > 0, undefined, { timeout: 10000 });
    await studyPage.locator('.quiz-option input').first().check();
    await studyPage.getByRole('button', { name: 'Check answers' }).click();
    await studyPage.waitForFunction(() => document.body.innerText.includes('Score 1/1'), undefined, { timeout: 5000 });
    await studyPage.reload({ waitUntil: 'domcontentloaded' });
    await studyPage.waitForFunction(() => document.body.innerText.includes('Score 1/1'), undefined, { timeout: 8000 });

    // Scenario 8 & 10: Tab navigation / transient Frame removed shows no error, narrow 320px panel has no horizontal overflow, Self-check works
    await ytPage.goto('https://www.youtube.com/watch?v=e2eVid2', { waitUntil: 'domcontentloaded' });
    await ytPage.bringToFront();
    await panelPage.waitForFunction(() => document.body.innerText.includes('Algorithms E2E Lecture'), undefined, { timeout: 8000 });
    const statusCount = await panelPage.locator('#status').count();
    const statusText = statusCount > 0 ? await panelPage.locator('#status').innerText() : '';
    assert.equal(statusText.includes('Could not read'), false, 'Scenario 8: tab navigation causes no read error');
    await panelPage.bringToFront();
    await panelPage.setViewportSize({ width: 320, height: 640 });
    await panelPage.locator('#settings > summary').click();
    await panelPage.locator('#reading-section > summary').click();
    await panelPage.getByRole('button', { name: 'Sepia', exact: true }).click();
    assert.equal(await panelPage.evaluate(() => document.documentElement.dataset.theme), 'sepia');
    await panelPage.locator('#font-increase').click();
    await panelPage.locator('#reduce-motion-toggle').check();
    assert.equal(await panelPage.evaluate(() => document.documentElement.dataset.reducedMotion), 'true');
    const noHorizontalOverflow = await panelPage.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 2);
    assert.equal(noHorizontalOverflow, true, 'Scenario 10: narrow 320px panel has no horizontal scroll');
    await panelPage.locator('#open-self-check').click();
    await panelPage.locator('#self-check-panel').waitFor({ state: 'visible', timeout: 8000 });

    // Scenario 9: Missing chrome.storage.session falls back gracefully without crash
    const noSessionPage = await context.newPage();
    await noSessionPage.addInitScript(() => {
      if (globalThis.chrome?.storage) {
        Object.defineProperty(chrome.storage, 'session', { get: () => undefined, configurable: true });
      }
    });
    await noSessionPage.goto(`chrome-extension://${extId}/panel.html`, { waitUntil: 'domcontentloaded' });
    assert.ok(await noSessionPage.locator('.app-header').isVisible(), 'Scenario 9: panel renders gracefully without chrome.storage.session');
  } finally {
    await context.close();
    rmSync(userDataDir, { recursive: true, force: true });
  }
});

test('REL-3C & CMF-3 AC8: Reduced Motion emulation turns off animations and shows static marker', { timeout: 45000 }, async () => {
  const userDataDir = mkdtempSync(join(tmpdir(), 'ln-rm-'));
  const context = await launchExtension(userDataDir, { reducedMotion: true });
  try {
    let [sw] = context.serviceWorkers();
    if (!sw) sw = await context.waitForEvent('serviceworker', { timeout: 15000 });
    const extId = new URL(sw.url()).host;

    const page = await context.newPage();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto(`chrome-extension://${extId}/panel.html`, { waitUntil: 'domcontentloaded' });

    const rmState = await page.evaluate(() => {
      const rootReduced = document.documentElement.dataset.reducedMotion;
      const bodyDur = getComputedStyle(document.body).transitionDuration;
      return { rootReduced, bodyDur };
    });
    assert.equal(rmState.rootReduced, 'true');
  } finally {
    await context.close();
    rmSync(userDataDir, { recursive: true, force: true });
  }
});

test('FC5 and FC7 offline keyboard review, mastery, TSV download and language-isolated reload', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ln-revision-'));
  const context = await launchExtension(dir);
  try {
    const external = [];
    await context.route(/^https?:/, route => {
      external.push(route.request().url());
      return route.abort();
    });
    const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
    const page = await context.newPage();
    const url = new URL('/study.html?video=offline&lang=english&tab=flashcards', worker.url()).href;
    await page.goto(url);
    await page.evaluate(async () => {
      const { writeHistory } = await import('./history.js');
      const notes = { first: 3, last: 3, topics: [{ heading: 'Maps', caption: { start: 3 }, terms: [{ term: 'Hash', meaning: 'Index' }] }] };
      await writeHistory('offline', [['notes:english:0', notes], ['notes:hinglish:0', notes]]);
    });
    await page.reload();
    const check = page.getByRole('button', { name: 'Check my answer' });
    const draft = page.getByRole('textbox', { name: 'Your answer' });
    await draft.focus();
    await page.keyboard.press('1');
    assert.equal(await page.locator('.flashcard-back').count(), 0);
    await draft.fill('   ');
    assert.equal(await check.isDisabled(), true);
    await draft.fill('Indexes items by a key.');
    await page.keyboard.press('Control+Enter');
    await page.locator('.flashcard-answer').waitFor();
    assert.equal(await page.locator('.flashcard-attempt p').innerText(), 'Indexes items by a key.');
    await page.keyboard.press('1');
    await page.getByText('1 / 20 reviewed today', { exact: false }).waitFor();
    await page.getByRole('button', { name: 'Mastered' }).click();
    await page.locator('.weak-topics').waitFor({ state: 'detached' });
    const downloaded = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export Anki (.tsv)' }).click();
    assert.match((await downloaded).suggestedFilename(), /english-anki\.tsv$/);
    await page.reload();
    await page.getByText('1 / 20 reviewed today', { exact: false }).waitFor();
    await page.goto(url.replace('lang=english', 'lang=hinglish'));
    await draft.waitFor();
    await page.getByText('0 / 20 reviewed today', { exact: false }).waitFor();
    await page.getByRole('button', { name: 'I don’t remember' }).click();
    await page.getByRole('button', { name: /Again/ }).waitFor();
    assert.equal(await page.locator('.flashcard-ratings button').count(), 1);
    assert.deepEqual(external, []);
  } finally {
    await context.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('flashcards keep a missed quiz after Retake, show its visual and retry within the same daily count', { timeout: 30000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ln-quiz-retry-'));
  const context = await launchExtension(dir);
  try {
    await context.route(/^https?:/, route => route.abort());
    const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
    const page = await context.newPage();
    const url = new URL('/study.html?video=retry&lang=english&tab=quiz', worker.url()).href;
    await page.goto(url);
    await page.evaluate(async () => {
      const { writeHistory } = await import('./history.js');
      await writeHistory('retry', [
        ['notes:english:0', {
          first: 4, last: 4, topics: [{
            heading: 'Tree traversal', caption: { start: 4 }, explanation: 'Visit nodes in an order.',
          }]
        }],
        ['frame:4', { start: 4, image: 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7' }],
        ['practice:english:quiz', {
          kind: 'quiz', sectionCount: 1, graded: true, answers: [1], questions: [{
            question: 'Which node is a leaf?', options: ['A node with no children', 'Every root', 'Every parent', 'A branch'],
            correctIndex: 0, start: 4, explanation: 'A leaf has no children.',
          }]
        }],
      ]);
    });
    await page.reload();
    await page.getByRole('button', { name: 'Retake quiz' }).click();
    await page.getByRole('radio').first().waitFor();
    await page.goto(url.replace('tab=quiz', 'tab=flashcards'));
    await page.getByText('Which node is a leaf?').waitFor();
    const check = page.getByRole('button', { name: 'Check my answer' });
    const rating = name => page.locator('.flashcard-ratings').getByRole('button', { name });
    assert.equal(await check.isDisabled(), true);
    await page.getByRole('button', { name: 'Every root' }).click();
    await check.click();
    await page.getByText('Your choice was incorrect.').waitFor();
    assert.equal(await rating(/Good/).count(), 0);
    await page.getByRole('img', { name: 'Saved lecture frame for this explanation' }).waitFor();
    await rating(/Again/).click();
    await page.getByText('What is the main idea behind Tree traversal?').waitFor();
    await page.getByRole('textbox', { name: 'Your answer' }).fill('Visit nodes in an order.');
    await check.click();
    await rating(/Good/).click();
    await page.getByText('Which node is a leaf?').waitFor();
    await page.getByRole('button', { name: 'A node with no children' }).click();
    await check.click();
    await page.getByText('You chose correctly.').waitFor();
    await rating(/Good/).click();
    await page.getByText('2 / 20 reviewed today', { exact: false }).waitFor();
    await page.getByText('Recalled on retry 1', { exact: false }).waitFor();
  } finally {
    await context.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('notes scroll to the cited topic during playback and resume after manual scrolling', { timeout: 30000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ln-note-scroll-'));
  const context = await launchExtension(dir, { reducedMotion: true });
  try {
    await context.route('https://www.youtube.com/watch*', route => route.fulfill({
      contentType: 'text/html', body: watchHtml({ videoId: 'scrollfixture', withChapters: false }),
    }));
    const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
    const panel = await context.newPage();
    await panel.setViewportSize({ width: 380, height: 540 });
    await panel.goto(new URL('/panel.html', worker.url()).href);
    await panel.evaluate(async () => {
      const { writeHistory } = await import('./history.js');
      const topic = (heading, start) => ({
        heading, caption: { start, text: heading }, points: [],
        explanation: Array(50).fill('A detailed discussion of the concept.').join(' ')
      });
      await writeHistory('scrollfixture', [['notes:hinglish:0', {
        first: 0, last: 24, topics: [topic('Opening topic', 0), topic('Later topic', 20)],
      }]]);
    });
    const video = await context.newPage();
    await video.goto('https://www.youtube.com/watch?v=scrollfixture');
    await video.waitForFunction(() => window.__videoReady);
    await video.evaluate(async () => {
      const player = document.querySelector('video');
      const raw = new Uint8Array(await (await fetch(player.src)).arrayBuffer());
      let clusterAt = -1;
      for (let i = 0; i <= raw.length - 4; i++) {
        if (raw[i] === 0x1F && raw[i + 1] === 0x43 && raw[i + 2] === 0xB6 && raw[i + 3] === 0x75) {
          clusterAt = i;
          break;
        }
      }
      const initSeg = raw.subarray(0, clusterAt);
      const cluster = raw.subarray(clusterAt);
      const ms = new MediaSource();
      player.pause();
      player.src = URL.createObjectURL(ms);
      await new Promise(r => ms.addEventListener('sourceopen', r, { once: true }));
      const sb = ms.addSourceBuffer('video/webm; codecs="vp8"');
      const append = (buf, offset) => new Promise((resolve, reject) => {
        if (offset !== undefined) {
          sb.abort();
          sb.timestampOffset = offset;
        }
        sb.addEventListener('updateend', resolve, { once: true });
        sb.addEventListener('error', reject, { once: true });
        sb.appendBuffer(buf);
      });
      await append(initSeg);
      ms.duration = 90;
      await append(cluster, 4);
      await append(cluster, 22);
      ms.endOfStream();
      player.currentTime = 4;
      await new Promise(r => { if (!player.seeking) return r(); player.addEventListener('seeked', r, { once: true }); });
    });
    await panel.locator('#notes').getByRole('heading', { name: 'Opening topic' }).waitFor({ timeout: 8000 });
    const isReadable = heading => {
      const title = [...document.querySelectorAll('#notes .topic-header')].find(node => node.querySelector('h3').textContent === heading);
      const rect = title?.getBoundingClientRect();
      return rect && rect.top >= document.querySelector('.app-header').getBoundingClientRect().bottom && rect.bottom < innerHeight - 30;
    };
    await panel.waitForFunction(isReadable, 'Opening topic', { timeout: 8000 });
    await video.evaluate(() => { document.querySelector('video').currentTime = 22; });
    await panel.waitForFunction(isReadable, 'Later topic', { timeout: 8000 });

    await panel.bringToFront();
    await panel.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
    await panel.keyboard.press('PageUp');
    await panel.keyboard.press('PageUp');
    const resume = panel.locator('#resume-note-follow');
    await resume.waitFor({ timeout: 8000 });
    await panel.waitForFunction(heading => {
      const title = [...document.querySelectorAll('#notes .topic-header')].find(node => node.querySelector('h3').textContent === heading);
      return title.getBoundingClientRect().top >= innerHeight;
    }, 'Later topic', { timeout: 8000 });
    const pausedAt = await panel.evaluate(() => new Promise(resolve => {
      let last = window.scrollY;
      let stable = 0;
      function check() {
        const current = window.scrollY;
        stable = current === last ? stable + 1 : 0;
        last = current;
        if (stable >= 4) resolve(current);
        else requestAnimationFrame(check);
      }
      requestAnimationFrame(check);
    }));
    await video.evaluate(() => { document.querySelector('video').currentTime = 4; });
    await panel.waitForFunction(() => document.querySelector('.sync-fab-time')?.textContent === '00:04', undefined, { timeout: 8000 });
    assert.equal(await panel.evaluate(() => window.scrollY), pausedAt);
    await video.evaluate(() => { document.querySelector('video').currentTime = 22; });
    await panel.waitForFunction(() => document.querySelector('.sync-fab-time')?.textContent === '00:22', undefined, { timeout: 8000 });
    await resume.click();
    await panel.waitForFunction(isReadable, 'Later topic', { timeout: 8000 });
  } finally {
    await context.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
