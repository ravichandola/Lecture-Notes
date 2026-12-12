import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

import {launchExtension} from './fixtures.js';

test(
  'daily quests are planned from the stored review load, and mastery is backfilled once',
  {timeout: 30000},
  async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ln-quests-'));
    const context = await launchExtension(dir);
    try {
      await context.route(/^https?:/, route => route.abort());
      const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
      const page = await context.newPage();
      await page.goto(new URL('/extension/pages/study.html', worker.url()).href);
      await page.evaluate(async () => {
        const {writeHistory} = await import('/build/history.js');
        const day = 86_400_000,
          now = Date.now();
        const card = (intervalDays, dueAt) => ({
          intervalDays,
          ease: 2.5,
          reps: 2,
          lapses: 0,
          dueAt,
          lastReviewedAt: now - 3 * day,
          lastRating: 'good',
        });
        await writeHistory('lectureA', [
          [
            'notes:english:0',
            {first: 0, last: 0, topics: [{heading: 'Hash maps', caption: {start: 0}, explanation: 'Keys to values.'}]},
          ],
          [
            'revision:english',
            {
              cards: {c1: card(1, now - 1000), c2: card(4, now - 1000), c3: card(16, now + 9 * day)},
              weakTopics: {
                t1: {
                  key: 't1',
                  topic: 'Collisions',
                  quizMisses: 1,
                  reviewMisses: 0,
                  lastMissedAt: now,
                  resolved: false,
                },
              },
            },
          ],
        ]);
        await writeHistory('lectureB', [['revision:hindi', {cards: {c4: card(2, now - 1000)}, weakTopics: {}}]]);
        // The first page load already planned an empty day; start over so the seeded load is read.
        await chrome.storage.local.remove('notestreamProgress2');
      });
      await page.reload();

      const progress = () =>
        page.evaluate(async () => (await chrome.storage.local.get('notestreamProgress2')).notestreamProgress2);
      let stored;
      for (const deadline = Date.now() + 5000; Date.now() < deadline; await page.waitForTimeout(100)) {
        stored = await progress();
        if (stored?.quests?.planned) break;
      }
      assert.equal(stored?.quests?.planned, true, 'the badge planned today on page load');
      assert.deepEqual(
        stored.quests.items.map(q => [q.id, q.kind, q.target]),
        [
          ['recall', 'review-due', 3],
          ['fix', 'resolve-weak', 1],
          ['learn', 'new-cards', 5],
        ],
      );
      assert.equal(stored.today.dueAtStart, 3, 'due cards across both lectures and languages');
      assert.equal(stored.today.knownCards, 4);
      assert.equal(stored.mastery, 1 + 2 + 4 + 10, 'one card each in boxes 1, 2, 3 and 5');
      assert.equal(stored.backfilled, true);

      // Reopening the same day changes nothing.
      await page.reload();
      await page.waitForTimeout(500);
      assert.deepEqual(await progress(), stored);

      // The badge shows level and rank; the Today strip lists the quests and opens the review across all lectures.
      await page.locator('#xp-badge', {hasText: 'Novice'}).waitFor();
      const strip = page.locator('.today-strip');
      await strip.waitFor();
      assert.equal(await strip.locator('[data-quest]').count(), 3);
      assert.match(
        await strip.innerText(),
        /Review 3 due cards[\s\S]*Fix a weak topic by recall[\s\S]*Learn 5 new cards/,
      );
      await strip.locator('[data-quest="recall"]').click();
      // Studio updates its URL with history.replaceState, which fires no load event.
      await page.waitForFunction(() => new URLSearchParams(location.search).get('mode') === 'review');
      await page.locator('#global-review-title').waitFor();
      await page.locator('#xp-badge').click();
      await page.locator('#xp-card [data-quest="learn"]').waitFor();
      assert.equal(await page.locator('#xp-card [data-quest]').count(), 3);
      assert.match(await page.locator('#xp-card').innerText(), /0 of 3 quests done/);
    } finally {
      await context.close();
      rmSync(dir, {recursive: true, force: true});
    }
  },
);

