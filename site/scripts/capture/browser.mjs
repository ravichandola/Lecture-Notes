// Starts Chromium with the unpacked extension (dist/extension), and fakes the Gemini API
// so "Ask" screenshots show a real-looking answer without a key or network.
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {chromium} from 'playwright-core';

const GEMINI_ANSWER = {
  found: true,
  segments: [
    {
      text: 'Binary search is O(log n) because every comparison with the middle element discards half of the remaining range.',
      cues: [1],
    },
    {
      text: 'After k steps only n / 2^k items are left, so it finishes when k = log2(n) — about 20 steps for a million items.',
      cues: [2],
    },
  ],
};

/**
 * @param {string} extensionDir folder that holds manifest.json
 * @returns {{ context, base: string, close: () => Promise<void> }} base is the chrome-extension://<id>/ URL
 */
export async function openExtension(extensionDir) {
  const profile = mkdtempSync(join(tmpdir(), 'ns-site-'));
  const context = await chromium.launchPersistentContext(profile, {
    channel: 'chromium',
    headless: true,
    args: ['--disable-extensions-except=' + extensionDir, '--load-extension=' + extensionDir, '--no-sandbox'],
  });
  await context.route('https://generativelanguage.googleapis.com/**', route =>
    route.fulfill({
      json: {candidates: [{content: {parts: [{text: JSON.stringify(GEMINI_ANSWER)}]}}]},
    }),
  );
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  return {
    context,
    base: new URL('/', worker.url()).href,
    close: async () => {
      await context.close();
      rmSync(profile, {recursive: true, force: true});
    },
  };
}

/** Opens an extension page at a fixed size, with optional-permission prompts auto-approved. */
export async function newPage(context, width = 1440, height = 900) {
  const page = await context.newPage();
  await page.addInitScript(() => {
    chrome.permissions.request = async () => true;
    chrome.permissions.contains = async () => true;
  });
  await page.setViewportSize({width, height});
  return page;
}
