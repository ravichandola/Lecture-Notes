import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {mkdirSync, mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {EXT_DIR} from './ext-dir.js';

/** Hash of the canvas pixels, to prove frames are (or are not) being drawn. */
const canvasHash = page =>
  page.evaluate(() => {
    const canvas = document.querySelector('.theme-fx-canvas');
    if (!canvas) return null;
    const data = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data;
    let h = 0;
    for (let i = 0; i < data.length; i += 97) h = (h * 31 + data[i]) | 0;
    return h;
  });

async function applyTheme(page, category, name) {
  await page.locator('#theme-studio-open').click();
  await page.getByRole('button', {name: category, exact: true}).click();
  await page.getByRole('button', {name: `Preview ${name}`, exact: true}).click();
  await page.locator('#theme-apply').click();
}

test(
  'ThemeFX: scene mounts per surface, animates, crossfades, Off unmounts, reduced motion is still',
  {timeout: 90000},
  async () => {
    const dir = mkdtempSync(join(tmpdir(), 'notestream-fx-'));
    mkdirSync('output', {recursive: true});
    let context;
    try {
      context = await chromium.launchPersistentContext(dir, {
        channel: 'chromium',
        headless: true,
        viewport: {width: 1280, height: 800},
        args: ['--disable-extensions-except=' + EXT_DIR, '--load-extension=' + EXT_DIR, '--no-sandbox'],
      });
      const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
      const base = `chrome-extension://${new URL(worker.url()).host}`;
      const player = await context.newPage();
      const study = await context.newPage();
      const panel = await context.newPage();
      await Promise.all([
        player.goto(base + '/extension/pages/player.html'),
        study.goto(base + '/extension/pages/study.html'),
        panel.goto(base + '/extension/pages/panel.html'),
      ]);

      // Classic themes have no scene layer at all.
      assert.equal(await player.locator('.theme-fx-layer').count(), 0);

      await applyTheme(player, 'Cinema & Fandom', 'Candlelit Hall');
      for (const [page, surface] of [
        [player, 'player'],
        [study, 'study'],
        [panel, 'panel'],
      ]) {
        await page.waitForSelector(`.theme-fx-layer[data-surface="${surface}"][data-skin="wizarding-hall"] canvas`);
        assert.equal(await page.locator('html').getAttribute('data-fx'), 'low', 'default effects level is Low');
      }
      assert.equal(await player.locator('html').getAttribute('data-scrubber'), 'gold');
      // Each page body must be see-through while a scene runs, or the scene is painted over.
      // The body background eases out, so wait for the transition to settle.
      for (const page of [player, study, panel]) {
        await page.waitForFunction(() => getComputedStyle(document.body).backgroundColor === 'rgba(0, 0, 0, 0)', null, {
          timeout: 5000,
        });
      }
      // Study Studio follows the skin's tokens instead of its own warm palette.
      assert.equal(
        await study.evaluate(() => getComputedStyle(document.body).getPropertyValue('--purple').trim()),
        '#fcd38c',
      );
      const layer = player.locator('.theme-fx-layer');
      assert.equal(await layer.evaluate(el => getComputedStyle(el).pointerEvents), 'none');
      assert.equal(await layer.evaluate(el => getComputedStyle(el).zIndex), '-1');
      assert.equal(await layer.evaluate(el => el.getAttribute('aria-hidden')), 'true');

      await player.keyboard.press('Escape');
      await player.mouse.move(400, 300);
      const first = await canvasHash(player);
      await player.waitForTimeout(400);
      await player.mouse.move(420, 320);
      assert.notEqual(await canvasHash(player), first, 'scene is animating');
      await player.screenshot({path: 'output/theme-fx-player-low.png'});
      await study.screenshot({path: 'output/theme-fx-study-low.png'});

      // Full raises the DPR cap; switching theme keeps the same layer (crossfade, not remount).
      await player.locator('#theme-studio-open').click();
      await player.locator('[data-effects="full"]').click();
      await player.keyboard.press('Escape');
      await study.waitForFunction(() => document.documentElement.dataset.fx === 'full');
      const layerId = await player.evaluate(() => {
        const el = document.querySelector('.theme-fx-layer');
        el.dataset.probe = '1';
        return 1;
      });
      await applyTheme(player, 'Cinema & Fandom', 'Frostbound Keep');
      await player.waitForSelector('.theme-fx-layer[data-skin="winterfell-frost"]');
      assert.equal(
        await player.locator('.theme-fx-layer[data-probe]').count(),
        layerId,
        'same layer element survives the theme switch',
      );
      assert.equal(await player.locator('.theme-fx-canvas').count(), 1, 'one canvas per surface');
      await player.keyboard.press('Escape');

      // Off: nothing mounted anywhere, body background restored.
      await player.locator('#theme-studio-open').click();
      await player.locator('[data-effects="off"]').click();
      await player.keyboard.press('Escape');
      for (const page of [player, study, panel]) {
        await page.waitForFunction(() => !document.querySelector('.theme-fx-layer'));
        assert.equal(await page.locator('html').getAttribute('data-fx'), null);
      }

      // Reduced motion: a still scene, no canvas, no engine.
      await player.locator('#theme-studio-open').click();
      await player.locator('[data-effects="low"]').click();
      await player.keyboard.press('Escape');
      await study.emulateMedia({reducedMotion: 'reduce'});
      await study.reload();
      await study.waitForSelector('.theme-fx-layer[data-mode="static"]');
      assert.equal(await study.locator('.theme-fx-canvas').count(), 0);
      assert.match(
        await study.locator('.theme-fx-layer').evaluate(el => getComputedStyle(el, '::before').backgroundImage),
        /gradient/,
      );
      await study.screenshot({path: 'output/theme-fx-study-static.png'});
    } finally {
      await context?.close();
      rmSync(dir, {recursive: true, force: true});
    }
  },
);
