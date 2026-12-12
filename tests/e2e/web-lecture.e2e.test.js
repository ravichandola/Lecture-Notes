import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {EXT_DIR} from './ext-dir.js';

const PAGE = 'http://lectures.test/course/graphs?lesson=2';
const CAPTIONS = `WEBVTT

00:00.000 --> 00:01.000
A graph is a set of nodes joined by edges.

00:01.000 --> 00:02.000
Breadth first search visits the closest nodes first.

00:02.000 --> 00:03.000
A queue holds the nodes still to be visited.
`;

/** A short silent clip, recorded in the browser so the repository holds no video file. */
async function recordClip(page) {
  return Buffer.from(
    await page.evaluate(async () => {
      const canvas = Object.assign(document.createElement('canvas'), {width: 320, height: 180});
      const g = canvas.getContext('2d');
      const recorder = new MediaRecorder(canvas.captureStream(15), {mimeType: 'video/webm'});
      const chunks = [];
      recorder.ondataavailable = event => chunks.push(event.data);
      recorder.start(100);
      for (let i = 0; i < 15; i++) {
        g.fillStyle = i % 2 ? '#fff' : '#999';
        g.fillRect(0, 0, 320, 180);
        await new Promise(resolve => setTimeout(resolve, 200));
      }
      await new Promise(resolve => {
        recorder.onstop = resolve;
        recorder.stop();
      });
      const bytes = new Uint8Array(await new Blob(chunks).arrayBuffer());
      return btoa(String.fromCharCode(...bytes));
    }),
    'base64',
  );
}

test(
  'a captioned video on any other site becomes a lecture once the extension has page access',
  {timeout: 60000},
  async () => {
    const profile = mkdtempSync(join(tmpdir(), 'ln-web-'));
    const extension = mkdtempSync(join(tmpdir(), 'ln-web-ext-'));
    for (const name of ['manifest.json', 'build', 'extension', 'icons', 'shared', 'panel.html', 'study.html']) {
      cpSync(join(EXT_DIR, name), join(extension, name), {recursive: true});
    }
    // A test cannot click the toolbar icon, which is what grants `activeTab`. Grant the fixture origin instead.
    const manifest = JSON.parse(readFileSync(join(extension, 'manifest.json'), 'utf8'));
    manifest.host_permissions.push('http://lectures.test/*');
    writeFileSync(join(extension, 'manifest.json'), JSON.stringify(manifest));

    const context = await chromium.launchPersistentContext(profile, {
      channel: 'chromium',
      headless: true,
      args: ['--disable-extensions-except=' + extension, '--load-extension=' + extension, '--no-sandbox'],
    });
    try {
      const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
      const base = 'chrome-extension://' + new URL(worker.url()).host;
      const lecture = await context.newPage();
      const clip = await recordClip(lecture);
      await context.route('http://lectures.test/**', route => {
        const {pathname} = new URL(route.request().url());
        if (pathname === '/clip.webm') return route.fulfill({contentType: 'video/webm', body: clip});
        if (pathname === '/captions.vtt') return route.fulfill({contentType: 'text/vtt', body: CAPTIONS});
        return route.fulfill({
          contentType: 'text/html',
          body:
            '<!doctype html><title>Site</title><h1>Graph traversal</h1>' +
            '<video src="/clip.webm" width="320" height="180" muted><track kind="captions" srclang="en" src="/captions.vtt"></video>',
        });
      });
      await lecture.goto(PAGE);
      await lecture.waitForFunction(() => document.querySelector('video').readyState >= 1);

      const panel = await context.newPage();
      await panel.goto(base + '/extension/pages/panel.html');
      await lecture.bringToFront();
      // Highlights cover only what has been watched, so play it. The track starts disabled: the adapter loads it.
      await lecture.evaluate(() => document.querySelector('video').play());
      await panel.waitForFunction(() => document.body.innerText.includes('Graph traversal'), undefined, {
        timeout: 15000,
      });
      await panel.waitForFunction(() => document.body.innerText.includes('Breadth first search'), undefined, {
        timeout: 15000,
      });

      // Saved under the page's address, and reopenable from the Studio.
      await panel.waitForFunction(
        async id => {
          const db = await new Promise(resolve => {
            const open = indexedDB.open('lecture-notes');
            open.onsuccess = () => resolve(open.result);
          });
          const rows = await new Promise(resolve => {
            const request = db.transaction('lectures').objectStore('lectures').index('video').getAll(id);
            request.onsuccess = () => resolve(request.result);
          });
          db.close();
          return rows.length > 0;
        },
        'web:' + PAGE,
        {timeout: 15000},
      );
      const study = await context.newPage();
      await study.goto(base + '/extension/pages/study.html?video=' + encodeURIComponent('web:' + PAGE));
      await study
        .getByRole('link', {name: /Open video|Resume at/})
        .first()
        .waitFor();
      assert.equal(
        await study
          .getByRole('link', {name: /Open video|Resume at/})
          .first()
          .getAttribute('href'),
        PAGE,
      );
    } finally {
      await context.close();
      rmSync(profile, {recursive: true, force: true});
      rmSync(extension, {recursive: true, force: true});
    }
  },
);
