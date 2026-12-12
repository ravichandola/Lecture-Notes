import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {EXT_DIR} from './ext-dir.js';

const HINDI = 'Array में हर item की एक position होती है। उस position को index कहते हैं और यह zero से शुरू होता है।';
const HINGLISH =
  'Array mein har item ki ek position hoti hai. Us position ko index kehte hain aur ye zero se start hota hai.';

test('switching language in Study Studio generates notes in that language', {timeout: 60000}, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'notestream-study-lang-'));
  const context = await chromium.launchPersistentContext(dir, {
    channel: 'chromium',
    headless: true,
    args: ['--disable-extensions-except=' + EXT_DIR, '--load-extension=' + EXT_DIR, '--no-sandbox'],
  });
  try {
    const errors = [];
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    const requests = [];
    await context.route('https://generativelanguage.googleapis.com/**', async route => {
      const body = route.request().postData() ?? '';
      requests.push(body);
      const text = /Output language: Hindi/.test(body) ? HINDI : HINGLISH;
      await route.fulfill({
        json: {
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      topics: [{heading: 'Index', explanation: text, cue: 0, points: [{text, cue: 0}]}],
                    }),
                  },
                ],
              },
            },
          ],
        },
      });
    });
    await page.goto(new URL('/extension/pages/study.html?video=langfix&lang=hinglish&tab=notes', worker.url()).href);
    await page.evaluate(
      async ({HINGLISH}) => {
        const {writeHistory} = await import('/build/history.js');
        await chrome.storage.session.set({geminiKey: 'mock-key'});
        await chrome.storage.local.set({aiMode: 'gemini'});
        const rows = Array.from({length: 12}, (_, i) => ({
          start: i * 10,
          duration: 10,
          text: 'Every item in an array has an index ' + i,
        }));
        const note = (first, heading) => ({
          first,
          last: first + 50,
          topics: [{heading, caption: {start: first}, explanation: HINGLISH}],
        });
        await writeHistory('langfix', [
          ['progress', {title: 'Arrays', duration: 600, watchedThrough: 120}],
          ['view', {language: 'hinglish', scope: 'follow'}],
          ['rows', rows],
          ['notes:hinglish:0', note(0, 'Pehla')],
          ['notes:hinglish:60', note(60, 'Doosra')],
        ]);
      },
      {HINGLISH},
    );
    await page.reload();
    await page.getByText('Pehla').first().waitFor();
    assert.equal(requests.length, 0, 'nothing to generate in the studied language');

    await page.locator('#study-lang').selectOption('hindi');
    await page.locator('[data-language-notes="confirm"]').waitFor();
    assert.equal(requests.length, 0, 'choosing a language does not generate on its own');
    await page.getByRole('button', {name: 'Create notes'}).click();
    await page.getByText(HINDI).first().waitFor({timeout: 15000});
    await page.locator('[data-language-notes="generating"]').waitFor({state: 'detached'});
    assert.equal(
      requests.filter(body => /Output language: Hindi/.test(body)).length,
      2,
      'one request per studied section',
    );
    const stored = await page.evaluate(async () => {
      const {readHistory} = await import('/build/history.js');
      return (await readHistory('langfix')).map(r => r.part).filter(p => p.startsWith('notes:hindi'));
    });
    assert.deepEqual(stored.sort(), ['notes:hindi:0', 'notes:hindi:60']);

    await page.locator('#study-lang').selectOption('hinglish');
    await page.locator('#study-lang').selectOption('hindi');
    await page.getByText(HINDI).first().waitFor();
    assert.equal(requests.length, 2, 'saved notes are reused, not regenerated');

    await page.screenshot({path: join(tmpdir(), 'notestream-study-language.png'), fullPage: true});
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
    rmSync(dir, {recursive: true, force: true});
  }
});
