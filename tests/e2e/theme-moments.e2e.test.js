import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {EXT_DIR} from './ext-dir.js';

async function makeVideo(page, path, seconds = 3) {
  const base64 = await page.evaluate(async seconds => {
    const canvas = Object.assign(document.createElement('canvas'), {width: 320, height: 180});
    const g = canvas.getContext('2d');
    const rec = new MediaRecorder(canvas.captureStream(15), {mimeType: 'video/webm'});
    const chunks = [];
    rec.ondataavailable = event => {
      if (event.data.size) chunks.push(event.data);
    };
    rec.start(100);
    for (let i = 0; i < seconds * 5; i++) {
      g.fillStyle = i % 2 ? '#fff' : '#eee';
      g.fillRect(0, 0, 320, 180);
      g.fillStyle = '#111';
      g.fillText('Slide ' + i, 20, 90);
      await new Promise(resolve => setTimeout(resolve, 200));
    }
    rec.stop();
    await new Promise(resolve => {
      rec.onstop = resolve;
    });
    const bytes = new Uint8Array(await new Blob(chunks, {type: 'video/webm'}).arrayBuffer());
    let binary = '';
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary);
  }, seconds);
  writeFileSync(path, Buffer.from(base64, 'base64'));
}

async function applyTheme(page, category, name) {
  await page.locator('#theme-studio-open').click();
  await page.getByRole('button', {name: category, exact: true}).click();
  await page.getByRole('button', {name: `Preview ${name}`, exact: true}).click();
  await page.locator('#theme-apply').click();
}

async function loadAndPlay(page, videoPath) {
  await page.setInputFiles('#local-video-input', videoPath);
  // A recorded WebM has no duration until the player's seek-to-the-end probe finishes. Playing before that
  // leaves the length unknown, so only the 100% milestone could fire.
  await page.waitForFunction(
    () => {
      const video = document.getElementById('local-video-element');
      return video?.readyState >= 2 && Number.isFinite(video.duration) && !video.seeking;
    },
    undefined,
    {timeout: 10000},
  );
  await page.evaluate(() => {
    const video = document.getElementById('local-video-element');
    video.currentTime = 0;
    return video.play();
  });
}

