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

    // The badge shows level and rank; the Today strip lists the quests and links to the most-due lecture.
    await page.locator('#xp-badge', { hasText: 'Novice' }).waitFor();
    const strip = page.locator('.today-strip');
    await strip.waitFor();
    assert.equal(await strip.locator('[data-quest]').count(), 3);
    assert.match(await strip.innerText(), /Review 3 due cards[\s\S]*Fix a weak topic by recall[\s\S]*Learn 5 new cards/);
    await strip.locator('[data-quest="recall"]').click();
    // Studio updates its URL with history.replaceState, which fires no load event.
    await page.waitForFunction(() => {
      const query = new URLSearchParams(location.search);
      return query.get('video') === 'lectureA' && query.get('lang') === 'english' && query.get('tab') === 'flashcards';
    });
    await page.locator('#xp-badge').click();
    await page.locator('#xp-card [data-quest="learn"]').waitFor();
    assert.equal(await page.locator('#xp-card [data-quest]').count(), 3);
    assert.match(await page.locator('#xp-card').innerText(), /0 of 3 quests done/);
  } finally {
    await context.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a Good recall of a lapsed card resolves its weak topic and earns the fix quest', { timeout: 30000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ln-weak-'));
  const context = await launchExtension(dir);
  try {
    await context.route(/^https?:/, route => route.abort());
    const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
    const page = await context.newPage();
    const url = new URL('/study.html?video=weak&lang=english&tab=flashcards', worker.url()).href;
    await page.goto(url);
    await page.evaluate(async () => {
      const { writeHistory } = await import('./build/history.js');
      const day = 86_400_000, now = Date.now(), missed = now - 2 * day;
      const notes = { first: 3, last: 3, topics: [{ heading: 'Maps', caption: { start: 3 }, terms: [{ term: 'Hash', meaning: 'Index' }] }] };
      await writeHistory('weak', [
        ['notes:english:0', notes],
        ['revision:english', {
          cards: { 'term:hash:3': { intervalDays: 1, ease: 2.3, reps: 0, lapses: 1, dueAt: now - 1000, lastReviewedAt: missed, lastRating: 'again' } },
          weakTopics: { 'maps:3': { key: 'maps:3', topic: 'Maps', chapter: '', start: 3, quizMisses: 0, reviewMisses: 1, lastMissedAt: missed, resolved: false } },
        }],
      ]);
      await chrome.storage.local.remove('notestreamProgress2');
    });
    await page.reload();

    const progress = () => page.evaluate(async () => (await chrome.storage.local.get('notestreamProgress2')).notestreamProgress2);
    const poll = async ok => {
      let stored;
      for (const deadline = Date.now() + 5000; Date.now() < deadline; await page.waitForTimeout(100)) {
        stored = await progress();
        if (ok(stored)) break;
      }
      return stored;
    };
    const planned = await poll(s => s?.quests?.planned);
    assert.equal(planned.quests.items[1].kind, 'resolve-weak');
    assert.equal(planned.counters.cards, 0);

    await page.getByRole('textbox', { name: 'Your answer' }).fill('Indexes items by a key.');
    await page.keyboard.press('Control+Enter');
    await page.locator('.flashcard-answer').waitFor();
    await page.keyboard.press('3');
    await page.locator('.weak-topics').waitFor({ state: 'detached' });

    const after = await poll(s => s?.counters?.weakResolved === 1);
    assert.equal(after.counters.cards, 1, 'the accepted rating earned card XP once');
    assert.equal(after.counters.weakResolved, 1);
    assert.equal(after.today.weakResolved, 1);
    assert.ok(after.quests.items[1].doneAt, 'the fix quest is complete');
    assert.ok(after.seen.some(key => key.startsWith('w:weak:english:maps:3:')));
  } finally {
    await context.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
