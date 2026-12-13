import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

import {launchExtension} from './fixtures.js';

/**
 * Two lectures: "maps" has one term card reviewed before and due now; "graphs" has one new term card.
 * Card IDs follow buildFlashcards: term:{normalized term}:{start}.
 */
async function seed(page) {
  await page.evaluate(async () => {
    const {writeHistory} = await import('/build/history.js');
    const day = 86_400_000,
      now = Date.now();
    const notes = (heading, start, term, meaning) => ({
      first: start,
      last: start,
      topics: [{heading, caption: {start}, terms: [{term, meaning}]}],
    });
    await writeHistory('maps', [
      ['progress', {title: 'Hash Maps', duration: 600, watchedThrough: 300, chapters: []}],
      ['notes:english:0', notes('Maps', 3, 'Hash', 'Index')],
      [
        'revision:english',
        {
          cards: {
            'term:hash:3': {
              intervalDays: 1,
              ease: 2.5,
              reps: 1,
              lapses: 0,
              dueAt: now - 1000,
              lastReviewedAt: now - 2 * day,
              lastRating: 'good',
            },
          },
          weakTopics: {},
        },
      ],
    ]);
    await writeHistory('graphs', [
      ['progress', {title: 'Graph Basics', duration: 600, watchedThrough: 120, chapters: []}],
      ['notes:english:0', notes('Graphs', 5, 'Edge', 'Link')],
    ]);
    await chrome.storage.local.remove(['notestreamProgress2', 'notestreamReviewDay']);
  });
}

async function answer(page, text, key) {
  await page.getByRole('textbox', {name: 'Your answer'}).fill(text);
  await page.keyboard.press('Control+Enter');
  await page.locator('.flashcard-answer').waitFor();
  await page.keyboard.press(key);
}

test(
  'Review all mixes lectures, saves each rating to its own lecture and retries a miss',
  {timeout: 45000},
  async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ln-global-review-'));
    const context = await launchExtension(dir);
    try {
      await context.route(/^https?:/, route => route.abort());
      const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
      const page = await context.newPage();
      await page.goto(new URL('/extension/pages/study.html', worker.url()).href);
      await seed(page);
      await page.goto(new URL('/extension/pages/study.html?mode=review', worker.url()).href);

      await page.locator('#global-review-title').waitFor();
      await page.locator('[data-review-plan]', {hasText: '2 cards from 2 lectures'}).waitFor();
      await page.locator('#studio-review-button [data-review-count]', {hasText: '2'}).waitFor();
      await page.locator('#studio-review-row[aria-current="true"]', {hasText: '2 cards · 2 lectures'}).waitFor();
      assert.equal(
        await page.locator('.studio-library-item[aria-current="true"]').count(),
        0,
        'no single lecture is selected during review',
      );

      // Fits a narrow window.
      for (const width of [320, 1280]) {
        await page.setViewportSize({width, height: 800});
        assert.ok(
          await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          `${width}px review: no horizontal overflow`,
        );
      }

      // The due review comes first, with its lecture shown on the card.
      const lecture = page.locator('.flashcard [data-lecture]');
      assert.equal(await lecture.getAttribute('data-lecture'), 'maps');
      assert.match(await lecture.innerText(), /Hash Maps · English/);
      await answer(page, 'No idea', '1'); // Again

      // The new card from the other lecture, then the missed card again as a retry.
      await page.locator('.flashcard [data-lecture="graphs"]').waitFor();
      await answer(page, 'A link between nodes', '3');
      await page.locator('.flashcard [data-lecture="maps"]').waitFor();
      assert.match(await page.locator('.flashcard-meta').innerText(), /Retry/);
      await answer(page, 'Index', '3');

      const done = page.locator('[data-review-done]');
      await done.waitFor();
      assert.match(
        await done.innerText(),
        /Session complete\.\s*3 reviews saved · Missed 1 · Recalled on retry 1 · To review tomorrow 0/,
      );

      const stored = await page.evaluate(async () => {
        const {readHistory} = await import('/build/history.js');
        const revision = async video => (await readHistory(video)).find(r => r.part === 'revision:english')?.value;
        const local = await chrome.storage.local.get(['notestreamReviewDay', 'notestreamProgress2']);
        return {
          maps: await revision('maps'),
          graphs: await revision('graphs'),
          day: local.notestreamReviewDay,
          progress: local.notestreamProgress2,
        };
      });
      assert.equal(stored.maps.cards['term:hash:3'].lastRating, 'good');
      assert.equal(stored.maps.cards['term:hash:3'].lapses, 1, 'the miss was saved before the retry');
      assert.equal(stored.graphs.cards['term:edge:5'].lastRating, 'good');
      assert.equal(stored.day.newIntroduced, 1, 'only the graphs card was new');
      assert.equal(stored.progress.counters.cards, 2, 'card XP once per card per day, as in the per-lecture deck');

      // Nothing is left today: the header count clears and leaving returns to a lecture.
      await page.locator('#studio-review-button [data-review-count]').waitFor({state: 'detached'});
      await done.getByRole('button', {name: 'Back to lecture'}).click();
      await page.locator('.study-tabs').waitFor();
      await page.waitForFunction(() => !new URLSearchParams(location.search).has('mode'));
    } finally {
      await context.close();
      rmSync(dir, {recursive: true, force: true});
    }
  },
);

