import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import { EXT_DIR } from './ext-dir.js';

test('Theme Studio: Tailwind preview, three-surface sync, persistence, pin and seasonal skip', {timeout: 60000}, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'notestream-theme-'));
  let context;
  try {
    context = await chromium.launchPersistentContext(dir, {channel: 'chromium', headless: true,
      args: ['--disable-extensions-except=' + EXT_DIR, '--load-extension=' + EXT_DIR, '--no-sandbox']});
    const worker = context.serviceWorkers()[0] ?? await context.waitForEvent('serviceworker');
    const base = `chrome-extension://${new URL(worker.url()).host}`;
    const player = await context.newPage();
    const panel = await context.newPage();
    const study = await context.newPage();
    await Promise.all([player.goto(base + '/extension/pages/player.html'), panel.goto(base + '/extension/pages/panel.html'), study.goto(base + '/extension/pages/study.html')]);
    await player.locator('#theme-studio-open').click();
    await player.getByRole('button', {name: 'Music & Audiophile', exact: true}).click();
    assert.equal(await player.locator('[data-theme-card]').count(), 3);
    await player.getByRole('button', {name: 'Preview Dark Prism', exact: true}).click();
    assert.equal(await player.getByRole('region', {name: 'Live theme preview'}).evaluate(el => getComputedStyle(el).display), 'flex');
    assert.notEqual(await player.locator('html').getAttribute('data-skin'), 'dark-prism', 'preview does not persist until Apply');
    await player.locator('#theme-apply').click();
    for (const page of [player, panel, study]) await page.waitForFunction(() => document.documentElement.dataset.skin === 'dark-prism');
    await player.reload();
    await player.waitForFunction(() => document.documentElement.dataset.skin === 'dark-prism');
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
    assert.ok(await player.locator('#theme-studio').evaluate(el => el.scrollWidth <= el.clientWidth + 1), 'mobile gallery fits without horizontal scrolling');
    await player.keyboard.press('Escape');
    assert.equal(await player.locator('#theme-studio').evaluate(el => el.open), false);
    await player.screenshot({path: 'output/theme-player.png'});
  } finally {
    await context?.close();
    rmSync(dir, {recursive: true, force: true});
  }
});
