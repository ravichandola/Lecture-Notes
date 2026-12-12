// One scene per group of screenshots. Each writes <name>.png files through `shot`.
// Order matters: "themes" must run before "exam" so the light and dark shots show the same state
// (the exam scene adds a playlist, which changes the Studio header).
import { seedPlaylist } from './seed.mjs';
import { newPage } from './browser.mjs';

const studio = (page, base, query) => page.goto(base + 'extension/pages/study.html?' + query);
const LECTURE = 'video=bsearch&lang=english';

export const scenes = [
  {
    name: 'panel',
    async run({ context, base, shot }) {
      const panel = await newPage(context, 440, 900);
      await panel.goto(base + 'extension/pages/panel.html');
      await shot(panel, 'panel-welcome');
      await panel.getByRole('button', { name: 'See a sample' }).first().click();
      await shot(panel, 'panel-notes', { wait: 1500 });
      await panel.mouse.wheel(0, 700);
      await shot(panel, 'panel-notes-2');
      await panel.close();
    },
  },
  {
    name: 'notes',
    async run({ page, base, shot }) {
      await studio(page, base, LECTURE + '&tab=notes');
      await page.locator('.studio-note-list').waitFor();
      await shot(page, 'studio-notes', { wait: 1500 });
    },
  },
  {
    name: 'ask',
    async run({ page, base, shot }) {
      await page.evaluate(() => chrome.storage.session.set({ geminiKey: 'demo-key' }));
      await studio(page, base, LECTURE + '&tab=ask');
      const gotIt = page.getByRole('button', { name: 'Got it' });
      if (await gotIt.count()) await gotIt.click().catch(() => {});
      const box = page.getByRole('textbox', { name: 'Ask a question about this lecture' });
      await box.fill('Why is binary search O(log n)?');
      await box.press('Enter');
      await page.locator('.ask-answer').waitFor({ timeout: 8000 }).catch(() => {});
      await shot(page, 'studio-ask', { wait: 1500 });
    },
  },
  {
    name: 'quiz',
    async run({ page, base, shot }) {
      await studio(page, base, LECTURE + '&tab=quiz');
      await shot(page, 'studio-quiz', { wait: 1500 });
    },
  },
  {
    name: 'flashcards',
    async run({ page, base, shot }) {
      await studio(page, base, LECTURE + '&tab=flashcards');
      await shot(page, 'studio-flashcards', { wait: 1500 });
    },
  },
  {
    name: 'review',
    async run({ page, base, shot }) {
      await studio(page, base, 'mode=review');
      await shot(page, 'studio-review', { wait: 1500 });
    },
  },
  {
    name: 'library',
    async run({ page, base, shot }) {
      await studio(page, base, LECTURE + '&tab=notes');
      await page.getByRole('button', { name: 'Manage library' }).click();
      await page.locator('.library-card').first().waitFor();
      await shot(page, 'studio-library', { wait: 1200 });
    },
  },
  {
    name: 'themes',
    async run({ page, base, shot }) {
      await studio(page, base, LECTURE + '&tab=notes');
      const gallery = page.locator('#theme-studio');
      const openGallery = () => page.getByRole('button', { name: 'Themes', exact: true }).click();
      const pick = async name => {
        await gallery.getByRole('button', { name, exact: true }).click();
        await gallery.getByRole('button', { name: 'Close Theme Studio' }).click();
      };
      await openGallery();
      await gallery.waitFor();
      await shot(page, 'themes-gallery', { wait: 1500 });
      await pick('Dark');
      await shot(page, 'studio-dark', { wait: 1800 });
      await openGallery();
      await pick('Light');
    },
  },
  {
    name: 'exam',
    async run({ page, base, shot }) {
      await seedPlaylist(page);
      await studio(page, base, 'playlist=dsa');
      await shot(page, 'studio-playlist', { wait: 1500 });
      await page.locator('#studio-plan-exam').click();
      await page.locator('#exam-form-title').waitFor();
      const examDay = await page.evaluate(() => new Date(Date.now() + 12 * 86_400_000).toLocaleDateString('en-CA'));
      await page.locator('#exam-date').fill(examDay);
      await page.locator('#exam-save').click();
      await page.locator('[data-exam-countdown]').waitFor();
      await shot(page, 'studio-exam', { wait: 1500 });
    },
  },
  {
    name: 'player',
    async run({ context, base, shot }) {
      const player = await newPage(context);
      await player.goto(base + 'extension/pages/player.html');
      await shot(player, 'player', { wait: 1500 });
      await player.close();
    },
  },
];