test('Review all respects the new-card setting and drops cards rated in another tab', {timeout: 45000}, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ln-global-review-tabs-'));
  const context = await launchExtension(dir);
  try {
    await context.route(/^https?:/, route => route.abort());
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    const page = await context.newPage();
    await page.goto(new URL('/extension/pages/study.html', worker.url()).href);
    await seed(page);
    await page.goto(new URL('/extension/pages/study.html?mode=review', worker.url()).href);
    await page.locator('[data-review-plan]', {hasText: '2 cards from 2 lectures'}).waitFor();

    // No new cards per day: only the due review remains.
    await page.getByRole('button', {name: 'Study Studio settings'}).click();
    await page.locator('#review-new-per-day').selectOption('0');
    await page.getByRole('button', {name: 'Close settings'}).click();
    await page.locator('[data-review-plan]', {hasText: '1 card from 1 lecture'}).waitFor();
    assert.deepEqual(
      await page.evaluate(async () => (await chrome.storage.local.get('notestreamReview')).notestreamReview),
      {dailyCap: 60, newPerDay: 0, interleave: true},
    );

    // The same card rated in the lecture's own Flashcards tab leaves this session.
    const other = await context.newPage();
    await other.goto(new URL('/extension/pages/study.html?video=maps&lang=english&tab=flashcards', worker.url()).href);
    await answer(other, 'Index', '3');
    await other.locator('.flashcards-caught-up').waitFor();
    await page.locator('[data-review-done]', {hasText: 'All caught up'}).waitFor();
  } finally {
    await context.close();
    rmSync(dir, {recursive: true, force: true});
  }
});

test('The toolbar badge shows the Review all count and follows ratings and the setting', {timeout: 45000}, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ln-global-review-badge-'));
  const context = await launchExtension(dir);
  try {
    await context.route(/^https?:/, route => route.abort());
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    const badge = () => worker.evaluate(() => chrome.action.getBadgeText({}));
    const waitForBadge = async (text, message) => {
      const deadline = Date.now() + 10000;
      while ((await badge()) !== text) {
        if (Date.now() > deadline) assert.fail(`${message}: badge is "${await badge()}", expected "${text}"`);
        await new Promise(resolve => setTimeout(resolve, 100));
      }
    };
    // The worker schedules it from onInstalled, which can still be running when the worker first appears.
    const alarmDeadline = Date.now() + 10000;
    while (!(await worker.evaluate(async () => !!(await chrome.alarms.get('review-refresh'))))) {
      if (Date.now() > alarmDeadline) assert.fail('the refresh alarm is scheduled');
      await new Promise(resolve => setTimeout(resolve, 100));
    }

    const page = await context.newPage();
    await page.goto(new URL('/extension/pages/study.html', worker.url()).href);
    await seed(page);
    // Pages announce saved study data with this message; seeding writes directly, so send it here.
    await page.evaluate(() => chrome.runtime.sendMessage({type: 'review-changed'}).catch(() => {}));
    await waitForBadge('2', 'one due review and one new card');

    await page.goto(new URL('/extension/pages/study.html?mode=review', worker.url()).href);
    await page.locator('.flashcard [data-lecture="maps"]').waitFor();
    await answer(page, 'Index', '3');
    await waitForBadge('1', 'a rating lowers the count');

    await page.getByRole('button', {name: 'Study Studio settings'}).click();
    await page.locator('#review-badge').uncheck();
    await waitForBadge('', 'turned off in settings');
    assert.equal(
      await page.evaluate(
        async () => (await chrome.storage.local.get('notestreamReminders')).notestreamReminders.badge,
      ),
      false,
    );
    await page.locator('#review-badge').check();
    await waitForBadge('1', 'turned back on');
  } finally {
    await context.close();
    rmSync(dir, {recursive: true, force: true});
  }
});

