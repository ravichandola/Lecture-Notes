import test from 'node:test';
import assert from 'node:assert/strict';
import {chromium} from 'playwright-core';
import {mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {EXT_DIR} from './ext-dir.js';

async function createSampleWebm(page, outputPath) {
  const base64 = await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 320;
    canvas.height = 180;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 320, 180);
    ctx.fillStyle = '#1f1640';
    ctx.font = 'bold 20px sans-serif';
    ctx.fillText('Local Lecture Slide', 32, 90);
    ctx.strokeStyle = '#5c32df';
    ctx.lineWidth = 4;
    ctx.strokeRect(18, 36, 284, 108);

    const stream = canvas.captureStream(15);
    const rec = new MediaRecorder(stream, {mimeType: 'video/webm'});
    const chunks = [];
    rec.ondataavailable = event => {
      if (event.data.size) chunks.push(event.data);
    };
    rec.start(100);
    for (let step = 0; step < 6; step++) {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, 320, 180);
      ctx.fillStyle = '#1f1640';
      ctx.font = 'bold 20px sans-serif';
      ctx.fillText(`Local Lecture Slide ${step + 1}`, 24, 90);
      ctx.strokeStyle = '#5c32df';
      ctx.lineWidth = 4;
      ctx.strokeRect(18, 36, 284, 108);
      await new Promise(resolve => setTimeout(resolve, 200));
    }
    rec.stop();
    await new Promise(resolve => {
      rec.onstop = resolve;
    });

    const blob = new Blob(chunks, {type: 'video/webm'});
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let binary = '';
    for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    return btoa(binary);
  });
  writeFileSync(outputPath, Buffer.from(base64, 'base64'));
}

