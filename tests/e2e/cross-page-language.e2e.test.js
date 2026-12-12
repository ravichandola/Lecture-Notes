import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {launchExtension, watchHtml} from './fixtures.js';

// The learner keeps the side panel and Study Studio open together and switches language in one of them.
test('notes created in one page appear live in the other page without a refresh', {timeout: 90000}, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ln-cross-'));
  const context = await launchExtension(dir);
  const requests = [];
  await context.route('https://www.youtube.com/watch*', route =>
    route.fulfill({status: 200, contentType: 'text/html', body: watchHtml({videoId: 'crossVid'})}),
  );
  await context.route('https://generativelanguage.googleapis.com/**', async route => {
    const system = route.request().postDataJSON?.()?.systemInstruction?.parts?.[0]?.text || '';
    const hindi = system.includes('Devanagari');
    requests.push(hindi ? 'hindi' : 'hinglish');
    await new Promise(resolve => setTimeout(resolve, 1500));
    await route.fulfill({
      json: {
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    topics: [
                      {
                        heading: hindi ? 'हैश मैप' : 'Hash Maps Hinglish',
                        explanation: hindi
                          ? 'हैश मैप में औसत lookup `O(1)` होता है।'
                          : 'Hash maps me average lookup `O(1)` hota hai.',
                        cue: 0,
                        points: [{text: hindi ? 'यह बिंदु है।' : 'Yeh point hai.', cue: 0}],
                      },
                    ],
                  }),
                },
              ],
            },
          },
        ],
      },
    });
  });
  try {
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    const extId = new URL(worker.url()).host;
    const youtube = await context.newPage();
    await youtube.goto('https://www.youtube.com/watch?v=crossVid', {waitUntil: 'domcontentloaded'});
    await youtube.waitForFunction(() => window.__videoReady === true, {timeout: 10000});

    const panel = await context.newPage();
    await panel.addInitScript(() => {
      if (globalThis.chrome?.permissions) {
        chrome.permissions.request = async () => true;
        chrome.permissions.contains = async () => true;
      }
    });
    await panel.goto(`chrome-extension://${extId}/extension/pages/panel.html`, {waitUntil: 'domcontentloaded'});
    await youtube.bringToFront();
    await panel.waitForFunction(() => document.querySelectorAll('#notes .note-section').length > 0, {timeout: 10000});
    await panel.bringToFront();
    await panel.locator('#settings > summary').click();
    await panel.locator('#setup > summary').click();
    await panel.locator('#api-key').fill('mock-key');
    await panel.locator('#connect').click();
    await panel.getByText('Hash Maps Hinglish').first().waitFor({timeout: 15000});

    const study = await context.newPage();
    await study.goto(`chrome-extension://${extId}/extension/pages/study.html?video=crossVid&lang=hinglish&tab=notes`);
    await study.getByText('Hash Maps Hinglish').first().waitFor();

    // Switch in Study Studio: Hindi notes render there without a refresh…
    await study.locator('#study-lang').selectOption('hindi');
    await study.getByRole('button', {name: 'Create notes'}).click();
    await study.getByText('हैश मैप').first().waitFor({timeout: 15000});
    const hindiRequests = requests.filter(kind => kind === 'hindi').length;
    assert.equal(hindiRequests, 1);

    // …and the side panel, still open, shows the same Hindi notes at once instead of generating them again.
    await youtube.bringToFront(); // the side panel follows the active YouTube tab
    await panel.locator('#notes .note-section').first().waitFor();
    if (!(await panel.locator('#language-select').isVisible()) && !(await panel.locator('#hindi-tab').isVisible()))
      await panel.locator('#settings > summary').click();
    if (await panel.locator('#hindi-tab').isVisible()) await panel.locator('#hindi-tab').click();
    else await panel.locator('#language-select').selectOption('hindi');
    await panel.getByText('हैश मैप').first().waitFor({timeout: 1000});
    await new Promise(resolve => setTimeout(resolve, 2500));
    assert.equal(
      requests.filter(kind => kind === 'hindi').length,
      hindiRequests,
      'panel reuses the notes Study Studio created',
    );
  } finally {
    await context.close();
    rmSync(dir, {recursive: true, force: true});
  }
});