test('a Good recall of a lapsed card resolves its weak topic and earns the fix quest', {timeout: 30000}, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ln-weak-'));
  const context = await launchExtension(dir);
  try {
    await context.route(/^https?:/, route => route.abort());
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    const page = await context.newPage();
    const url = new URL('/extension/pages/study.html?video=weak&lang=english&tab=flashcards', worker.url()).href;
    await page.goto(url);
    await page.evaluate(async () => {
      const {writeHistory} = await import('/build/history.js');
      const day = 86_400_000,
        now = Date.now(),
        missed = now - 2 * day;
      const notes = {
        first: 3,
        last: 3,
        topics: [{heading: 'Maps', caption: {start: 3}, terms: [{term: 'Hash', meaning: 'Index'}]}],
      };
      await writeHistory('weak', [
        ['notes:english:0', notes],
        [
          'revision:english',
          {
            cards: {
              'term:hash:3': {
                intervalDays: 1,
                ease: 2.3,
                reps: 0,
                lapses: 1,
                dueAt: now - 1000,
                lastReviewedAt: missed,
                lastRating: 'again',
              },
            },
            weakTopics: {
              'maps:3': {
                key: 'maps:3',
                topic: 'Maps',
                chapter: '',
                start: 3,
                quizMisses: 0,
                reviewMisses: 1,
                lastMissedAt: missed,
                resolved: false,
              },
            },
          },
        ],
      ]);
      await chrome.storage.local.remove('notestreamProgress2');
    });
    await page.reload();

    const progress = () =>
      page.evaluate(async () => (await chrome.storage.local.get('notestreamProgress2')).notestreamProgress2);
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

    await page.getByRole('textbox', {name: 'Your answer'}).fill('Indexes items by a key.');
    await page.keyboard.press('Control+Enter');
    await page.locator('.flashcard-answer').waitFor();
    await page.keyboard.press('3');
    await page.locator('.weak-topics').waitFor({state: 'detached'});

    const after = await poll(s => s?.counters?.weakResolved === 1);
    assert.equal(after.counters.cards, 1, 'the accepted rating earned card XP once');
    assert.equal(after.counters.weakResolved, 1);
    assert.equal(after.today.weakResolved, 1);
    assert.ok(after.quests.items[1].doneAt, 'the fix quest is complete');
    assert.ok(after.seen.some(key => key.startsWith('w:weak:english:maps:3:')));
  } finally {
    await context.close();
    rmSync(dir, {recursive: true, force: true});
  }
});

/** Opens Study Studio on a one-card lecture ("Hash" → "Index"), after running `seed` in the page. */
async function openDeck(context, video, seed, arg) {
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  const page = await context.newPage();
  await page.goto(new URL(`/extension/pages/study.html?video=${video}&lang=english&tab=flashcards`, worker.url()).href);
  await page.evaluate(async video => {
    const {writeHistory} = await import('/build/history.js');
    const notes = {
      first: 3,
      last: 3,
      topics: [{heading: 'Maps', caption: {start: 3}, terms: [{term: 'Hash', meaning: 'Index'}]}],
    };
    await writeHistory(video, [['notes:english:0', notes]]);
    await chrome.storage.local.remove('notestreamProgress2');
  }, video);
  // Playwright passes the function itself (no eval), which the extension's CSP allows.
  if (seed) await page.evaluate(seed, arg);
  await page.reload();
  return page;
}

async function rateGood(page) {
  await page.getByRole('textbox', {name: 'Your answer'}).fill('Indexes items by a key.');
  await page.keyboard.press('Control+Enter');
  await page.locator('.flashcard-answer').waitFor();
  await page.keyboard.press('3');
}

const stored = page =>
  page.evaluate(async () => (await chrome.storage.local.get('notestreamProgress2')).notestreamProgress2);
async function until(page, ok) {
  let value;
  for (const deadline = Date.now() + 5000; Date.now() < deadline; await page.waitForTimeout(100)) {
    value = await stored(page);
    if (ok(value)) break;
  }
  return value;
}