test(
  'Reminder settings schedule the daily alarm, and a run without the notification permission shows nothing',
  {timeout: 45000},
  async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ln-global-review-reminder-'));
    const context = await launchExtension(dir);
    try {
      await context.route(/^https?:/, route => route.abort());
      const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
      const alarm = () =>
        worker.evaluate(async () => (await chrome.alarms.get('review-reminder'))?.scheduledTime ?? null);
      const waitFor = async (check, message) => {
        const deadline = Date.now() + 10000;
        while (!(await check())) {
          if (Date.now() > deadline) assert.fail(message);
          await new Promise(resolve => setTimeout(resolve, 100));
        }
      };
      const page = await context.newPage();
      await page.goto(new URL('/extension/pages/study.html', worker.url()).href);
      await seed(page);

      // Off by default: no alarm, and the time and day fields are disabled until it is turned on.
      assert.equal(await alarm(), null);
      await page.getByRole('button', {name: 'Study Studio settings'}).click();
      const settings = page.locator('[data-reminder-settings]');
      await settings.waitFor();
      assert.equal(await page.locator('#reminder-enabled').isChecked(), false);
      assert.equal(await page.locator('#reminder-time').isDisabled(), true);

      // The permission prompt cannot be automated, so turn it on in storage as the toggle would after a grant.
      await page.evaluate(() =>
        chrome.storage.local.set({notestreamReminders: {enabled: true, time: '07:15', days: [0, 1, 2, 3, 4, 5, 6]}}),
      );
      await waitFor(async () => (await alarm()) !== null, 'the worker schedules the daily alarm');
      const scheduled = new Date(await alarm());
      assert.equal(scheduled.getHours() * 60 + scheduled.getMinutes(), 7 * 60 + 15);
      assert.ok(scheduled.getTime() - Date.now() <= 86_400_000 + 3_600_000, 'within the next day');

      // Settings saved from the page keep the other fields.
      await page.reload();
      await page.getByRole('button', {name: 'Study Studio settings'}).click();
      await page.locator('#reminder-time').fill('20:45');
      // Never switch off today: the run below would then skip with 'day-off' instead of 'no-permission'.
      const [dayOff, dayName] = new Date().getDay() === 0 ? [1, 'Monday'] : [0, 'Sunday'];
      await page.getByRole('checkbox', {name: dayName}).uncheck({force: true});
      await waitFor(async () => {
        const stored = await page.evaluate(
          async () => (await chrome.storage.local.get('notestreamReminders')).notestreamReminders,
        );
        return (
          stored.time === '20:45' && !stored.days.includes(dayOff) && stored.enabled === true && stored.badge === true
        );
      }, 'time and days saved with the rest');
      await waitFor(async () => new Date(await alarm()).getMinutes() === 45, 'the alarm follows the new time');

      // A daily run now: cards are due, but the notification permission was never granted.
      await worker.evaluate(() => chrome.alarms.create('review-reminder', {when: Date.now() + 50}));
      await waitFor(
        () =>
          page.evaluate(
            async () =>
              (await chrome.storage.local.get('notestreamReminderLog')).notestreamReminderLog?.lastSkip ===
              'daily:no-permission',
          ),
        'the run is logged as skipped',
      );
      await waitFor(async () => (await alarm()) > Date.now() + 60_000, 'the next reminder is scheduled after the run');

      // Turning it off clears the alarm.
      await page.locator('#reminder-enabled').uncheck();
      await waitFor(async () => (await alarm()) === null, 'the alarm is cleared');
    } finally {
      await context.close();
      rmSync(dir, {recursive: true, force: true});
    }
  },
);
