import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';

import {launchExtension} from './fixtures.js';

const DAY = 86_400_000;

/** Three 10-minute lectures, none watched, in a playlist "Operating Systems" (id os-pl). */
async function seed(page) {
  await page.evaluate(async () => {
    const {writeHistory} = await import('/build/history.js');
    const lectures = [
      ['osa', 'Processes'],
      ['osb', 'Threads'],
      ['osc', 'Scheduling'],
    ];
    for (const [id, title] of lectures) {
      await writeHistory(id, [
        ['progress', {title, duration: 600, watchedThrough: 0, chapters: []}],
        [
          'notes:english:0',
          {
            first: 5,
            last: 5,
            topics: [{heading: title, caption: {start: 5}, terms: [{term: title, meaning: 'A topic'}]}],
          },
        ],
      ]);
    }
    const now = Date.now();
    const playlist = {
      id: 'os-pl',
      title: 'Operating Systems',
      description: '',
      createdAt: now,
      updatedAt: now,
      items: lectures.map(([videoId, title]) => ({videoId, title, duration: 600, addedAt: now})),
    };
    await new Promise((resolve, reject) => {
      const request = indexedDB.open('notestream-playlists', 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore('playlists', {keyPath: 'id'});
        request.result.createObjectStore('videos', {keyPath: 'videoId'});
      };
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const tx = request.result.transaction('playlists', 'readwrite');
        tx.objectStore('playlists').put(playlist);
        tx.oncomplete = () => {
          request.result.close();
          resolve();
        };
        tx.onabort = () => reject(tx.error);
      };
    });
    await chrome.storage.local.remove(['notestreamExams', 'notestreamExamDay']);
  });
}

const daysToGo = async page =>
  Number((await page.locator('[data-exam-countdown]').innerText()).match(/(\d+) days to go/)?.[1]);

async function upcomingDays(page) {
  const more = page.getByRole('button', {name: /Show all \d+ days/});
  if (await more.count()) await more.click();
  return page.locator('[data-exam-calendar] [data-day]').count();
}

