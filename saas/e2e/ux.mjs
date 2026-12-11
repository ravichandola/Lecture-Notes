// Isolated browser UX regression checks; no database or customer data required.
import { chromium } from 'playwright-core';
import { readFile, mkdir } from 'node:fs/promises';
import assert from 'node:assert/strict';
const browser = await chromium.launch({ channel: 'chromium', headless: true });
const shots = '/private/tmp/notestream-console-ux';
await mkdir(shots, { recursive: true });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const catalog = ['Study Studio', 'Local Player', 'Exam Planner', 'Hindi audio', 'Exam Packs'].map((label, i) => ({ key: `feature${i}`, label, module: 'Learning tools', available: true, free: i < 2 }));
  const rows = ['Acme Learning', 'Design Academy', 'Northstar Technologies'].map((name, i) => ({ id: `workspace${i}`, name, owner_email: `owner${i}@example.test`, kind: 'company', plan: 'company', members: 8, seats: 20, created_at: '2026-11-01' }));
  let failSearch = false;
  await page.route('http://console.test/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.startsWith('/api/')) {
      const body = route.request().postDataJSON() || {};
      if (path === '/api/admin/directory' && failSearch) {
        failSearch = false;
        return route.fulfill({ status: 503, json: { error: 'Temporarily unavailable. Please try again.' } });
      }
      const payload = {
        '/api/config': { configured: true },
        '/api/account': { operator: true, email: 'admin@example.test', workspaces: [] },
        '/api/catalog': catalog,
        '/api/admin/directory': { counts: { companies: 3, personal: 128, pro: 42, suspended: 2 }, workspaces: body.search ? [] : rows, audit: [] },
        '/api/workspace': { ...rows[0], status: 'active', features: ['feature0'], overrides: {}, members: [], invites: [], audit: [] },
        '/api/workspace/action': {},
      }[path];
      return route.fulfill({ json: payload ?? {} });
    }
    const file = path === '/brand.png' ? 'icons/notestream-128.png' : path === '/' ? 'saas/public/index.html' : path === '/foundation.css' ? 'shared/design-system/foundation.css' : `saas/public${path}`;
    try { await route.fulfill({ body: await readFile(file), contentType: path.endsWith('.png') ? 'image/png' : path.endsWith('.js') ? 'text/javascript' : path.endsWith('.css') ? 'text/css' : 'text/html' }); }
    catch { await route.fulfill({ status: 404, body: '' }); }
  });
  await page.goto('http://console.test');
  await page.getByRole('heading', { name: 'Workspaces', exact: true }).waitFor();
  await page.screenshot({ path: `${shots}/desktop-directory.png`, fullPage: true });
  await page.getByLabel('Search workspaces').fill('missing');
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await page.getByRole('heading', { name: 'No matching workspaces' }).waitFor();
  await page.getByRole('button', { name: 'Clear filters' }).first().click();
  await page.getByText('Acme Learning', { exact: true }).waitFor();
  failSearch = true;
  await page.getByRole('button', { name: 'Search', exact: true }).click();
  await page.locator('#notice.error').waitFor();
  assert.equal(await page.getByRole('button', { name: 'Search', exact: true }).isEnabled(), true);
  await page.getByRole('button', { name: '+ New company', exact: true }).click();
  assert.equal(await page.evaluate(() => document.activeElement.tagName), 'H1');
  await page.screenshot({ path: `${shots}/desktop-company.png`, fullPage: true });
  await page.getByRole('button', { name: 'Back to workspaces' }).click();
  await page.getByRole('button', { name: 'Open', exact: true }).first().click();
  assert.equal(await page.getByRole('button', { name: 'Suspend workspace' }).evaluate(el => el.classList.contains('ns-button--danger')), true);
  await page.getByRole('button', { name: 'Study Studio override' }).click();
  await page.getByRole('listbox').waitFor();
  await page.screenshot({ path: `${shots}/feature-picker.png`, fullPage: true });
  await page.keyboard.press('ArrowDown');
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute('role')), 'option');
  await page.keyboard.press('Escape');
  assert.equal(await page.getByRole('listbox').count(), 0);
  await page.getByRole('button', { name: 'Study Studio override' }).click();
  await page.getByRole('option', { name: 'Disable', exact: true }).click();
  await page.getByText('Workspace updated.', { exact: true }).waitFor();
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Study Studio override');
  for (const width of [390, 320, 768]) {
    await page.setViewportSize({ width, height: 850 });
    for (const name of ['Workspaces', 'Product catalog', 'Platform activity']) {
      await page.getByRole('button', { name, exact: true }).click();
      await page.getByRole('heading', { name, exact: true }).waitFor();
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name} overflow at ${width}: ${JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('body *')].filter(el => el.getBoundingClientRect().right > innerWidth).map(el => [el.className, el.getBoundingClientRect().right])))}`);
      await page.screenshot({ path: `${shots}/${width}-${name.replaceAll(' ', '-')}.png`, fullPage: true });
    }
    await page.getByRole('button', { name: 'Workspaces', exact: true }).click();
    await page.getByRole('button', { name: '+ New company', exact: true }).click();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `Company form overflow at ${width}`);
  }
  assert.deepEqual(errors, []);
  console.log(`PASS: directory, empty state, filter reset, error recovery, focus, danger styling and responsive screens. Screenshots: ${shots}`);
} finally { await browser.close(); }
