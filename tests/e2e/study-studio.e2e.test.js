import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {EXT_DIR} from './ext-dir.js';

test('Study Studio settings, question shortcuts, keyboard tabs and responsive themes', {timeout: 45000}, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'notestream-studio-'));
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
    await page.setViewportSize({width: 1440, height: 1000});
    await page.addInitScript(() => {
      chrome.permissions.request = async () => true;
      chrome.permissions.contains = async () => true;
    });
    const questions = [];
    await context.route('https://generativelanguage.googleapis.com/**', async route => {
      questions.push(route.request().postData());
      await route.fulfill({
        json: {
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      found: true,
                      segments: [{text: 'Neural networks learn patterns from examples.', cues: [0]}],
                    }),
                  },
                ],
              },
            },
          ],
        },
      });
    });
    const url = new URL('/extension/pages/study.html?video=studio-fixture&lang=hinglish&tab=ask', worker.url()).href;
    await page.goto(url);
    await page.evaluate(async () => {
      const {writeHistory} = await import('/build/history.js');
      await chrome.storage.local.set({lectureNotesComfort: {theme: 'light'}});
      await chrome.storage.session.remove('geminiKey');
      await writeHistory('studio-fixture', [
        ['progress', {title: 'Introduction to Neural Networks', duration: 1800, watchedThrough: 745}],
        ['view', {language: 'hinglish', scope: 'follow'}],
        ['rows', [{start: 0, duration: 20, text: 'Neural networks learn patterns from examples.'}]],
        [
          'notes:hinglish:0',
          {
            first: 0,
            last: 20,
            topics: [
              {
                heading: 'Neural networks',
                caption: {start: 0},
                explanation: 'Networks learn from examples.',
                terms: [{term: 'Neuron', meaning: 'A unit that combines inputs.'}],
              },
            ],
          },
        ],
      ]);
    });
    await page.reload();
    await page.getByRole('heading', {name: /What would you like/}).waitFor();
    assert.ok(await page.getByRole('link', {name: /Resume at 12:25/}).isVisible());
    assert.equal(await page.getByRole('dialog').count(), 0);
    await page.getByRole('button', {name: 'Connect Gemini', exact: true}).click();
    await page.getByRole('dialog', {name: 'Studio settings'}).waitFor();
    await page.getByRole('button', {name: 'Connect', exact: true}).click();
    assert.ok(await page.getByText('Error: Paste your Gemini API key before connecting.').isVisible());
    await page.getByRole('textbox', {name: 'Gemini API key'}).fill('mock-studio-key');
    await page.getByRole('button', {name: 'Connect', exact: true}).click();
    await page.getByRole('dialog').waitFor({state: 'hidden'});
    await page.getByText('Ready for your questions', {exact: true}).waitFor();
    await page.getByRole('button', {name: 'Got it'}).click();
    await page.screenshot({path: join(tmpdir(), 'notestream-study-desktop.png'), fullPage: true});

    await page.getByRole('button', {name: 'Summarize so far'}).click();
    await page.locator('.ask-answer').waitFor();
    assert.ok(await page.getByText('Neural networks learn patterns from examples.', {exact: true}).isVisible());
    assert.equal(questions.length, 1);
    assert.match(questions[0], /Summarize the key ideas covered so far/);
    await page.getByRole('button', {name: 'Clear chat'}).click();
    await page.getByRole('button', {name: 'Explain in Hinglish'}).click();
    await page.locator('.ask-answer').waitFor();
    assert.equal(questions.length, 2);
    assert.match(questions[1], /in Hinglish, with a simple example/);
    await page.getByRole('button', {name: 'Clear chat'}).click();

    await page.getByRole('tab', {name: 'Ask this lecture'}).focus();
    await page.keyboard.press('ArrowRight');
    assert.equal(await page.getByRole('tab', {name: 'Interview questions'}).getAttribute('aria-selected'), 'true');
    await page.keyboard.press('End');
    assert.equal(await page.getByRole('tab', {name: /Flashcards/}).getAttribute('aria-selected'), 'true');
    await page.keyboard.press('Home');
    assert.equal(await page.getByRole('tab', {name: 'Notes', exact: true}).getAttribute('aria-selected'), 'true');
    await page.getByRole('tab', {name: 'Ask this lecture'}).click();

    await page.getByRole('button', {name: 'Study Studio settings', exact: true}).click();
    await page.keyboard.press('Escape');
    assert.equal(
      await page
        .getByRole('button', {name: 'Study Studio settings', exact: true})
        .evaluate(el => el === document.activeElement),
      true,
    );
    // Scrolling the lecture header away brings up the compact row; it goes again at the top.
    const size = page.viewportSize();
    await page.setViewportSize({width: size.width, height: 360});
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.locator('[data-compact-context]').waitFor();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.locator('[data-compact-context]').waitFor({state: 'detached'});
    await page.setViewportSize(size);

    // The Themes gallery is the one place to change the theme.
    const themes = page.locator('#theme-studio');
    await page.getByRole('button', {name: 'Themes', exact: true}).click();
    await themes.getByRole('button', {name: 'Sepia', exact: true}).click();
    await themes.getByRole('button', {name: 'Dark', exact: true}).click();
    await page.waitForFunction(
      () => document.documentElement.dataset.theme === 'dark' && !document.documentElement.dataset.themeAnimate,
    );
    await themes.getByRole('button', {name: 'Close Theme Studio'}).click();
    await page.screenshot({path: join(tmpdir(), 'notestream-study-dark.png'), fullPage: true});
    await page.getByRole('button', {name: 'Themes', exact: true}).click();
    await themes.getByRole('button', {name: 'Light', exact: true}).click();
    await themes.getByRole('button', {name: 'Close Theme Studio'}).click();
    for (const width of [768, 390, 320]) {
      await page.setViewportSize({width, height: 900});
      for (const name of ['Notes', 'Ask this lecture', 'Interview questions', 'Quiz', /Flashcards/]) {
        await page.getByRole('tab', {name, exact: typeof name === 'string'}).click();
        assert.ok(
          await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          `${width}px ${name}: no horizontal overflow`,
        );
      }
      await page.getByRole('tab', {name: 'Ask this lecture'}).click();
      if (width === 390) await page.screenshot({path: join(tmpdir(), 'notestream-study-mobile.png'), fullPage: true});
    }
    assert.deepEqual(errors, []);
  } finally {
    await context.close();
    rmSync(dir, {recursive: true, force: true});
  }
});