test(
  'Exam mode: plan from a playlist, tick from real progress, and a shorter plan the next day',
  {timeout: 60000},
  async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ln-exam-mode-'));
    const context = await launchExtension(dir);
    try {
      await context.route(/^https?:/, route => route.abort());
      const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
      const page = await context.newPage();
      const start = Date.now();
      await page.clock.setFixedTime(start);
      await page.goto(new URL('/extension/pages/study.html', worker.url()).href);
      await seed(page);

      // Library → playlist → "Plan an exam from this playlist".
      await page.goto(new URL('/extension/pages/study.html?playlist=os-pl', worker.url()).href);
      await page.locator('#studio-plan-exam').click();
      await page.locator('#exam-form-title', {hasText: 'Plan an exam'}).waitFor();
      assert.equal(await page.locator('#exam-title').inputValue(), 'Operating Systems', 'the playlist names the exam');
      assert.equal(await page.locator('#exam-source').inputValue(), 'os-pl');

      // Validation: an exam date in the past is refused.
      const today = await page.evaluate(() => new Date().toLocaleDateString('en-CA'));
      await page.locator('#exam-date').fill(today);
      await page.locator('#exam-save').click();
      await page.getByRole('alert').filter({hasText: 'from tomorrow onwards'}).waitFor();

      const examDay = await page.evaluate(day => new Date(Date.now() + day * 10).toLocaleDateString('en-CA'), DAY);
      await page.locator('#exam-date').fill(examDay);
      await page.locator('#exam-save').click();

      await page.locator('#exam-title', {hasText: 'Operating Systems'}).waitFor();
      await page.locator('[data-exam-countdown]', {hasText: '10 days to go'}).waitFor();
      await page.locator('#studio-exam-button [data-exam-days]', {hasText: '10d'}).waitFor();
      const stored = await page.evaluate(
        async () => (await chrome.storage.local.get('notestreamExams')).notestreamExams,
      );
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
        await page.setViewportSize({width, height: 800});
        assert.ok(
          await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          `${width}px exam: no horizontal overflow`,
        );
      }

      // Watching the first lecture ticks its task; the frozen list keeps it on today's checklist.
      await page.evaluate(async () => {
        const {writeHistory} = await import('/build/history.js');
        await writeHistory('osa', [
          ['progress', {title: 'Processes', duration: 600, watchedThrough: 600, chapters: []}],
        ]);
      });
      await page.reload();
      await todayList.locator('li[data-task="watch:osa:0"][data-done="true"]').waitFor();
      const readinessAfter = Number((await page.locator('[data-exam-readiness]').innerText()).replace('%', ''));
      assert.ok(
        readinessAfter > readinessBefore,
        `readiness rises after watching (${readinessBefore} → ${readinessAfter})`,
      );

      // A revision round marked by hand is stored on the exam.
      const revise = todayList.locator('li[data-task="revise:osa:1"] [data-mark-revised="osa"]');
      await revise.click();
      await page.waitForFunction(
        async () => (await chrome.storage.local.get('notestreamExams')).notestreamExams[0].revised.osa === 1,
      );
      await todayList.locator('li[data-task="revise:osa:1"][data-done="true"]').waitFor();

      // The next day: one day fewer, a fresh checklist for the new day and a shorter plan.
      await page.clock.setFixedTime(start + DAY);
      await page.reload();
      await page.locator('[data-exam-countdown]', {hasText: '9 days to go'}).waitFor();
      await page.locator('#studio-exam-button [data-exam-days]', {hasText: '9d'}).waitFor();
      assert.equal(
        await todayList.locator('li[data-task="watch:osa:0"]').count(),
        0,
        'a watched lecture is not planned again',
      );
      const daysAfter = await upcomingDays(page);
      assert.ok(daysAfter < daysBefore, `the plan shrinks (${daysBefore} → ${daysAfter} days)`);
      assert.equal(await daysToGo(page), 9);
      const log = await page.evaluate(
        async () => (await chrome.storage.local.get('notestreamExamDay')).notestreamExamDay,
      );
      const tomorrow = await page.evaluate(() => new Date().toLocaleDateString('en-CA'));
      assert.deepEqual(
        Object.values(log).map(item => item.day),
        [tomorrow],
        'only the new day is kept',
      );

      // Leaving returns to a lecture and clears the mode from the URL.
      await page.getByRole('button', {name: 'Back to lecture'}).click();
      await page.locator('.study-tabs').waitFor();
      await page.waitForFunction(() => !new URLSearchParams(location.search).has('mode'));
    } finally {
      await context.close();
      rmSync(dir, {recursive: true, force: true});
    }
  },
);

/**
 * Phase C: "maps" (one due review) and "graphs" (one new card) are the syllabus of an exam in 5 days; "trees" (one
 * due review) is not. Card IDs follow buildFlashcards: term:{normalized term}:{start}.
 */
