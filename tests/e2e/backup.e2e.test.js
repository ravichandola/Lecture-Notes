import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, rmSync, writeFileSync, mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {launchExtension} from './fixtures.js';

const PAGE = '/extension/pages/backup.html';

async function open(context, path) {
  const [worker] = context.serviceWorkers().length
    ? context.serviceWorkers()
    : [await context.waitForEvent('serviceworker')];
  const page = await context.newPage();
  await page.goto(new URL(path, worker.url()).href);
  return page;
}

test(
  'a backup from one install restores lectures, screenshots, playlists and progress into a new one',
  {timeout: 90000},
  async () => {
    const folder = mkdtempSync(join(tmpdir(), 'ns-backup-'));
    const file = join(folder, 'backup.ndjson');
    const old = await launchExtension(join(folder, 'old'));
    const fresh = await launchExtension(join(folder, 'new'));
    try {
      const source = await open(old, PAGE);
      await source.evaluate(async () => {
        const {writeHistory} = await import('/build/history.js');
        await writeHistory('moved', [
          ['title', 'Graphs'],
          ['frame:12', {start: 12, image: 'data:image/png;base64,AAAA'}],
        ]);
        const open = () =>
          new Promise(resolve => {
            const request = indexedDB.open('notestream-playlists', 1);
            request.onupgradeneeded = () => {
              request.result.createObjectStore('playlists', {keyPath: 'id'});
              request.result.createObjectStore('videos', {keyPath: 'videoId'});
            };
            request.onsuccess = () => resolve(request.result);
          });
        const db = await open();
        await new Promise(resolve => {
          const tx = db.transaction('playlists', 'readwrite');
          tx.objectStore('playlists').put({
            id: 'p1',
            title: 'Algorithms',
            source: 'manual',
            createdAt: 1,
            updatedAt: 1,
            items: [{videoId: 'moved', title: 'Graphs', addedAt: 1}],
          });
          tx.oncomplete = resolve;
        });
        await chrome.storage.local.set({
          notestreamReview: {newPerDay: 7},
          notestreamWorkspaceSession: {tokens: 'secret'},
        });
        localStorage.setItem('notestream-player-prefs', '{"speed":2}');
      });
      const download = source.waitForEvent('download');
      await source.getByRole('button', {name: 'Download backup'}).click();
      await (await download).saveAs(file);
      assert.doesNotMatch(
        readFileSync(file, 'utf8'),
        /secret|notestreamWorkspaceSession/,
        'sign-in tokens stay behind',
      );

      const target = await open(fresh, PAGE);
      const cut = join(folder, 'cut.ndjson');
      writeFileSync(cut, readFileSync(file, 'utf8').split('\n').slice(0, 2).join('\n'));
      await target.locator('input[type=file]').setInputFiles(cut);
      await target.getByRole('alert').waitFor();
      const read = () =>
        target.evaluate(async () => {
          const {readHistory} = await import('/build/history.js');
          return {
            parts: (await readHistory('moved')).map(record => record.part).sort(),
            setting: (await chrome.storage.local.get('notestreamReview')).notestreamReview,
            prefs: localStorage.getItem('notestream-player-prefs'),
          };
        });
      assert.deepEqual((await read()).parts, [], 'a cut-off file writes nothing');

      await target.locator('input[type=file]').setInputFiles(file);
      await target.getByText('Restored 1 lecture and 1 playlist.').waitFor();
      assert.deepEqual(await read(), {parts: ['frame:12', 'title'], setting: {newPerDay: 7}, prefs: '{"speed":2}'});

      await target.locator('input[type=file]').setInputFiles(file);
      await target.getByText('1 lecture already here, left unchanged.').waitFor();
    } finally {
      await old.close();
      await fresh.close();
      rmSync(folder, {recursive: true, force: true});
    }
  },
);
