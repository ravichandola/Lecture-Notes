import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { launchExtension } from './fixtures.js';

const DAY = 86_400_000;

/** Three 10-minute lectures, none watched, in a playlist "Operating Systems" (id os-pl). */
async function seed(page) {
  await page.evaluate(async () => {
    const { writeHistory } = await import('./build/history.js');
    const lectures = [['osa', 'Processes'], ['osb', 'Threads'], ['osc', 'Scheduling']];
    for (const [id, title] of lectures) {
      await writeHistory(id, [
        ['progress', { title, duration: 600, watchedThrough: 0, chapters: [] }],
        ['notes:english:0', { first: 5, last: 5, topics: [{ heading: title, caption: { start: 5 }, terms: [{ term: title, meaning: 'A topic' }] }] }],
      ]);
    }
    const now = Date.now();
    const playlist = {
      id: 'os-pl', title: 'Operating Systems', description: '', createdAt: now, updatedAt: now,
      items: lectures.map(([videoId, title]) => ({ videoId, title, duration: 600, addedAt: now })),
    };
    await new Promise((resolve, reject) => {
      const request = indexedDB.open('notestream-playlists', 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore('playlists', { keyPath: 'id' });
        request.result.createObjectStore('videos', { keyPath: 'videoId' });
      };
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const tx = request.result.transaction('playlists', 'readwrite');
        tx.objectStore('playlists').put(playlist);
        tx.oncomplete = () => { request.result.close(); resolve(); };
        tx.onabort = () => reject(tx.error);
      };
    });
    await chrome.storage.local.remove(['notestreamExams', 'notestreamExamDay']);
  });
}

const daysToGo = async page => Number((await page.locator('[data-exam-countdown]').innerText()).match(/(\d+) days to go/)?.[1]);

async function upcomingDays(page) {
  const more = page.getByRole('button', { name: /Show all \d+ days/ });
  if (await more.count()) await more.click();
  return page.locator('[data-exam-calendar] [data-day]').count();
}

test('Exam mode: plan from a playlist, tick from real progress, and a shorter plan the next day', { timeout: 60000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ln-exam-mode-'));
  const context = await launchExtension(dir);
  try {
    await context.route(/^https?:/, route => route.abort());
    const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
    const page = await context.newPage();
    const start = Date.now();
    await page.clock.setFixedTime(start);
    await page.goto(new URL('/study.html', worker.url()).href);
    await seed(page);

    // Library → playlist → "Plan an exam from this playlist".
    await page.goto(new URL('/study.html?playlist=os-pl', worker.url()).href);
    await page.locator('#studio-plan-exam').click();
    await page.locator('#exam-form-title', { hasText: 'Plan an exam' }).waitFor();
    assert.equal(await page.locator('#exam-title').inputValue(), 'Operating Systems', 'the playlist names the exam');
    assert.equal(await page.locator('#exam-source').inputValue(), 'os-pl');

    // Validation: an exam date in the past is refused.
    const today = await page.evaluate(() => new Date().toLocaleDateString('en-CA'));
    await page.locator('#exam-date').fill(today);
    await page.locator('#exam-save').click();
    await page.getByRole('alert').filter({ hasText: 'from tomorrow onwards' }).waitFor();

    const examDay = await page.evaluate(day => new Date(Date.now() + day * 10).toLocaleDateString('en-CA'), DAY);
    await page.locator('#exam-date').fill(examDay);
    await page.locator('#exam-save').click();

    await page.locator('#exam-title', { hasText: 'Operating Systems' }).waitFor();
    await page.locator('[data-exam-countdown]', { hasText: '10 days to go' }).waitFor();
    await page.locator('#studio-exam-button [data-exam-days]', { hasText: '10d' }).waitFor();
    const stored = await page.evaluate(async () => (await chrome.storage.local.get('notestreamExams')).notestreamExams);
    assert.equal(stored.length, 1);
    assert.deepEqual(stored[0].lectureIds, ['osa', 'osb', 'osc'], 'syllabus in playlist order');
    assert.equal(stored[0].examDay, examDay);
    await page.waitForFunction(id => {
      const params = new URLSearchParams(location.search);
      return params.get('mode') === 'exam' && params.get('exam') === id;
    }, stored[0].id);

    // Today's checklist: Review all first, then the first lecture to watch, not done yet.
    const todayList = page.locator('[data-exam-today]');
    await todayList.waitFor();
    assert.equal(await todayList.locator('li').first().getAttribute('data-task'), 'review');
    const watchFirst = todayList.locator('li[data-task="watch:osa:0"]');
    assert.equal(await watchFirst.getAttribute('data-done'), 'false');
    const readinessBefore = Number((await page.locator('[data-exam-readiness]').innerText()).replace('%', ''));
    const daysBefore = await upcomingDays(page);
    assert.ok(daysBefore > 0, 'the plan runs past today');

    // No horizontal overflow on a narrow window.
    for (const width of [320, 1280]) {
      await page.setViewportSize({ width, height: 800 });
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${width}px exam: no horizontal overflow`);
    }

    // Watching the first lecture ticks its task; the frozen list keeps it on today's checklist.
    await page.evaluate(async () => {
      const { writeHistory } = await import('./build/history.js');
      await writeHistory('osa', [['progress', { title: 'Processes', duration: 600, watchedThrough: 600, chapters: [] }]]);
    });
    await page.reload();
    await todayList.locator('li[data-task="watch:osa:0"][data-done="true"]').waitFor();
    const readinessAfter = Number((await page.locator('[data-exam-readiness]').innerText()).replace('%', ''));
    assert.ok(readinessAfter > readinessBefore, `readiness rises after watching (${readinessBefore} → ${readinessAfter})`);

    // A revision round marked by hand is stored on the exam.
    const revise = todayList.locator('li[data-task="revise:osa:1"] [data-mark-revised="osa"]');
    await revise.click();
    await page.waitForFunction(async () => (await chrome.storage.local.get('notestreamExams')).notestreamExams[0].revised.osa === 1);
    await todayList.locator('li[data-task="revise:osa:1"][data-done="true"]').waitFor();

    // The next day: one day fewer, a fresh checklist for the new day and a shorter plan.
    await page.clock.setFixedTime(start + DAY);
    await page.reload();
    await page.locator('[data-exam-countdown]', { hasText: '9 days to go' }).waitFor();
    await page.locator('#studio-exam-button [data-exam-days]', { hasText: '9d' }).waitFor();
    assert.equal(await todayList.locator('li[data-task="watch:osa:0"]').count(), 0, 'a watched lecture is not planned again');
    const daysAfter = await upcomingDays(page);
    assert.ok(daysAfter < daysBefore, `the plan shrinks (${daysBefore} → ${daysAfter} days)`);
    assert.equal(await daysToGo(page), 9);
    const log = await page.evaluate(async () => (await chrome.storage.local.get('notestreamExamDay')).notestreamExamDay);
    const tomorrow = await page.evaluate(() => new Date().toLocaleDateString('en-CA'));
    assert.deepEqual(Object.values(log).map(item => item.day), [tomorrow], 'only the new day is kept');

    // Leaving returns to a lecture and clears the mode from the URL.
    await page.getByRole('button', { name: 'Back to lecture' }).click();
    await page.locator('.study-tabs').waitFor();
    await page.waitForFunction(() => !new URLSearchParams(location.search).has('mode'));
  } finally {
    await context.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