async function seedReview(page) {
  return page.evaluate(async () => {
    const {writeHistory} = await import('/build/history.js');
    const day = 86_400_000,
      now = Date.now();
    const notes = (heading, start, term, meaning) => ({
      first: start,
      last: start,
      topics: [{heading, caption: {start}, terms: [{term, meaning}]}],
    });
    const due = {
      intervalDays: 7,
      ease: 2.5,
      reps: 3,
      lapses: 0,
      dueAt: now - 1000,
      lastReviewedAt: now - 7 * day,
      lastRating: 'good',
    };
    await writeHistory('maps', [
      ['progress', {title: 'Hash Maps', duration: 600, watchedThrough: 600, chapters: []}],
      ['notes:english:0', notes('Maps', 3, 'Hash', 'Index')],
      ['revision:english', {cards: {'term:hash:3': due}, weakTopics: {}}],
    ]);
    await writeHistory('graphs', [
      ['progress', {title: 'Graph Basics', duration: 600, watchedThrough: 600, chapters: []}],
      ['notes:english:0', notes('Graphs', 5, 'Edge', 'Link')],
    ]);
    await writeHistory('trees', [
      ['progress', {title: 'Trees', duration: 600, watchedThrough: 600, chapters: []}],
      ['notes:english:0', notes('Trees', 7, 'Root', 'Top node')],
      ['revision:english', {cards: {'term:root:7': due}, weakTopics: {}}],
    ]);
    const today = new Date();
    const examDate = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 5);
    await chrome.storage.local.remove(['notestreamProgress2', 'notestreamReviewDay', 'notestreamExamDay']);
    await chrome.storage.local.set({
      notestreamExams: [
        {
          id: 'ds',
          title: 'DS exam',
          examDay: examDate.toLocaleDateString('en-CA'),
          lectureIds: ['maps', 'graphs'],
          dailyMinutes: 90,
          studyDays: [0, 1, 2, 3, 4, 5, 6],
          revised: {},
          createdAt: now,
        },
      ],
    });
    return new Date(today.getFullYear(), today.getMonth(), today.getDate() + 4).getTime();
  });
}

async function answer(page, text, key) {
  await page.getByRole('textbox', {name: 'Your answer'}).fill(text);
  await page.keyboard.press('Control+Enter');
  await page.locator('.flashcard-answer').waitFor();
  await page.keyboard.press(key);
}

test(
  'Exam mode in Review all: revision round from the deck, exam-only filter, due date capped to the exam eve',
  {timeout: 60000},
  async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ln-exam-review-'));
    const context = await launchExtension(dir);
    try {
      await context.route(/^https?:/, route => route.abort());
      const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
      const page = await context.newPage();
      await page.goto(new URL('/extension/pages/study.html', worker.url()).href);
      const eve = await seedReview(page);

      // Revision round 1 of "graphs", opened from today's checklist: finishing its cards ticks the round.
      await page.goto(new URL('/extension/pages/study.html?mode=exam', worker.url()).href);
      const revise = page.locator('[data-exam-today] li[data-task="revise:graphs:1"]');
      assert.equal(await revise.getAttribute('data-done'), 'false');
      await revise.locator('[data-open-revision="graphs"]').click();
      await page.locator('[data-exam-revision="active"]', {hasText: 'DS exam'}).waitFor();
      await answer(page, 'A link between nodes', '3');
      await page.locator('[data-exam-revision="done"]', {hasText: 'Round 1 done'}).waitFor();
      assert.equal(
        await page.evaluate(
          async () => (await chrome.storage.local.get('notestreamExams')).notestreamExams[0].revised.graphs,
        ),
        1,
      );
      await page.getByRole('button', {name: 'Back to exam plan'}).click();
      await page.locator('[data-exam-today] li[data-task="revise:graphs:1"][data-done="true"]').waitFor();

      // Review all: the exam filter narrows to the syllabus, and back.
      await page.goto(new URL('/extension/pages/study.html?mode=review', worker.url()).href);
      await page.locator('[data-review-plan]', {hasText: '2 cards from 2 lectures'}).waitFor();
      const filter = page.locator('#review-exam-only');
      assert.match(await filter.innerText(), /Only DS exam/);
      await page.setViewportSize({width: 320, height: 800});
      assert.ok(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        '320px review with the exam filter: no horizontal overflow',
      );
      await page.setViewportSize({width: 1280, height: 800});
      await filter.click();
      assert.equal(await filter.getAttribute('aria-pressed'), 'true');
      await page.locator('[data-review-plan]', {hasText: '1 card from 1 lecture'}).waitFor();
      assert.equal(await page.locator('.flashcard [data-lecture]').getAttribute('data-lecture'), 'maps');

      // "Good" on a 7-day card moves it to the 8-day box, after the exam: it comes back on the eve instead.
      await answer(page, 'Index', '3');
      await page.locator('[data-review-done]', {hasText: '1 review saved'}).waitFor();
      const state = await page.evaluate(async () => {
        const {readHistory} = await import('/build/history.js');
        return (await readHistory('maps')).find(r => r.part === 'revision:english').value.cards['term:hash:3'];
      });
      assert.equal(state.dueAt, eve, 'due on the exam eve');
      assert.equal(state.intervalDays, 8, 'the box still moved up');
      await filter.click();
      await page.locator('.flashcard [data-lecture="trees"]').waitFor();
    } finally {
      await context.close();
      rmSync(dir, {recursive: true, force: true});
    }
  },
);

