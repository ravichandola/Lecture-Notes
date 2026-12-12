import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {EXT_DIR} from './ext-dir.js';

test(
  'Theme Studio: Tailwind preview, three-surface sync, persistence, pin and seasonal skip',
  {timeout: 60000},
  async () => {
    const dir = mkdtempSync(join(tmpdir(), 'notestream-theme-'));
    let context;
    try {
      context = await chromium.launchPersistentContext(dir, {
        channel: 'chromium',
        headless: true,
        args: ['--disable-extensions-except=' + EXT_DIR, '--load-extension=' + EXT_DIR, '--no-sandbox'],
      });
      const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
      const base = `chrome-extension://${new URL(worker.url()).host}`;
      const player = await context.newPage();
      const panel = await context.newPage();
      const study = await context.newPage();
      await Promise.all([
        player.goto(base + '/extension/pages/player.html'),
        panel.goto(base + '/extension/pages/panel.html'),
        study.goto(base + '/extension/pages/study.html'),
      ]);
      await player.locator('#theme-studio-open').click();
      await player.getByRole('button', {name: 'Music & Audiophile', exact: true}).click();
      assert.equal(await player.locator('[data-theme-card]').count(), 2);
      await player.getByRole('button', {name: 'Preview Heavy Chrome', exact: true}).click();
      assert.equal(
        await player.getByRole('region', {name: 'Live theme preview'}).evaluate(el => getComputedStyle(el).display),
        'flex',
      );
      assert.notEqual(
        await player.locator('html').getAttribute('data-skin'),
        'heavy-chrome',
        'preview does not persist until Apply',
      );
      await player.locator('#theme-apply').click();
      for (const page of [player, panel, study])
        await page.waitForFunction(() => document.documentElement.dataset.skin === 'heavy-chrome');
      await player.reload();
      await player.waitForFunction(() => document.documentElement.dataset.skin === 'heavy-chrome');
      await player.locator('#theme-studio-open').click();
      await player.getByRole('button', {name: 'Seasonal Auto', exact: true}).click();
      await player.getByRole('button', {name: 'Pin current theme', exact: true}).click();
      const pinned = await player.locator('html').getAttribute('data-skin');
      assert.ok(pinned);
      await player.getByRole('button', {name: 'Unpin theme', exact: true}).click();
      await player.getByRole('button', {name: 'Skip this month', exact: true}).click();
      await player.waitForFunction(previous => document.documentElement.dataset.skin !== previous, pinned);
      await player.getByRole('button', {name: 'Undo month skip', exact: true}).click();
      await player.waitForFunction(previous => document.documentElement.dataset.skin === previous, pinned);
      await player.setViewportSize({width: 360, height: 740});
      assert.ok(
        await player.locator('#theme-studio').evaluate(el => el.scrollWidth <= el.clientWidth + 1),
        'mobile gallery fits without horizontal scrolling',
      );
      await player.keyboard.press('Escape');
      assert.equal(await player.locator('#theme-studio').evaluate(el => el.open), false);
      await player.screenshot({path: 'output/theme-player.png'});
    } finally {
      await context?.close();
      rmSync(dir, {recursive: true, force: true});
    }
  },
);