test(
  'Theme moments: milestone celebrations, themed end screen, study action and the motivation switch',
  {timeout: 90000},
  async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ln-moments-'));
    const work = mkdtempSync(join(tmpdir(), 'ln-moments-files-'));
    const videoPath = join(work, 'lecture.webm');
    mkdirSync('output', {recursive: true});
    const context = await chromium.launchPersistentContext(dir, {
      channel: 'chromium',
      headless: true,
      viewport: {width: 1280, height: 800},
      args: [
        '--disable-extensions-except=' + EXT_DIR,
        '--load-extension=' + EXT_DIR,
        '--no-sandbox',
        '--autoplay-policy=no-user-gesture-required',
      ],
    });
    try {
      const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
      const base = `chrome-extension://${new URL(worker.url()).host}`;
      const player = await context.newPage();
      const errors = [];
      player.on('pageerror', error => errors.push(error.message));
      await player.goto(base + '/extension/pages/player.html');
      await makeVideo(player, videoPath);

      await applyTheme(player, 'Cinema & Fandom', 'Starlight Voyage');
      await player.locator('[data-effects="full"]').click();
      await player.keyboard.press('Escape');
      assert.equal(await player.locator('html').getAttribute('data-press'), 'pulse');

      // Collect every celebration as it happens (toasts are brief and particles are removed after ~1 s).
      await player.evaluate(() => {
        window.__moments = [];
        new MutationObserver(() => {
          const toast = document.querySelector('.theme-moment-toast.is-visible');
          const text = toast?.textContent ?? '';
          const particles = document.querySelectorAll('.theme-moments .fx-p').length;
          const last = window.__moments.at(-1);
          if (text && (!last || last.text !== text)) window.__moments.push({text, particles});
          else if (last && particles > last.particles) last.particles = particles;
        }).observe(document.body, {subtree: true, childList: true, attributes: true, attributeFilter: ['class']});
      });

      await loadAndPlay(player, videoPath);
      await player.locator('#player-end-screen').waitFor({timeout: 15000});
      const moments = await player.evaluate(() => window.__moments);
      const texts = moments.map(m => m.text);
      assert.ok(
        texts.some(t => t.includes('25% watched')),
        'quarter milestone: ' + texts.join(' | '),
      );
      assert.ok(texts.some(t => t.includes('Halfway there')));
      assert.ok(
        texts.some(t => t.includes('Mission complete')),
        'theme flavoured completion',
      );
      assert.ok(
        moments.every(m => m.particles > 0),
        'each celebration bursts particles at Full',
      );
      assert.equal(new Set(texts).size, texts.length, 'no milestone repeats');
      assert.equal(await player.locator('.player-milestone-tick.is-reached').count(), 3);
      assert.equal(await player.locator('.theme-moment-toast').getAttribute('role'), 'status');
      assert.equal(await player.locator('.theme-moments').getAttribute('aria-hidden'), 'true');
      assert.equal(await player.locator('.theme-moments').evaluate(el => getComputedStyle(el).pointerEvents), 'none');

      // Themed end screen with recap and a way into Study Studio.
      const end = player.locator('#player-end-screen');
      assert.match(await end.innerText(), /Mission complete[\s\S]*Knowledge charged to full power/i);
      assert.ok((await end.locator('.player-end-recap li').count()) >= 1);
      const accent = await player.evaluate(() =>
        getComputedStyle(document.documentElement).getPropertyValue('--skin-accent').trim(),
      );
      const studyButton = end.getByRole('button', {name: 'Review in Study Studio'});
      assert.equal(
        await studyButton.evaluate(el => getComputedStyle(el).backgroundColor),
        await player.evaluate(hex => {
          const probe = document.createElement('span');
          probe.style.color = hex;
          document.body.append(probe);
          const value = getComputedStyle(probe).color;
          probe.remove();
          return value;
        }, accent),
      );
      // XP: three milestones (3 × 5), the finish (20) and the "watch" quest (15) = 50 XP → level 2, plus the first-finish achievement.
      await player.locator('#xp-badge', {hasText: 'Lv 2'}).waitFor({timeout: 5000});
      assert.match(await player.locator('#xp-badge').getAttribute('aria-label'), /Level 2, 0 of 150 XP.*1-day streak/);
      await player.waitForTimeout(1300);
      await player.screenshot({path: 'output/theme-moments-end-screen.png'});
      await player.locator('#xp-badge').click();
      assert.equal(await player.locator('[data-achievement="first-finish"]').getAttribute('data-unlocked'), 'true');
      assert.equal(await player.locator('[data-achievement="quiz-ace"]').getAttribute('data-unlocked'), 'false');
      await player.screenshot({path: 'output/theme-xp-card.png'});
      await player.keyboard.press('Escape');
      const [study] = await Promise.all([context.waitForEvent('page'), studyButton.click()]);
      await study.waitForLoadState('domcontentloaded');
      assert.match(study.url(), /study\.html\?video=local%3A[^&]+&tab=notes/);
      await study.locator('#xp-badge', {hasText: 'Lv 2'}).waitFor({timeout: 5000});
      await study.close();

      // Motivation off: a fresh viewing celebrates nothing.
      await player.reload();
      await player.locator('#theme-studio-open').click();
      // Sound settings: one row per moment, each with its own switch and volume, saved with the theme prefs.
      await player.locator('#theme-sounds').check();
      assert.equal(await player.locator('[data-sound-event]').count(), 5);
      await player.locator('#theme-sound-xp').uncheck();
      await player.locator('#theme-sound-pack').selectOption('taiko');
      await player.locator('.sound-settings').screenshot({path: 'output/theme-sound-settings.png'});
      const comfortPrefs = await player.evaluate(
        async () => (await chrome.storage.local.get('lectureNotesComfort')).lectureNotesComfort,
      );
      assert.equal(comfortPrefs.sound.events.xp.on, false);
      assert.equal(comfortPrefs.sound.events.reward.on, true);
      assert.equal(comfortPrefs.sound.pack, 'taiko');
      await player.locator('#theme-sounds').uncheck();
      await player.locator('#theme-motivation').uncheck();
      await player.keyboard.press('Escape');
      await player.evaluate(() => {
        window.__toasts = 0;
        new MutationObserver(() => {
          if (document.querySelector('.theme-moment-toast.is-visible')) window.__toasts++;
        }).observe(document.body, {subtree: true, childList: true, attributes: true});
      });
      await loadAndPlay(player, videoPath);
      await player.locator('#player-end-screen').waitFor({timeout: 15000});
      assert.equal(await player.evaluate(() => window.__toasts), 0);
      assert.equal(await player.locator('#xp-badge').count(), 0, 'XP is hidden with the motivational extras');
      const stored = await player.evaluate(
        async () => (await chrome.storage.local.get('notestreamProgress2')).notestreamProgress2,
      );
      assert.equal(stored.xp, 50, 'no XP was earned while hidden');
      assert.equal(stored.quests.planned, true, 'quests were planned from the IndexedDB review load');
      assert.equal(stored.quests.items[0].kind, 'watch', 'no cards yet: the recall slot asks to watch');
      assert.ok(stored.quests.items[0].doneAt, 'watching completed it');
      assert.equal(stored.backfilled, true);
      await player.locator('#xp-show').click();
      await player.locator('#xp-badge').waitFor({timeout: 5000});
      assert.equal(await player.locator('#xp-show').count(), 0, 'Show XP brings the badge back in place of the chip');
      assert.equal(await player.locator('#theme-motivation').isChecked(), true, 'the Themes switch follows');
      assert.deepEqual(errors, []);
    } finally {
      await context.close();
      rmSync(dir, {recursive: true, force: true});
      rmSync(work, {recursive: true, force: true});
    }
  },
);