test(
  'Daily reminder: an exam plan for today is reason enough to remind, even with no cards due',
  {timeout: 45000},
  async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ln-exam-reminder-'));
    const context = await launchExtension(dir);
    try {
      await context.route(/^https?:/, route => route.abort());
      const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
      const page = await context.newPage();
      await page.goto(new URL('/extension/pages/study.html', worker.url()).href);
      // One lecture, never watched and without notes: nothing to review.
      await page.evaluate(async () => {
        const {writeHistory} = await import('/build/history.js');
        await writeHistory('osa', [['progress', {title: 'Processes', duration: 600, watchedThrough: 0, chapters: []}]]);
        await chrome.storage.local.remove(['notestreamExams', 'notestreamExamDay', 'notestreamReminderLog']);
        await chrome.storage.local.set({
          notestreamReminders: {enabled: true, time: '07:15', days: [0, 1, 2, 3, 4, 5, 6]},
        });
      });
      const skip = () =>
        page.evaluate(
          async () => (await chrome.storage.local.get('notestreamReminderLog')).notestreamReminderLog?.lastSkip ?? null,
        );
      const run = async expected => {
        await page.evaluate(() => chrome.storage.local.remove('notestreamReminderLog'));
        await worker.evaluate(() => chrome.alarms.create('review-reminder', {when: Date.now() + 50}));
        const deadline = Date.now() + 10000;
        while ((await skip()) !== expected) {
          if (Date.now() > deadline) assert.fail(`expected ${expected}, got ${await skip()}`);
          await new Promise(resolve => setTimeout(resolve, 100));
        }
      };

      await run('daily:nothing-due');

      // With an exam in 5 days, today's plan (watch the lecture) makes the reminder show; only the missing
      // notification permission stops it.
      await page.evaluate(async () => {
        const today = new Date();
        const examDay = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 5).toLocaleDateString(
          'en-CA',
        );
        await chrome.storage.local.set({
          notestreamExams: [
            {
              id: 'os',
              title: 'OS exam',
              examDay,
              lectureIds: ['osa'],
              dailyMinutes: 90,
              studyDays: [0, 1, 2, 3, 4, 5, 6],
              revised: {},
              createdAt: Date.now(),
            },
          ],
        });
      });
      await run('daily:no-permission');
    } finally {
      await context.close();
      rmSync(dir, {recursive: true, force: true});
    }
  },
);