test('Theme Studio: a cached locked workspace theme wins and locks the theme controls', {timeout: 60000}, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'notestream-theme-lock-'));
  let context;
  try {
    context = await chromium.launchPersistentContext(dir, {
      channel: 'chromium',
      headless: true,
      args: ['--disable-extensions-except=' + EXT_DIR, '--load-extension=' + EXT_DIR, '--no-sandbox'],
    });
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    const base = `chrome-extension://${new URL(worker.url()).host}`;
    // The user had applied Heavy Chrome; the workspace locks Erdtree Gold. No network: the cache is seeded.
    await worker.evaluate(() =>
      chrome.storage.local.set({
        lectureNotesComfort: {skin: 'heavy-chrome', seasonal: false},
        notestreamThemeAssignment: {workspaceId: 'w1', skin: 'erdtree-gold', locked: true},
      }),
    );
    const player = await context.newPage();
    await player.goto(base + '/extension/pages/player.html');
    await player.waitForFunction(() => document.documentElement.dataset.skin === 'erdtree-gold');
    await player.reload();
    assert.equal(
      await player.evaluate(() => document.documentElement.dataset.skin),
      'erdtree-gold',
      'applied by the bootstrap after reload',
    );
    await player.locator('#theme-studio-open').click();
    assert.match(
      await player.locator('#theme-workspace-note').innerText(),
      /Your workspace set this theme: Golden Boughs/,
    );
    await player.getByRole('button', {name: 'Preview Heavy Chrome', exact: true}).click();
    assert.equal(await player.locator('#theme-apply').isDisabled(), true, 'Apply is disabled');
    assert.equal(
      await player.getByRole('button', {name: /^Seasonal Auto/}).isDisabled(),
      true,
      'Seasonal Auto is disabled',
    );
    assert.equal(await player.getByRole('button', {name: /current theme$/}).isDisabled(), true, 'Pin is disabled');
    assert.equal(await player.locator('[data-effects="off"]').isDisabled(), false, 'comfort controls stay usable');
    await player.locator('[data-effects="off"]').click();
    assert.equal(await player.evaluate(() => document.documentElement.dataset.skin), 'erdtree-gold');
  } finally {
    await context?.close();
    rmSync(dir, {recursive: true, force: true});
  }
});

test('Theme Studio: a cached Pro lock keeps a theme preview-only and unapplied', {timeout: 60000}, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'notestream-theme-pro-'));
  let context;
  try {
    context = await chromium.launchPersistentContext(dir, {
      channel: 'chromium',
      headless: true,
      args: ['--disable-extensions-except=' + EXT_DIR, '--load-extension=' + EXT_DIR, '--no-sandbox'],
    });
    const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
    const base = `chrome-extension://${new URL(worker.url()).host}`;
    // The user had applied Heavy Chrome, and the workspace assigns Golden Boughs: neither is bought.
    await worker.evaluate(() =>
      chrome.storage.local.set({
        lectureNotesComfort: {skin: 'heavy-chrome', seasonal: false},
        notestreamThemeAssignment: {workspaceId: 'w1', skin: 'erdtree-gold', locked: true},
        notestreamThemeLocks: {workspaceId: 'w1', locked: ['heavy-chrome', 'erdtree-gold']},
      }),
    );
    const player = await context.newPage();
    await player.goto(base + '/extension/pages/player.html');
    await player.locator('#theme-studio-open').click();
    await player.getByRole('button', {name: 'Preview Heavy Chrome, Pro theme', exact: true}).click();
    assert.equal(await player.locator('[data-theme-pro]').count(), 2);
    assert.match(await player.locator('#theme-pro-note').innerText(), /Heavy Chrome is part of Pro/);
    assert.equal(await player.locator('#theme-apply').isDisabled(), true, 'Apply is disabled');
    assert.equal(await player.getByRole('button', {name: /current theme$/}).isDisabled(), true, 'Pin is disabled');
    assert.equal(await player.locator('#theme-workspace-note').count(), 0, 'the locked assignment is ignored');
    await player.reload();
    assert.equal(
      await player.evaluate(() => document.documentElement.dataset.skin),
      undefined,
      'the bootstrap applies neither',
    );
    assert.equal(
      await player.evaluate(
        async () => (await chrome.storage.local.get('lectureNotesComfort')).lectureNotesComfort.skin,
      ),
      'heavy-chrome',
      'the choice is kept',
    );
    // Buying it brings the stored choice back.
    await worker.evaluate(() =>
      chrome.storage.local.set({notestreamThemeLocks: {workspaceId: 'w1', locked: ['erdtree-gold']}}),
    );
    await player.waitForFunction(() => document.documentElement.dataset.skin === 'heavy-chrome');
  } finally {
    await context?.close();
    rmSync(dir, {recursive: true, force: true});
  }
});