test(
  'Unified Studio preserves library search, notes exports, saved study state and legacy links',
  {timeout: 45000},
  async () => {
    const dir = mkdtempSync(join(tmpdir(), 'notestream-unified-'));
    const context = await chromium.launchPersistentContext(dir, {
      channel: 'chromium',
      headless: true,
      args: ['--disable-extensions-except=' + EXT_DIR, '--load-extension=' + EXT_DIR, '--no-sandbox'],
    });
    try {
      const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.setViewportSize({width: 1440, height: 1000});
      const base = new URL('/extension/pages/study.html', worker.url()).href;
      await page.goto(base);
      await page.evaluate(async () => {
        const {writeHistory} = await import('/build/history.js');
        await chrome.storage.local.set({lectureNotesComfort: {theme: 'light'}});
        const notes = (heading, explanation) => ({
          first: 0,
          last: 30,
          topics: [{heading, explanation, caption: {start: 0}, terms: [{term: heading, meaning: explanation}]}],
        });
        for (const [id, title, heading] of [
          [
            'neural',
            'Introduction to Neural Networks — Stanford CME295 Transformers & LLMs | Autumn 2026 | Lecture 2 — Large Language Models',
            'Neuron',
          ],
          ['python', 'Python Functions and Scope', 'Closure'],
        ]) {
          await writeHistory(id, [
            ['progress', {title, duration: 1800, watchedThrough: 745}],
            ['view', {language: 'hinglish', scope: 'follow'}],
            ['notes:hinglish:0', notes(heading, `${heading} ka simple explanation.`)],
            ['notes:english:0', notes(heading, `${heading} explained in English.`)],
            [
              'chat:hinglish',
              [
                {
                  id: id + '-chat',
                  question: 'Saved question for ' + id,
                  found: true,
                  segments: [
                    {
                      text: 'Saved answer for ' + id,
                      cues: [{start: 0, text: heading}],
                      noteRef: {sectionId: 0, heading, start: 0},
                    },
                  ],
                },
              ],
            ],
            [
              'practice:hinglish:quiz',
              {
                kind: 'quiz',
                sectionCount: 1,
                graded: true,
                answers: [0],
                questions: [
                  {
                    question: 'Saved quiz for ' + id,
                    options: ['Correct', 'Wrong'],
                    correctIndex: 0,
                    start: 0,
                    explanation: heading,
                  },
                ],
              },
            ],
          ]);
        }
        localStorage.removeItem('notestream-study-workspace');
      });
      await page.goto(base.replace('study.html', 'library.html') + '?video=neural&lang=hinglish');
      await page.waitForURL('**/extension/pages/study.html?**');
      await page.locator('.studio-note-list').waitFor();
      // Old root address of a page (saved links, bookmarks) forwards to extension/pages/ and keeps the query.
      await page.goto(
        base.replace('extension/pages/study.html', 'study.html') + '?video=neural&lang=hinglish&tab=notes',
      );
      await page.waitForURL('**/extension/pages/study.html?video=neural&lang=hinglish&tab=notes');
      await page.locator('.studio-note-list').waitFor();
      assert.equal(await page.locator('#study-lecture').evaluate(el => el.tagName), 'BUTTON');
      assert.equal(await page.getByRole('tab', {name: 'Notes', exact: true}).getAttribute('aria-selected'), 'true');
      const shelf = page.getByRole('complementary', {name: 'Lecture Library', exact: true});
      await shelf.getByRole('searchbox').fill('Closure');
      assert.equal(await shelf.locator('.studio-library-item').count(), 1);
      await shelf.getByRole('button', {name: /Python Functions and Scope/}).click();
      await page.getByText('Closure ka simple explanation.', {exact: true}).first().waitFor();
      await shelf.getByRole('searchbox').fill('');
      await page.getByRole('tab', {name: 'Ask this lecture'}).click();
      await page.getByText('Saved question for python', {exact: true}).waitFor();
      assert.equal(await page.getByText('Saved question for neural', {exact: true}).count(), 0);
      await page.getByRole('button', {name: 'Go to this note →'}).click();
      await page.locator('.studio-note-list').waitFor();
      await page.getByRole('button', {name: 'Explain this section'}).click();
      assert.match(
        await page.getByRole('textbox', {name: 'Ask a question about this lecture'}).inputValue(),
        /Closure/,
      );
      await page.getByRole('tab', {name: 'Quiz', exact: true}).click();
      await page.getByText('Score 1/1', {exact: false}).waitFor();
      await page.locator('#study-lang').selectOption('english');
      await shelf.getByRole('button', {name: /Introduction to Neural Networks/}).click();
      await page.waitForFunction(() => document.querySelector('#study-lecture')?.value === 'neural');
      await shelf.getByRole('button', {name: /Python Functions and Scope/}).click();
      await page.waitForFunction(() => document.querySelector('#study-lang')?.value === 'english');
      assert.equal(await page.getByRole('tab', {name: 'Quiz', exact: true}).getAttribute('aria-selected'), 'true');
      await page.getByRole('tab', {name: 'Notes', exact: true}).click();
      await page.getByText('Closure explained in English.', {exact: true}).first().waitFor();
      await page.reload();
      await page.getByText('Closure explained in English.', {exact: true}).first().waitFor();
      await page.locator('.studio-notes-export > summary').click();
      const download = page.waitForEvent('download');
      await page.getByRole('button', {name: 'Markdown', exact: true}).click();
      assert.match((await download).suggestedFilename(), /python-english\.md$/);
      await page.locator('.studio-notes-export > summary').click();
      await shelf.getByRole('button', {name: /Introduction to Neural Networks/}).click();
      await page.getByRole('tab', {name: 'Ask this lecture'}).click();
      await page.getByText('Saved question for neural', {exact: true}).waitFor();
      await page.getByRole('tab', {name: 'Notes', exact: true}).click();
      await page.locator('.studio-note-list').waitFor();
      await page.screenshot({path: join(tmpdir(), 'notestream-unified-desktop.png'), fullPage: true});
      await page.getByRole('button', {name: 'Library', exact: true}).click();
      assert.equal(await shelf.count(), 0);
      await page.getByRole('button', {name: 'Library', exact: true}).click();

      await shelf.getByRole('button', {name: 'Manage library'}).click();
      const manager = page.getByRole('dialog', {name: 'Manage library', exact: true});
      await manager.locator('.library-card').first().waitFor();
      await manager.getByRole('button', {name: 'Export library', exact: true}).click();
      const archive = page.waitForEvent('download');
      await manager.getByRole('button', {name: 'Download Library ZIP'}).click();
      assert.equal((await archive).suggestedFilename(), 'notestream-library.zip');
      const python = manager.locator('.library-card').filter({hasText: 'Python Functions and Scope'});
      await python.getByRole('button', {name: 'Delete', exact: true}).click();
      await python.getByRole('button', {name: 'Cancel', exact: true}).click();
      assert.equal(await manager.locator('.library-card').count(), 2);
      await python.getByRole('button', {name: 'Delete', exact: true}).click();
      await python.getByRole('button', {name: 'Confirm', exact: true}).click();
      await python.waitFor({state: 'detached'});
      await page.getByRole('button', {name: 'Close library manager'}).click();
      await page.waitForFunction(() => document.querySelectorAll('.studio-library-item').length === 1);
      for (const width of [768, 390, 320]) {
        await page.setViewportSize({width, height: 900});
        await page.getByRole('tab', {name: 'Notes', exact: true}).click();
        assert.ok(
          await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
          `${width}px notes fit`,
        );
        assert.ok(
          await page.locator('.studio-lecture-title').evaluate(el => el.scrollWidth <= el.clientWidth),
          `${width}px long lecture title wraps`,
        );
        if (await shelf.count()) await shelf.getByRole('button', {name: /Introduction to Neural Networks/}).click();
        await page.locator('.studio-note-list').waitFor();
        if (width === 390)
          await page.screenshot({path: join(tmpdir(), 'notestream-unified-mobile.png'), fullPage: true});
        if (!(await shelf.count())) await page.getByRole('button', {name: 'Library', exact: true}).click();
        await shelf.getByRole('button', {name: 'Manage library'}).click();
        await manager.locator('.library-card').first().waitFor();
        assert.ok(
          await manager.evaluate(el => el.scrollWidth <= el.clientWidth + 1),
          `${width}px library manager fits`,
        );
        await page.getByRole('button', {name: 'Close library manager'}).click();
      }
      const panel = await context.newPage();
      await panel.goto(base.replace('study.html', 'panel.html'));
      assert.equal(await panel.getByRole('button', {name: 'Library', exact: true}).count(), 0);
      assert.equal(await panel.locator('#open-study').count(), 1);
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
      rmSync(dir, {recursive: true, force: true});
    }
  },
);