test(
  'Exam pack: import from a file with an empty library, plan from it, and reuse the playlist on a second import',
  {timeout: 60000},
  async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ln-exam-pack-'));
    const context = await launchExtension(dir);
    try {
      await context.route(/^https?:/, route => route.abort());
      const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
      const page = await context.newPage();
      await page.goto(new URL('/extension/pages/study.html', worker.url()).href);

      // A new learner: no saved lectures, but the empty screen leads to the exam form.
      await page.locator('#studio-empty-exam').click();
      await page.locator('#exam-form-title', {hasText: 'Plan an exam'}).waitFor();

      const file = (name, body) => ({
        name,
        mimeType: 'application/json',
        buffer: Buffer.from(typeof body === 'string' ? body : JSON.stringify(body)),
      });
      await page.locator('#exam-pack-file').setInputFiles(file('notes.json', {format: 'something-else'}));
      await page.getByRole('alert').filter({hasText: 'not a NoteStream exam pack'}).waitFor();

      const pack = {
        format: 'notestream-exam-pack',
        version: 1,
        title: 'GATE CSE · Operating Systems',
        suggestedDailyMinutes: 120,
        lectures: [
          {videoId: 'aaaaaaaaaaa', title: 'Processes', duration: 1200, weight: 3},
          {videoId: 'https://www.youtube.com/watch?v=bbbbbbbbbbb', title: 'Threads', duration: 900},
          {videoId: 'udemy:/course/os/learn/lecture/1'},
        ],
      };
      await page.locator('#exam-pack-file').setInputFiles(file('os-pack.json', pack));
      await page
        .locator('[data-exam-pack-note]', {
          hasText: 'Imported “GATE CSE · Operating Systems”: 2 lectures, 1 entry skipped',
        })
        .waitFor();
      assert.equal(await page.getByRole('alert').count(), 0, 'a good file clears the earlier error');
      assert.equal(await page.locator('#exam-title').inputValue(), 'GATE CSE · Operating Systems');
      assert.equal(await page.locator('#exam-minutes').inputValue(), '120', 'the pack suggests the study time');
      assert.equal(await page.locator('#exam-source').inputValue(), 'pack');

      const examDay = await page.evaluate(day => new Date(Date.now() + day * 14).toLocaleDateString('en-CA'), DAY);
      await page.locator('#exam-date').fill(examDay);
      await page.locator('#exam-save').click();
      await page.locator('#exam-title', {hasText: 'GATE CSE · Operating Systems'}).waitFor();
      await page.locator('[data-exam-countdown]', {hasText: '14 days to go'}).waitFor();
      await page.locator('[data-exam-today] li[data-task="watch:aaaaaaaaaaa:0"]').waitFor();

      const stored = () =>
        page.evaluate(async () => {
          const exams = (await chrome.storage.local.get('notestreamExams')).notestreamExams ?? [];
          const playlists = await new Promise((resolve, reject) => {
            const request = indexedDB.open('notestream-playlists', 1);
            request.onerror = () => reject(request.error);
            request.onsuccess = () => {
              const read = request.result.transaction('playlists').objectStore('playlists').getAll();
              read.onsuccess = () => {
                request.result.close();
                resolve(read.result);
              };
              read.onerror = () => reject(read.error);
            };
          });
          return {exams, playlists};
        });
      let {exams, playlists} = await stored();
      assert.equal(playlists.length, 1, 'the pack became one playlist');
      assert.equal(playlists[0].title, 'GATE CSE · Operating Systems');
      assert.deepEqual(
        playlists[0].items.map(item => [item.videoId, item.duration]),
        [
          ['aaaaaaaaaaa', 1200],
          ['bbbbbbbbbbb', 900],
        ],
      );
      assert.equal(exams.length, 1);
      assert.deepEqual(exams[0].lectureIds, ['aaaaaaaaaaa', 'bbbbbbbbbbb'], 'syllabus in pack order');
      assert.equal(exams[0].playlistId, playlists[0].id);
      assert.equal(exams[0].dailyMinutes, 120);

      // Importing the same pack again (say, for a retake) plans from the playlist already there.
      await page.getByRole('button', {name: 'New exam'}).click();
      await page.locator('#exam-pack-file').setInputFiles(file('os-pack.json', pack));
      await page.locator('[data-exam-pack-note]', {hasText: 'Imported'}).waitFor();
      await page.locator('#exam-title').fill('OS retake');
      await page.locator('#exam-date').fill(examDay);
      await page.locator('#exam-save').click();
      await page.locator('#exam-title', {hasText: 'OS retake'}).waitFor();
      ({exams, playlists} = await stored());
      assert.equal(playlists.length, 1, 'no duplicate playlist');
      assert.equal(exams.length, 2);
      assert.equal(exams[1].playlistId, playlists[0].id);
    } finally {
      await context.close();
      rmSync(dir, {recursive: true, force: true});
    }
  },
);
