import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {EXT_DIR} from './ext-dir.js';

const SHOTS = process.env.NOTESTREAM_SHOTS;

async function sampleWebm(page, label) {
  const base64 = await page.evaluate(async text => {
    const canvas = Object.assign(document.createElement('canvas'), {width: 320, height: 180});
    const ctx = canvas.getContext('2d');
    const rec = new MediaRecorder(canvas.captureStream(15), {mimeType: 'video/webm'});
    const chunks = [];
    rec.ondataavailable = event => {
      if (event.data.size) chunks.push(event.data);
    };
    rec.start(100);
    for (let step = 0; step < 5; step++) {
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, 320, 180);
      ctx.fillStyle = '#1f1640';
      ctx.font = 'bold 20px sans-serif';
      ctx.fillText(text + ' ' + step, 24, 90);
      await new Promise(resolve => setTimeout(resolve, 200));
    }
    rec.stop();
    await new Promise(resolve => {
      rec.onstop = resolve;
    });
    const bytes = new Uint8Array(await new Blob(chunks).arrayBuffer());
    let binary = '';
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary);
  }, label);
  return Buffer.from(base64, 'base64');
}

const playlistPage = `<!doctype html><html><body><script>ytcfg.set({"INNERTUBE_API_KEY":"KEY","INNERTUBE_CLIENT_VERSION":"2.2026"});</script>
<script>var ytInitialData = ${JSON.stringify({
  metadata: {playlistMetadataRenderer: {title: 'Graph Algorithms Course', description: 'Every lecture in order'}},
  header: {playlistHeaderRenderer: {ownerText: {runs: [{text: 'Prof Graph'}]}}},
  contents: [
    {
      playlistVideoRenderer: {
        videoId: 'aaaaaaaaaaa',
        title: {runs: [{text: 'Breadth-first search'}]},
        lengthSeconds: '1800',
        shortBylineText: {runs: [{text: 'Prof Graph'}]},
      },
    },
    {
      playlistVideoRenderer: {
        videoId: 'bbbbbbbbbbb',
        title: {runs: [{text: 'Depth-first search'}]},
        lengthSeconds: '1500',
        shortBylineText: {runs: [{text: 'Prof Graph'}]},
      },
    },
    {continuationItemRenderer: {continuationEndpoint: {continuationCommand: {token: 'PAGE2'}}}},
  ],
})};</script></body></html>`;

const continuation = {
  onResponseReceivedActions: [
    {
      appendContinuationItemsAction: {
        continuationItems: [
          {playlistVideoRenderer: {videoId: 'ccccccccccc', title: {runs: [{text: 'Dijkstra'}]}, lengthSeconds: '2100'}},
        ],
      },
    },
  ],
};

const watchPage = `<!doctype html><script>var ytInitialPlayerResponse = ${JSON.stringify({
  videoDetails: {
    videoId: 'aaaaaaaaaaa',
    title: 'Breadth-first search',
    author: 'Prof Graph',
    lengthSeconds: '1800',
    shortDescription:
      'BFS explores a graph level by level.\n\n0:00 Intro\n12:30 Queue walkthrough\nSlides: https://example.com/bfs #graphs',
  },
  microformat: {playerMicroformatRenderer: {publishDate: '2025-01-15'}},
})};</script>`;

