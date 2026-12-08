import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { launchExtension } from './fixtures.js';

test('daily quests are planned from the stored review load, and mastery is backfilled once', { timeout: 30000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ln-quests-'));
  const context = await launchExtension(dir);
  try {
    await context.route(/^https?:/, route => route.abort());
    const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
    const page = await context.newPage();
    await page.goto(new URL('/study.html', worker.url()).href);
    await page.evaluate(async () => {
      const { writeHistory } = await import('./build/history.js');
      const day = 86_400_000, now = Date.now();
      const card = (intervalDays, dueAt) => ({ intervalDays, ease: 2.5, reps: 2, lapses: 0, dueAt, lastReviewedAt: now - 3 * day, lastRating: 'good' });
      await writeHistory('lectureA', [
        ['notes:english:0', { first: 0, last: 0, topics: [{ heading: 'Hash maps', caption: { start: 0 }, explanation: 'Keys to values.' }] }],
        ['revision:english', {
          cards: { c1: card(1, now - 1000), c2: card(4, now - 1000), c3: card(16, now + 9 * day) },
          weakTopics: { t1: { key: 't1', topic: 'Collisions', quizMisses: 1, reviewMisses: 0, lastMissedAt: now, resolved: false } },
        }],
      ]);
      await writeHistory('lectureB', [['revision:hindi', { cards: { c4: card(2, now - 1000) }, weakTopics: {} }]]);
      // The first page load already planned an empty day; start over so the seeded load is read.
      await chrome.storage.local.remove('notestreamProgress2');
    });
    await page.reload();

    const progress = () => page.evaluate(async () => (await chrome.storage.local.get('notestreamProgress2')).notestreamProgress2);
    let stored;
    for (const deadline = Date.now() + 5000; Date.now() < deadline; await page.waitForTimeout(100)) {
      stored = await progress();
      if (stored?.quests?.planned) break;
    }
    assert.equal(stored?.quests?.planned, true, 'the badge planned today on page load');
    assert.deepEqual(stored.quests.items.map(q => [q.id, q.kind, q.target]),
      [['recall', 'review-due', 3], ['fix', 'resolve-weak', 1], ['learn', 'new-cards', 5]]);
    assert.equal(stored.today.dueAtStart, 3, 'due cards across both lectures and languages');
    assert.equal(stored.today.knownCards, 4);
    assert.equal(stored.mastery, 1 + 2 + 4 + 10, 'one card each in boxes 1, 2, 3 and 5');
    assert.equal(stored.backfilled, true);

    // Reopening the same day changes nothing.
    await page.reload();
    await page.waitForTimeout(500);
    assert.deepEqual(await progress(), stored);
  } finally {
    await context.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