test(
  'finishing the third quest in Studio advances the strip and opens the chest with a toast',
  {timeout: 30000},
  async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ln-chest-'));
    const context = await launchExtension(dir);
    try {
      await context.route(/^https?:/, route => route.abort());
      const page = await openDeck(context, 'chest');
      const planned = await until(page, s => s?.quests?.planned);
      // Two quests already done today; the third needs one new card.
      const now = Date.now();
      await page.evaluate(async state => chrome.storage.local.set({notestreamProgress2: state}), {
        ...planned,
        quests: {
          ...planned.quests,
          items: [
            {id: 'recall', kind: 'review-any', target: 1, progress: 1, doneAt: now},
            {id: 'fix', kind: 'quiz', target: 1, progress: 1, doneAt: now},
            {id: 'learn', kind: 'new-cards', target: 1, progress: 0, doneAt: null},
          ],
        },
      });
      await page.reload();
      const learn = page.locator('.today-strip [data-quest="learn"]');
      await learn.waitFor();
      assert.equal(await learn.getAttribute('data-done'), 'false');
      await page.evaluate(() => {
        window.__toasts = [];
        new MutationObserver(() => {
          const text = document.querySelector('.theme-moment-toast.is-visible')?.textContent ?? '';
          if (text && window.__toasts.at(-1) !== text) window.__toasts.push(text);
        }).observe(document.body, {subtree: true, childList: true, attributes: true, attributeFilter: ['class']});
      });

      await rateGood(page);
      const after = await until(page, s => s?.quests?.chestClaimed);
      assert.equal(after.quests.chestClaimed, true);
      assert.equal(after.counters.perfectDays, 1);
      await page.locator('.today-strip [data-quest="learn"][data-done="true"]').waitFor();
      await page.locator('.today-strip [data-open="true"]').waitFor();
      // Card 5 + quest 15 + chest 30 = 50 XP: a level-up, then the chest (two toasts at most).
      await page.waitForFunction(() => window.__toasts.some(t => t.includes('All quests done')), null, {timeout: 8000});
      const toasts = await page.evaluate(() => window.__toasts);
      assert.ok(toasts[0].includes('Level up'), toasts.join(' | '));
      assert.ok(toasts.length <= 2, toasts.join(' | '));
    } finally {
      await context.close();
      rmSync(dir, {recursive: true, force: true});
    }
  },
);

test(
  'a rating the revision refuses (daily limit reached in another tab) earns no XP and moves no quest',
  {timeout: 30000},
  async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ln-refused-'));
    const context = await launchExtension(dir);
    try {
      await context.route(/^https?:/, route => route.abort());
      // 19 reviews today leave room for one more, so the deck offers the new card.
      const reviewed = n =>
        Object.fromEntries(
          Array.from({length: n}, (_, i) => [
            'other:' + i,
            {
              intervalDays: 1,
              ease: 2.5,
              reps: 1,
              lapses: 0,
              dueAt: Date.now() + 86_400_000,
              lastReviewedAt: Date.now() - 1000,
              lastRating: 'good',
            },
          ]),
        );
      const putRevision = async cards => {
        const db = await new Promise((resolve, reject) => {
          const open = indexedDB.open('lecture-notes');
          open.onsuccess = () => resolve(open.result);
          open.onerror = () => reject(open.error);
        });
        await new Promise((resolve, reject) => {
          const tx = db.transaction('lectures', 'readwrite');
          tx.objectStore('lectures').put({videoId: 'limit', part: 'revision:english', value: {cards, weakTopics: {}}});
          tx.oncomplete = resolve;
          tx.onerror = () => reject(tx.error);
        });
        db.close();
      };
      const page = await openDeck(context, 'limit', putRevision, reviewed(19));
      const before = await until(page, s => s?.quests?.planned);
      await page.getByRole('textbox', {name: 'Your answer'}).waitFor();
      // Another tab takes the last review slot, without this page hearing about it.
      await page.evaluate(putRevision, reviewed(20));

      await rateGood(page);
      await page.waitForTimeout(1000);
      const after = await stored(page);
      assert.equal(after.counters.cards, 0, 'no card XP for a refused rating');
      assert.equal(after.xp, before.xp);
      assert.deepEqual(
        after.quests.items.map(q => q.progress),
        before.quests.items.map(q => q.progress),
      );
    } finally {
      await context.close();
      rmSync(dir, {recursive: true, force: true});
    }
  },
);

test(
  'with the motivational extras off, studying writes no progress and shows no badge or strip',
  {timeout: 30000},
  async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ln-quiet-'));
    const context = await launchExtension(dir);
    try {
      await context.route(/^https?:/, route => route.abort());
      const page = await openDeck(context, 'quiet', async () => {
        const prefs = (await chrome.storage.local.get('lectureNotesComfort')).lectureNotesComfort ?? {};
        await chrome.storage.local.set({lectureNotesComfort: {...prefs, motivation: false}});
        // The first page load may still be planning today. Clear what it writes under the app's own lock,
        // after the switch is off, so nothing can write again.
        await navigator.locks.request('notestream-xp', () => chrome.storage.local.remove('notestreamProgress2'));
      });
      await rateGood(page);
      await page.getByText('1 / 20 reviewed today', {exact: false}).waitFor();
      await page.waitForTimeout(800);
      assert.equal(await stored(page), undefined);
      assert.equal(await page.locator('#xp-badge').count(), 0);
      assert.equal(await page.locator('.today-strip').count(), 0);
      assert.equal(await page.locator('.weak-topics-hint').count(), 0);
    } finally {
      await context.close();
      rmSync(dir, {recursive: true, force: true});
    }
  },
);