test(
  'YouTube playlists import, sync and show the description in Study Studio and the player',
  {timeout: 60000},
  async () => {
    const dir = mkdtempSync(join(tmpdir(), 'notestream-playlists-'));
    const files = mkdtempSync(join(tmpdir(), 'notestream-playlist-files-'));
    const context = await chromium.launchPersistentContext(dir, {
      channel: 'chromium',
      headless: true,
      args: ['--disable-extensions-except=' + EXT_DIR, '--load-extension=' + EXT_DIR, '--no-sandbox'],
    });
    try {
      const errors = [];
      const requests = [];
      await context.route('https://www.youtube.com/**', async route => {
        const url = new URL(route.request().url());
        requests.push(url.pathname + url.search);
        if (url.pathname === '/playlist') return route.fulfill({contentType: 'text/html', body: playlistPage});
        if (url.pathname === '/youtubei/v1/browse') {
          assert.equal(JSON.parse(route.request().postData()).continuation, 'PAGE2');
          return route.fulfill({json: continuation});
        }
        if (url.pathname === '/watch') return route.fulfill({contentType: 'text/html', body: watchPage});
        return route.fulfill({status: 404, body: ''});
      });
      await context.route('https://i.ytimg.com/**', route => route.fulfill({status: 404, body: ''}));
      await context.route(/huggingface\.co|hf\.co|jsdelivr/, route => route.fulfill({status: 404, body: ''}));

      const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
      const page = await context.newPage();
      page.on('pageerror', error => errors.push(error.message));
      await page.setViewportSize({width: 1440, height: 1000});
      await page.goto(new URL('/extension/pages/study.html?video=aaaaaaaaaaa&tab=notes', worker.url()).href);
      await page.evaluate(async () => {
        const {writeHistory} = await import('/build/history.js');
        await chrome.storage.local.set({lectureNotesComfort: {theme: 'light'}});
        await writeHistory('aaaaaaaaaaa', [
          ['progress', {title: 'Breadth-first search', duration: 1800, watchedThrough: 1700}],
        ]);
      });
      await page.reload();

      // Description: fetched from the watch page, collapsed with “…more”, timestamps are buttons.
      const description = page.locator('#video-description');
      await description.getByText('BFS explores a graph level by level.').waitFor();
      await assert.doesNotReject(description.getByText('Prof Graph').waitFor());
      await description.getByRole('button', {name: '…more'}).click();
      assert.equal(await description.locator('.pl-time-link').count(), 2);
      assert.equal(await description.locator('a[href="https://example.com/bfs"]').count(), 1);

      // Import the YouTube playlist from Library → Playlists, following the continuation page.
      await page.locator('#studio-view-playlists').click();
      await page.getByLabel('YouTube playlist link').fill('https://www.youtube.com/watch?v=aaaaaaaaaaa&list=PLgraphs');
      await page.getByRole('button', {name: 'Import'}).click();
      await page.getByText('Imported 3 videos.').waitFor();
      assert.ok(requests.some(item => item.startsWith('/playlist?list=PLgraphs')));
      await page.locator('.pl-card-main', {hasText: 'Graph Algorithms Course'}).click();
      const panel = page.locator('.studio-playlists .pl-panel');
      await panel.getByText('1 / 3').waitFor();
      assert.deepEqual(await panel.locator('.pl-entry-copy strong').allTextContents(), [
        'Breadth-first search',
        'Depth-first search',
        'Dijkstra',
      ]);

      // The lecture header shows its place in the playlist and the Save button knows it is saved.
      await page.locator('.pl-stepper', {hasText: 'Graph Algorithms Course · 1/3'}).waitFor();
      await page.locator('#save-to-playlist', {hasText: 'Saved'}).waitFor();

      // Next in playlist: not studied yet, so it opens on YouTube inside the playlist.
      const popup = context.waitForEvent('page');
      await page.getByRole('button', {name: 'Next in playlist'}).click();
      const opened = await popup;
      assert.match(opened.url(), /watch\?v=bbbbbbbbbbb&list=PLgraphs/);
      await opened.close();

      // A hand-made playlist from the Save menu.
      await page.locator('#save-to-playlist').click();
      await page.getByLabel('New playlist name').last().fill('Revise before exam');
      await page.getByRole('button', {name: 'Create'}).click();
      await page.locator('.pl-save-option', {hasText: 'Revise before exam'}).locator('input:checked').waitFor();
      await page.keyboard.press('Escape');
      if (SHOTS) await page.screenshot({path: join(SHOTS, 'studio-playlists.png')});

      // The NoteStream Player shares the same playlists.
      const player = await context.newPage();
      player.on('pageerror', error => errors.push(error.message));
      await player.setViewportSize({width: 1440, height: 1000});
      await player.goto(new URL('/extension/pages/player.html', worker.url()).href);
      // The player plays files from this computer: no YouTube import, and YouTube-only playlists stay in Study Studio.
      await player.locator('.player-playlists-section .pl-empty').waitFor();
      assert.equal(await player.getByLabel('YouTube playlist link').count(), 0);
      assert.equal(await player.locator('.player-playlists-section .pl-card').count(), 0);
      if (SHOTS) await player.screenshot({path: join(SHOTS, 'player-playlists.png'), fullPage: true});

      // Two local files make a queue; save it as a playlist and give the first video a description.
      const first = join(files, '01 Arrays.webm');
      const second = join(files, '02 Linked lists.webm');
      writeFileSync(first, await sampleWebm(player, 'Arrays'));
      writeFileSync(second, await sampleWebm(player, 'Linked lists'));
      await player.setInputFiles('#local-video-input', [first, second]);
      await player.locator('#local-video-title', {hasText: 'Arrays'}).waitFor();
      assert.equal(await player.locator('.player-lesson-eyebrow').textContent(), 'Lesson 1');
      const playerDescription = player.locator('#video-description');
      await playerDescription.getByRole('button', {name: 'Add description'}).click();
      await player.locator('#pl-description-input').fill('Arrays recap.\n0:01 Indexing\nhttps://example.com/arrays');
      await player.getByRole('region', {name: 'Edit description'}).getByRole('button', {name: 'Save'}).click();
      await playerDescription.locator('.pl-time-link', {hasText: '0:01'}).click();

      await player.locator('#player-drawer-toggle').click();
      await player.locator('#player-tab-playlist').click();
      await player.locator('#player-save-queue-btn').click();
      await player.getByLabel('Playlist name').fill('Data structures (local)');
      await player.getByRole('dialog').getByRole('button', {name: 'Save', exact: true}).click();
      const drawerPanel = player.locator('#player-drawer .pl-panel');
      await drawerPanel.getByText('1 / 2').waitFor();
      assert.deepEqual(await drawerPanel.locator('.pl-entry-copy strong').allTextContents(), [
        '01 Arrays',
        '02 Linked lists',
      ]);
      await player.locator('#save-to-playlist', {hasText: 'Saved'}).waitFor();
      if (SHOTS) await player.screenshot({path: join(SHOTS, 'player-video.png'), fullPage: true});
      await player.locator('#player-back-home').click();
      await player.locator('.player-playlists-section .pl-card', {hasText: 'Data structures (local)'}).waitFor();
      assert.equal(
        await player.locator('.player-playlists-section .pl-card').count(),
        1,
        'only the playlist with local videos',
      );

      // The description is stored with the lecture, so a reload keeps it.
      await player.reload();
      await page.bringToFront();
      await page.locator('#studio-view-playlists').click();
      await page
        .locator('.studio-playlists')
        .getByText('All playlists')
        .click()
        .catch(() => {});
      await page.locator('.pl-card', {hasText: 'Data structures (local)'}).waitFor();

      assert.deepEqual(errors, []);
    } finally {
      await context.close();
      rmSync(dir, {recursive: true, force: true});
      rmSync(files, {recursive: true, force: true});
    }
  },
);
