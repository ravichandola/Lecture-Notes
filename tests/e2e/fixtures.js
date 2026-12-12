import {chromium} from 'playwright-core';
import {EXT_DIR} from './ext-dir.js';

export function watchHtml({
  videoId = 'e2eVid1',
  title = 'Algorithms E2E Lecture',
  withCaptions = true,
  withChapters = true,
} = {}) {
  const initialData = withChapters
    ? {
        currentVideoEndpoint: {watchEndpoint: {videoId}},
        playerOverlays: {
          playerOverlayRenderer: {
            decoratedPlayerBarRenderer: {
              playerBar: {
                multiMarkersPlayerBarRenderer: {
                  markersMap: [
                    {
                      key: 'DESCRIPTION_CHAPTERS',
                      value: {
                        chapters: [
                          {chapterRenderer: {title: {simpleText: 'Intro Concepts'}, timeRangeStartMillis: 0}},
                          {chapterRenderer: {title: {simpleText: 'Binary Trees'}, timeRangeStartMillis: 30000}},
                        ],
                      },
                    },
                  ],
                },
              },
            },
          },
        },
      }
    : {currentVideoEndpoint: {watchEndpoint: {videoId}}, playerOverlays: {}};

  const transcriptHtml = withCaptions
    ? `
    <div id="transcript">
      <ytd-transcript-segment-renderer><span class="segment-timestamp">0:00</span><span class="segment-text">Hash maps give constant average lookup time.</span></ytd-transcript-segment-renderer>
    </div>`
    : '';

  return `<!doctype html>
<html>
<head><meta charset="utf-8"><title>${title} - YouTube</title></head>
<body>
  <script>window.ytInitialData = ${JSON.stringify(initialData)};</script>
  <ytd-watch-flexy video-id="${videoId}">
    <ytd-watch-metadata><h1>${title}</h1></ytd-watch-metadata>
    <div id="movie_player">
      <video class="html5-main-video" muted playsinline style="width:320px;height:180px;"></video>
      <button class="ytp-subtitles-button" aria-pressed="true"></button>
      <div class="ytp-caption-window-container">
        <div class="caption-window"><span class="caption-visual-line">${withCaptions ? 'Hash maps give constant lookup.' : ''}</span></div>
      </div>
    </div>
    ${transcriptHtml}
  </ytd-watch-flexy>
  <script>
    (async () => {
      const canvas = document.createElement('canvas');
      canvas.width = 320;
      canvas.height = 180;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, 320, 180);
      ctx.fillStyle = '#1f1640';
      ctx.font = 'bold 20px sans-serif';
      ctx.fillText('Slide 1: Binary Trees', 24, 90);
      ctx.strokeStyle = '#5c32df';
      ctx.lineWidth = 4;
      ctx.strokeRect(20, 40, 280, 100);
      const rec = new MediaRecorder(canvas.captureStream(10), {mimeType: 'video/webm'});
      const chunks = [];
      rec.ondataavailable = e => { if (e.data.size) chunks.push(e.data); };
      rec.start(100);
      await new Promise(r => setTimeout(r, 450));
      rec.stop();
      await new Promise(r => { rec.onstop = r; });
      const video = document.querySelector('video.html5-main-video');
      video.src = URL.createObjectURL(new Blob(chunks, {type: 'video/webm'}));
      await new Promise(r => video.addEventListener('canplay', r, {once: true}));
      await video.play().catch(() => {});
      if (!video.ended) {
        await new Promise(r => {
          video.addEventListener('ended', r, {once: true});
          setTimeout(r, 1200);
        });
      }
      window.__videoReady = true;
    })();
  </script>
</body>
</html>`;
}

export async function launchExtension(userDataDir, {reducedMotion = false} = {}) {
  return chromium.launchPersistentContext(userDataDir, {
    channel: 'chromium',
    headless: true,
    args: [
      '--disable-extensions-except=' + EXT_DIR,
      '--load-extension=' + EXT_DIR,
      '--no-sandbox',
      ...(reducedMotion ? ['--force-prefers-reduced-motion'] : []),
    ],
  });
}
