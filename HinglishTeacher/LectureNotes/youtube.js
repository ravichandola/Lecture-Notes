import {cleanRows, parseTime} from './transcript.js';

function inspectPage(activate, allowCaptions) {
  const id = new URL(location.href).searchParams.get('v');
  if (location.pathname !== '/watch' || !id) return null;
  const watch = document.querySelector('ytd-watch-flexy');
  if (watch?.getAttribute('video-id') && watch.getAttribute('video-id') !== id) return null;

  const player = document.querySelector('#movie_player');
  const video = player?.querySelector('video.html5-main-video');
  const selector = 'ytd-transcript-segment-renderer, transcript-segment-view-model, yt-transcript-segment-view-model';
  const nodes = [...document.querySelectorAll(selector)].filter(node => node.getClientRects().length);
  if (!nodes.length && activate) {
    const scope = document.querySelector('#description, ytd-watch-metadata');
    const button = scope?.querySelector('ytd-video-description-transcript-section-renderer button, #show-transcript button, button[aria-label="Show transcript"]');
    if (button && !button.disabled) button.click();
  }
  const rows = nodes.map(node => ({
    time: node.querySelector('.segment-timestamp, [class*="segment-timestamp"], [class*="timestamp"]')?.textContent || '',
    text: node.querySelector('.segment-text, [class*="segment-text"]')?.textContent || '',
  }));
  const track = video && [...video.textTracks].find(item => item.mode !== 'disabled' && item.cues?.length);
  const cues = track ? [...track.cues].map(cue => ({
    start: cue.startTime,
    text: cue.getCueAsHTML?.().textContent || cue.text,
  })) : [];

  // Chrome keeps the isolated world alive between calls on the same document.
  const previous = globalThis.lectureNotesCapture;
  if (previous && (previous.id !== id || previous.player !== player || previous.video !== video)) {
    previous.stop();
    delete globalThis.lectureNotesCapture;
  }
  if (player && video && !globalThis.lectureNotesCapture) {
    const capture = {id, player, video, lines: [], active: new Map(), triedCC: false};
    function sample() {
      if (new URL(location.href).searchParams.get('v') !== id ||
          player.classList.contains('ad-showing') || video.seeking || !video.readyState) {
        capture.active.clear();
        return;
      }
      const windows = [...player.querySelectorAll('.ytp-caption-window-container .caption-window')];
      const current = new Map();
      for (const window of windows) {
        const lines = [...window.querySelectorAll('.caption-visual-line')];
        for (const line of lines.length ? lines : [window]) {
          const text = line.textContent.replace(/\s+/g, ' ').trim();
          if (!text || current.has(text)) continue;
          const start = video.currentTime;
          let row = capture.active.get(text);
          // Each visual line can arrive in several updates as words are spoken.
          if (!row) {
            row = [...capture.active.values()].find(item =>
              start >= item.start && start - item.start < 8 &&
              text.startsWith(item.text + ' ') && !current.has(item.text));
            if (row) row.text = text;
          }
          if (!row) {
            row = capture.lines.slice(-60).find(item => item.text === text && Math.abs(item.start - start) < 2);
          }
          if (!row) {
            row = {start, text};
            capture.lines.push(row);
          }
          current.set(text, row);
        }
      }
      capture.active = current;
    }
    const observer = new MutationObserver(sample);
    observer.observe(player, {subtree: true, childList: true, characterData: true});
    const stopFollowing = () => capture.stop();
    capture.stop = () => {
      observer.disconnect();
      video.removeEventListener('seeking', sample);
      document.removeEventListener('yt-navigate-start', stopFollowing);
      if (globalThis.lectureNotesCapture === capture) delete globalThis.lectureNotesCapture;
    };
    video.addEventListener('seeking', sample);
    document.addEventListener('yt-navigate-start', stopFollowing);
    capture.sample = sample;
    globalThis.lectureNotesCapture = capture;
  }
  const capture = globalThis.lectureNotesCapture;
  if (capture && allowCaptions && !rows.length && !cues.length && !capture.triedCC &&
      !player.classList.contains('ad-showing')) {
    const button = player.querySelector('button.ytp-subtitles-button');
    if (button && !button.disabled && button.getAttribute('aria-disabled') !== 'true') {
      capture.triedCC = true;
      if (button.getAttribute('aria-pressed') !== 'true') button.click();
    }
  }
  capture?.sample();
  return {
    id,
    title: document.querySelector('ytd-watch-metadata h1')?.textContent.trim() || document.title.replace(/ - YouTube$/, ''),
    time: video?.currentTime ?? 0,
    ended: video?.ended ?? false,
    rows,
    cues,
    live: capture?.lines ?? [],
  };
}

export async function readLecture(tabId, activate, allowCaptions) {
  const [{result}] = await chrome.scripting.executeScript({
    target: {tabId},
    func: inspectPage,
    args: [activate, allowCaptions],
  });
  if (!result) return null;
  const transcript = cleanRows(result.rows.map(row => ({start: parseTime(row.time), text: row.text})));
  const timed = transcript.length ? transcript : cleanRows(result.cues);
  return {
    id: result.id,
    title: result.title,
    time: result.time,
    ended: result.ended,
    rows: timed.length ? timed : cleanRows(result.live),
    live: !timed.length,
  };
}

export async function seekLecture(tabId, id, time) {
  const [{result}] = await chrome.scripting.executeScript({
    target: {tabId},
    func: (videoId, seconds) => {
      if (new URL(location.href).searchParams.get('v') !== videoId) return false;
      const video = document.querySelector('#movie_player video.html5-main-video, video.html5-main-video');
      if (!video || !video.readyState) return false;
      video.currentTime = seconds;
      return true;
    },
    args: [id, time],
  });
  return result;
}