test(
  'Local video player E2E: opens from panel, plays video, uploads VTT, switches AI engine, captures screenshot, seeks & generates notes',
  {timeout: 90000},
  async () => {
    const userDataDir = mkdtempSync(join(tmpdir(), 'ln-local-e2e-'));
    const workDir = mkdtempSync(join(tmpdir(), 'ln-local-files-'));
    const videoPath = join(workDir, 'sample-lecture.webm');
    const vttPath = join(workDir, 'sample-lecture.vtt');

    writeFileSync(
      vttPath,
      `WEBVTT\n\n00:00:00.000 --> 00:00:02.000\nLocal playback works cleanly inside Chrome.\n\n00:00:02.000 --> 00:00:05.000\nMulti-line lecture transcripts wrap neatly without overlapping the next timestamped row inside the sidebar.\n`,
    );

    const context = await chromium.launchPersistentContext(userDataDir, {
      channel: 'chromium',
      headless: true,
      args: ['--disable-extensions-except=' + EXT_DIR, '--load-extension=' + EXT_DIR, '--no-sandbox'],
    });

    await context.route('https://generativelanguage.googleapis.com/**', async route => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      topics: [
                        {
                          heading: 'Local Playback Basics',
                          explanation:
                            'Local videos play in an extension tab with **instant** caption and screenshot sync.',
                          cue: 0,
                          points: [{text: 'Subtitles load cleanly from VTT files.', cue: 0}],
                        },
                      ],
                    }),
                  },
                ],
              },
            },
          ],
        }),
      });
    });

    try {
      let [sw] = context.serviceWorkers();
      if (!sw) sw = await context.waitForEvent('serviceworker', {timeout: 15000});
      const extId = new URL(sw.url()).host;

      await context.addInitScript(() => {
        if (globalThis.chrome?.permissions) {
          globalThis.chrome.permissions.request = async () => true;
          globalThis.chrome.permissions.contains = async () => true;
        }
      });

      const panelPage = await context.newPage();
      await panelPage.goto(`chrome-extension://${extId}/extension/pages/panel.html`, {waitUntil: 'domcontentloaded'});
      await panelPage.waitForSelector('#open-local-video-hero', {timeout: 10000});

      const [playerPage] = await Promise.all([
        context.waitForEvent('page', {timeout: 10000}),
        panelPage.click('#open-local-video-hero'),
      ]);
      await playerPage.waitForLoadState('domcontentloaded');
      assert.ok(playerPage.url().startsWith(`chrome-extension://${extId}/extension/pages/player.html`));

      await createSampleWebm(playerPage, videoPath);
      await playerPage.setInputFiles('#local-video-input', videoPath);
      await playerPage.waitForSelector('#local-video-element', {timeout: 10000});
      await playerPage.waitForFunction(
        () => {
          const video = document.getElementById('local-video-element');
          return video && video.readyState >= 2;
        },
        undefined,
        {timeout: 10000},
      );

      // Without Gemini key -> defaults to Local Whisper engine; redundant speed/shortcut/transcribe buttons are removed.
      assert.equal(await playerPage.getAttribute('#transcript-status-text', 'data-engine'), 'whisper');
      assert.equal(await playerPage.locator('#ai-transcribe-btn').count(), 0);
      assert.equal(await playerPage.locator('.player-speed-group').count(), 0);
      assert.equal(await playerPage.locator('.player-hint').count(), 0);

      // Upload VTT transcript.
      await playerPage.setInputFiles('#local-subtitle-input', vttPath);
      await playerPage.waitForFunction(
        () => /2 lines · from your subtitle file/.test(document.getElementById('transcript-status-text')?.title || ''),
        undefined,
        {timeout: 10000},
      );

      // Rename the video in place: Enter saves, Escape cancels.
      await playerPage.click('#player-rename-btn');
      await playerPage.fill('#player-title-input', 'Recursion basics');
      await playerPage.press('#player-title-input', 'Enter');
      await playerPage.locator('#local-video-title', {hasText: 'Recursion basics'}).waitFor();
      await playerPage.click('#player-rename-btn');
      await playerPage.fill('#player-title-input', 'Throwaway');
      await playerPage.press('#player-title-input', 'Escape');
      assert.equal(await playerPage.textContent('#local-video-title'), 'Recursion basics');

      // Connect Gemini key in side panel -> player AI engine switches to Gemini and notes generate.
      await panelPage.bringToFront();
      await panelPage.evaluate(async () => {
        await globalThis.chrome.storage.session.set({geminiKey: 'e2e-local-key'});
      });
      await playerPage.waitForFunction(
        () => document.getElementById('transcript-status-text')?.dataset.engine === 'gemini',
        undefined,
        {timeout: 10000},
      );

      // Bring player tab active so side panel tracks it: while paused no notes generate; playing triggers real-time notes.
      await playerPage.bringToFront();
      await panelPage.reload({waitUntil: 'domcontentloaded'});
      await panelPage.waitForFunction(
        () => (document.getElementById('title')?.textContent || '').includes('Recursion basics'),
        undefined,
        {timeout: 10000},
      );
      await panelPage.waitForFunction(
        () => /Paused/.test(document.getElementById('empty-title')?.textContent || ''),
        undefined,
        {timeout: 5000},
      );
      assert.equal(await panelPage.locator('#notes .topic').count(), 0);
      await playerPage.click('#player-play-toggle');
      await panelPage.waitForFunction(
        () => (document.getElementById('notes')?.textContent || '').includes('Local Playback Basics'),
        undefined,
        {timeout: 15000},
      );

      await panelPage.click('#capture');
      await panelPage.waitForFunction(
        () => /Screenshot saved/.test(document.getElementById('frame-status')?.textContent || ''),
        undefined,
        {timeout: 10000},
      );
      await panelPage.waitForFunction(
        () => document.querySelectorAll('#notes .frame-media img').length >= 1,
        undefined,
        {timeout: 10000},
      );

      // Clicking a timestamp link seeks the local video tab.
      await panelPage.click('#notes .time');
      await playerPage.waitForFunction(
        () => {
          const video = document.getElementById('local-video-element');
          return video && Number.isFinite(video.currentTime);
        },
        undefined,
        {timeout: 5000},
      );

      // Enhanced YouTube-style player controls, theater mode, shortcuts, transcript search, and direct capture.
      await playerPage.bringToFront();
      await playerPage.waitForSelector('#player-play-toggle', {timeout: 5000});
      await playerPage.waitForSelector('#player-seek-bar', {timeout: 5000});

      // Side panel open-state synced over BroadcastChannel shows "Hide Side Panel" when panel is open.
      await playerPage.waitForFunction(
        () => /Hide Side Panel/.test(document.getElementById('player-open-panel')?.textContent || ''),
        undefined,
        {timeout: 5000},
      );

      // Narrow split-pane responsive check (520px): header actions & info-card buttons stay inside bounds.
      await playerPage.setViewportSize({width: 520, height: 720});
      const responsiveMetrics = await playerPage.evaluate(() => {
        const scrollWidth = document.documentElement.scrollWidth;
        const innerWidth = window.innerWidth;
        const card = document.querySelector('.player-info-card')?.getBoundingClientRect();
        const header = document.querySelector('.player-header')?.getBoundingClientRect();
        const cardOverflows = card
          ? Array.from(document.querySelectorAll('.player-transcript-actions button'))
              .filter(btn => btn.getBoundingClientRect().right > card.right + 0.5)
              .map(btn => ({id: btn.id, right: btn.getBoundingClientRect().right, cardRight: card.right}))
          : ['no-card'];
        const headerOverflows = header
          ? Array.from(document.querySelectorAll('.player-header-actions button'))
              .filter(btn => btn.getBoundingClientRect().right > header.right + 0.5)
              .map(btn => ({id: btn.id, right: btn.getBoundingClientRect().right, headerRight: header.right}))
          : ['no-header'];
        return {
          scrollWidth,
          innerWidth,
          cardOverflows,
          headerOverflows,
          ok: scrollWidth <= innerWidth + 1 && cardOverflows.length === 0 && headerOverflows.length === 0,
        };
      });
      assert.equal(responsiveMetrics.ok, true, JSON.stringify(responsiveMetrics));
      await playerPage.setViewportSize({width: 1280, height: 720});

      // Hover scrubber shows preview card once duration > 0 is resolved.
      await playerPage.waitForFunction(
        () => {
          const video = document.getElementById('local-video-element');
          return video && Number.isFinite(video.duration) && video.duration > 0.2;
        },
        undefined,
        {timeout: 5000},
      );
      await playerPage.locator('#player-seek-bar').hover();
      await playerPage.waitForSelector('.player-scrubber-preview', {timeout: 5000});

      // Theater mode & shortcuts overlay.
      await playerPage.click('#player-theater-toggle');
      await playerPage.waitForSelector('.player-shell.is-theater', {timeout: 5000});
      await playerPage.click('#player-shortcuts-btn');
      await playerPage.waitForSelector('#player-shortcuts-modal', {timeout: 5000});
      await playerPage.keyboard.press('Escape');

      // Left sliding drawer starts collapsed (aria-hidden) and pushes the stage beside it when opened.
      assert.equal(await playerPage.getAttribute('#player-drawer', 'aria-hidden'), 'true');
      await playerPage.click('#player-drawer-toggle');
      await playerPage.waitForFunction(
        () => document.getElementById('player-drawer')?.getAttribute('aria-hidden') === 'false',
        undefined,
        {timeout: 5000},
      );
      await playerPage.waitForFunction(
        () => {
          const drawer = document.getElementById('player-drawer')?.getBoundingClientRect();
          const workspace = document.querySelector('.player-workspace')?.getBoundingClientRect();
          return Boolean(drawer && workspace && drawer.width >= 300 && workspace.left >= drawer.right - 2);
        },
        undefined,
        {timeout: 5000},
      );

      // Verify tab order: Chapters -> Up next -> Transcript.
      const tabIds = await playerPage.evaluate(() =>
        Array.from(document.querySelectorAll('.player-sidebar-tabs button')).map(btn => btn.id),
      );
      assert.deepEqual(tabIds, ['player-tab-chapters', 'player-tab-playlist', 'player-tab-transcript']);

      // Synced transcript drawer search, click-to-seek, and non-overlapping cue row layout.
      await playerPage.click('#player-tab-transcript');
      await playerPage.fill('#player-transcript-search', 'cleanly');
      await playerPage.waitForSelector('.player-cue-row', {timeout: 5000});
      await playerPage.click('.player-cue-row');
      await playerPage.fill('#player-transcript-search', '');
      await playerPage.waitForFunction(() => document.querySelectorAll('.player-cue-row').length >= 2, undefined, {
        timeout: 5000,
      });
      const transcriptRowsOk = await playerPage.evaluate(() => {
        const rows = Array.from(document.querySelectorAll('.player-cue-row'));
        if (rows.length < 2) return false;
        for (let i = 0; i < rows.length; i++) {
          const rowRect = rows[i].getBoundingClientRect();
          const text = rows[i].querySelector('.player-cue-text');
          if (!text || rowRect.height < text.getBoundingClientRect().height - 0.5) return false;
          if (i > 0 && rowRect.top < rows[i - 1].getBoundingClientRect().bottom - 0.5) return false;
        }
        return true;
      });
      assert.equal(transcriptRowsOk, true);

      // Sidebar tabs and Up next queue fit inside sidebar bounds without horizontal overflow/clipping.
      await playerPage.click('#player-tab-playlist');
      await playerPage.waitForSelector('#player-add-queue-btn', {timeout: 5000});
      const sidebarLayoutOk = await playerPage.evaluate(() => {
        const aside = document.querySelector('.player-sidebar');
        const tabs = document.querySelector('.player-sidebar-tabs');
        if (!aside || !tabs) return false;
        const asideRect = aside.getBoundingClientRect();
        return Array.from(tabs.querySelectorAll('button')).every(btn => {
          const r = btn.getBoundingClientRect();
          return r.left >= asideRect.left && r.right <= asideRect.right + 0.5 && r.height < 48;
        });
      });
      assert.equal(sidebarLayoutOk, true);

      // Pressing Escape collapses the sliding drawer cleanly.
      await playerPage.keyboard.press('Escape');
      await playerPage.waitForFunction(
        () => document.getElementById('player-drawer')?.getAttribute('aria-hidden') === 'true',
        undefined,
        {timeout: 5000},
      );

      // Direct slide capture from player top bar adds timeline marker.
      await playerPage.click('#player-capture-btn');
      await playerPage.waitForSelector('.player-timeline-marker.is-frame', {timeout: 5000});

      // End of video shows YouTube-style Replay / Browse screen when queue has no next item.
      await playerPage.evaluate(() => {
        const video = document.getElementById('local-video-element');
        video?.dispatchEvent(new Event('ended'));
      });
      await playerPage.waitForSelector('#player-end-screen', {timeout: 5000});
      assert.equal(await playerPage.locator('#player-end-replay').count(), 1);
      assert.equal(await playerPage.locator('#player-end-pick-local').count(), 1);
      await playerPage.click('#player-end-replay');
      await playerPage.waitForSelector('#player-end-screen', {state: 'detached', timeout: 5000});

      // Settings popover: drill down to Playback speed, pick 1.5x, toggle switch, dismiss with Escape.
      await playerPage.click('#player-settings-btn');
      await playerPage.waitForSelector('#player-settings-menu', {timeout: 5000});
      await playerPage.locator('#player-settings-menu button', {hasText: 'Playback speed'}).click();
      await playerPage.locator('#player-settings-menu button', {hasText: '1.5x'}).click();
      await playerPage.waitForFunction(
        () => {
          const video = document.getElementById('local-video-element');
          return video && Math.abs(video.playbackRate - 1.5) < 0.01;
        },
        undefined,
        {timeout: 5000},
      );
      const loopSwitch = playerPage.locator('#player-settings-menu button[role="switch"]', {
        hasText: 'Loop current video',
      });
      await loopSwitch.click();
      await playerPage.waitForFunction(
        () =>
          document.querySelector('#player-settings-menu button[role="switch"]')?.getAttribute('aria-checked') ===
          'true',
        undefined,
        {timeout: 5000},
      );
      // Toggling Ambient glow off removes the ambient canvas class & fades glow away; toggling on restores it.
      assert.equal(await playerPage.locator('.player-video-wrap.has-ambient').count(), 1);
      const ambientSwitch = playerPage.locator('#player-settings-menu button[role="switch"]', {
        hasText: 'Ambient glow',
      });
      await ambientSwitch.click();
      await playerPage.waitForFunction(
        () => document.querySelectorAll('.player-video-wrap.has-ambient').length === 0,
        undefined,
        {timeout: 5000},
      );
      await ambientSwitch.click();
      await playerPage.waitForFunction(
        () => document.querySelectorAll('.player-video-wrap.has-ambient').length === 1,
        undefined,
        {timeout: 5000},
      );
      await playerPage.keyboard.press('Escape');
      await playerPage.waitForSelector('#player-settings-menu', {state: 'detached', timeout: 5000});

      // Library back button returns cleanly from active video to landing hero & recent lectures grid.
      await playerPage.click('#player-back-home');
      await playerPage.waitForSelector('.player-hero-card', {timeout: 5000});
      await playerPage.waitForSelector('.player-recent-card', {timeout: 5000});
      assert.match(await playerPage.textContent('.player-recent-card'), /Recursion basics/);

      // Deleting a recent lecture removes it cleanly from the landing library grid.
      await playerPage.click('.player-recent-delete');
      await playerPage.waitForSelector('.player-recent-card', {state: 'detached', timeout: 5000});
    } finally {
      await context.close();
      rmSync(userDataDir, {recursive: true, force: true});
      rmSync(workDir, {recursive: true, force: true});
    }
  },
);
