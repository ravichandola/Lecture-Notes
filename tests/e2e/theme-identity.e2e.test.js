import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {mkdirSync, mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {themeSkinsFor} from '../../src/extension/ui/common/theme-skins.ts';

// The default build hides franchise skins.
const SKINS = themeSkinsFor({franchise: false});
import {EXT_DIR} from './ext-dir.js';

test(
  'all theme identities preview independently, animate, persist and respect motion preferences',
  {timeout: 120000},
  async () => {
    const dir = mkdtempSync(join(tmpdir(), 'notestream-identity-'));
    mkdirSync('output/theme-identities', {recursive: true});
    let context;
    try {
      context = await chromium.launchPersistentContext(dir, {
        channel: 'chromium',
        headless: true,
        viewport: {width: 1440, height: 1000},
        args: ['--disable-extensions-except=' + EXT_DIR, '--load-extension=' + EXT_DIR, '--no-sandbox'],
      });
      const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
      const base = `chrome-extension://${new URL(worker.url()).host}`;
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.goto(base + '/extension/pages/player.html');
      await page.locator('#theme-studio-open').click();
      assert.equal(await page.locator('[data-theme-card] svg').count(), SKINS.length);
      assert.match(await page.locator('#theme-studio').innerText(), /16 worlds/);
      for (const skin of SKINS) {
        await page.locator(`[data-theme-card="${skin.id}"]`).click();
        const art = page.locator('.theme-scene-preview svg');
        await art.scrollIntoViewIfNeeded();
        assert.equal(await art.getAttribute('data-art-skin'), skin.id);
        await page.waitForFunction(
          () => document.querySelector('.theme-scene-preview svg')?.dataset.suspended === 'false',
        );
        assert.ok(
          await art.evaluate(el => el.getAnimations({subtree: true}).some(a => a.playState === 'running')),
          skin.id + ' has a running signature animation',
        );
        assert.equal(await page.locator('html').getAttribute('data-skin'), null, 'preview never applies a theme');
        const subject = art.locator('[data-art-subject]');
        if (await subject.count()) {
          const frame = await art.boundingBox();
          const bounds = await subject.boundingBox();
          assert.ok(
            bounds.x >= frame.x &&
              bounds.y >= frame.y &&
              bounds.x + bounds.width <= frame.x + frame.width &&
              bounds.y + bounds.height <= frame.y + frame.height,
            skin.id + ' subject fits inside the scene',
          );
        }
        // A settled, full-colour still of every identity for visual review.
        await art.screenshot({path: `output/theme-identities/${skin.id}.png`, animations: 'disabled'});
      }
      await page.locator('[data-theme-card="winterfell-frost"]').click();
      // How far the preview's animations have run; replay remounts the artwork, so they start over.
      const elapsed = () =>
        page
          .locator('.theme-scene-preview svg')
          .evaluate(el => Math.max(...el.getAnimations({subtree: true}).map(a => a.currentTime)));
      await page.waitForTimeout(1900);
      const before = await elapsed();
      await page.getByRole('button', {name: 'Replay animation', exact: true}).click();
      assert.ok((await elapsed()) < before, 'replay restarts the animation');
      await page.locator('#theme-apply').click();
      await page.waitForSelector('.theme-identity-layer [data-art-skin="winterfell-frost"]');
      await page.keyboard.press('Escape');
      // The dialog's close event is queued, so React unmounts the artwork just after the keypress.
      await page.waitForFunction(() => !document.querySelector('#theme-studio svg'), null, {timeout: 3000});
      await page.screenshot({path: 'output/theme-identities/applied-winterfell.png', animations: 'disabled'});
      await page.locator('#theme-studio-open').click();
      await page.getByRole('checkbox', {name: 'Reduce motion', exact: true}).check();
      await page.waitForFunction(() => document.documentElement.dataset.fx === 'static');
      assert.equal(
        await page.locator('.theme-identity-layer svg').count(),
        1,
        'the subject remains visible without motion',
      );
      assert.equal(await page.locator('.theme-fx-canvas').count(), 0);
      assert.equal(
        await page.locator('.theme-scene-preview svg').evaluate(el => el.getAnimations({subtree: true}).length),
        0,
      );
      assert.equal(await page.getByRole('button', {name: 'Replay animation', exact: true}).isDisabled(), true);
      await page.locator('[data-effects="off"]').click();
      await page.waitForFunction(() => !document.querySelector('.theme-fx-layer'));
      await page.getByRole('checkbox', {name: 'Reduce motion', exact: true}).uncheck();
      assert.equal(
        await page.locator('.theme-scene-preview svg').evaluate(el => el.getAnimations({subtree: true}).length),
        0,
        'Off also disables gallery animations',
      );
      await page.locator('[data-effects="low"]').click();
      await page.emulateMedia({reducedMotion: 'reduce'});
      await page.waitForFunction(
        () => document.querySelector('.theme-scene-preview svg')?.getAnimations({subtree: true}).length === 0,
      );
      await page.setViewportSize({width: 360, height: 740});
      assert.ok(await page.locator('#theme-studio').evaluate(el => el.scrollWidth <= el.clientWidth + 1));
      await page.locator('.theme-scene-preview').scrollIntoViewIfNeeded();
      await page.screenshot({path: 'output/theme-identities/mobile-gallery.png'});
      const ids = await page.locator('svg [id]').evaluateAll(els => els.map(el => el.id));
      assert.equal(ids.length, new Set(ids).size, 'SVG paint identifiers are unique across all instances');
      assert.deepEqual(errors, []);
    } finally {
      await context?.close();
      rmSync(dir, {recursive: true, force: true});
    }
  },
);
