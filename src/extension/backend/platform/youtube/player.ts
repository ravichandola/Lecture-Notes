import {cleanRows, isTransientScriptError, parseTime} from '../../domain/transcript.ts';
import type {CaptionRow} from '../../domain/timeline.ts';

interface CaptionCapture {
  id: string;
  video: HTMLVideoElement;
  lines: CaptionRow[];
  active: Map<string, CaptionRow | null>;
  triedCC: boolean;
  transcriptAttemptAt: number;
  stop: () => void;
  sample: () => void;
}

declare global {
  var lectureNotesCapture: CaptionCapture | undefined;
}

function inspectPage(activate: boolean, allowCaptions: boolean) {
  const id = new URL(location.href).searchParams.get('v');
  if (location.pathname !== '/watch' || !id) return null;
  const watch = document.querySelector('ytd-watch-flexy');
  if (watch?.getAttribute('video-id') && watch.getAttribute('video-id') !== id) return null;

  const playerElement = document.querySelector('#movie_player');
  const videoElement = playerElement?.querySelector<HTMLVideoElement>('video.html5-main-video');
  if (!playerElement || !videoElement) return null;
  const player = playerElement;
  const video = videoElement;

  const selector = 'ytd-transcript-segment-renderer, transcript-segment-view-model, yt-transcript-segment-view-model';
  const nodes = [...document.querySelectorAll(selector)].filter(
    node => node.getClientRects().length && !node.closest('[hidden]'),
  );
  const transcript = nodes.map(node => ({
    time:
      node.querySelector('.segment-timestamp, [class*="segment-timestamp"], [class*="timestamp"]')?.textContent || '',
    text:
      node.querySelector('.segment-text, [class*="segment-text"], yt-formatted-string, .yt-core-attributed-string')
        ?.textContent || '',
  }));
  const track = [...video.textTracks]
    .filter(item => ['captions', 'subtitles'].includes(item.kind))
    .find(item => item.mode !== 'disabled' && item.cues?.length);
  const timed = track?.cues ? Array.from(track.cues) : [];
  const cues = timed.map(cue => ({
    start: cue.startTime,
    text: 'text' in cue ? (cue as VTTCue).getCueAsHTML?.().textContent || (cue as VTTCue).text : '',
  }));
  const ad = player.classList.contains('ad-showing') || player.classList.contains('ad-interrupting');

  // The isolated world keeps the collector between panel reads on the same page.
  const previous = globalThis.lectureNotesCapture;
  if (previous && (previous.id !== id || previous.video !== video)) previous.stop();
  if (!globalThis.lectureNotesCapture) {
    const capture: CaptionCapture = {
      id,
      video,
      lines: [],
      active: new Map(),
      triedCC: false,
      transcriptAttemptAt: 0,
      stop,
      sample,
    };
    const captionSelector = '.ytp-caption-window-container, .caption-window';
    function sample() {
      if (
        new URL(location.href).searchParams.get('v') !== id ||
        player.classList.contains('ad-showing') ||
        player.classList.contains('ad-interrupting') ||
        video.seeking ||
        !video.readyState
      ) {
        capture.active.clear();
        return;
      }
      const lines = [...player.querySelectorAll('.ytp-caption-window-container .caption-window')].flatMap(window => {
        const visual = [...window.querySelectorAll('.caption-visual-line')];
        return visual.length ? visual : [window];
      });
      const current = new Map<string, CaptionRow | null>(
        lines.map(line => [(line.textContent ?? '').replace(/\s+/g, ' ').trim(), null]),
      );
      current.delete('');
      const reused = new Set<CaptionRow>();
      for (const text of current.keys()) {
        const start = video.currentTime;
        let row = capture.active.get(text);
        if (!row) {
          // YouTube often grows the same line one word at a time.
          row = [...capture.active.values()].find(
            item =>
              item &&
              !current.has(item.text) &&
              !reused.has(item) &&
              start >= item.start &&
              start - item.start < 8 &&
              text.startsWith(item.text + ' '),
          );
          if (row) row.text = text;
        }
        if (!row) {
          row = capture.lines.slice(-60).find(item => item.text === text && Math.abs(item.start - start) < 2);
        }
        if (!row) {
          row = {start, text};
          capture.lines.push(row);
        }
        reused.add(row);
        current.set(text, row);
      }
      capture.active = current;
    }
    const touchesCaption = (node: Node) =>
      node instanceof Element && (node.matches(captionSelector) || node.querySelector(captionSelector));
    const observer = new MutationObserver(changes => {
      if (
        changes.some(change => {
          const target = change.target instanceof Element ? change.target : change.target.parentElement;
          return (
            target?.closest(captionSelector) || [...change.addedNodes, ...change.removedNodes].some(touchesCaption)
          );
        })
      )
        sample();
    });
    observer.observe(player, {subtree: true, childList: true, characterData: true});
    function stop() {
      observer.disconnect();
      video.removeEventListener('seeking', sample);
      document.removeEventListener('yt-navigate-start', capture.stop);
      if (globalThis.lectureNotesCapture === capture) delete globalThis.lectureNotesCapture;
    }
    video.addEventListener('seeking', sample);
    document.addEventListener('yt-navigate-start', capture.stop);
    globalThis.lectureNotesCapture = capture;
  }

  const capture = globalThis.lectureNotesCapture;
  const needsCaptions = !transcript.some(row => row.time && row.text) && !cues.length;
  const now = Date.now();
  if (!ad && needsCaptions) {
    if (activate || (!capture.lines.length && now - capture.transcriptAttemptAt >= 10000)) {
      capture.transcriptAttemptAt = now;
      const description = document.querySelector('ytd-watch-metadata') || document.querySelector('#description');
      const button = description?.querySelector<HTMLButtonElement>(
        'ytd-video-description-transcript-section-renderer button, #show-transcript button, button[aria-label="Show transcript"]',
      );
      if (button && !button.disabled) button.click();
    }
    if (allowCaptions && (activate || !capture.triedCC)) {
      const button = player.querySelector<HTMLButtonElement>('button.ytp-subtitles-button');
      if (button && !button.disabled && button.getAttribute('aria-disabled') !== 'true') {
        capture.triedCC = true;
        if (button.getAttribute('aria-pressed') !== 'true') button.click();
      }
    }
  }
  capture.sample();

  return {
    id,
    title:
      document.querySelector('ytd-watch-metadata h1')?.textContent?.trim() || document.title.replace(/ - YouTube$/, ''),
    time: video.currentTime,
    duration: Number.isFinite(video.duration) ? video.duration : 0,
    paused: video.paused,
    ended: video.ended,
    seeking: video.seeking,
    ad,
    transcript,
    cues,
    fullTrack: Number.isFinite(video.duration) && (timed.at(-1)?.endTime ?? -Infinity) >= video.duration - 30,
    captions: capture.lines,
  };
}

export async function readLecture(tabId: number, activate: boolean, allowCaptions: boolean) {
  const [{result}] = await chrome.scripting.executeScript({
    target: {tabId},
    func: inspectPage,
    args: [activate, allowCaptions],
  });
  if (!result) return null;
  const {transcript, cues, captions, ...playback} = result;
  return {
    ...playback,
    transcript: cleanRows(transcript.map(row => ({start: parseTime(row.time), text: row.text}))),
    cues: cleanRows(cues),
    captions: cleanRows(captions),
  };
}

export async function seekLecture(tabId: number, id: string, time: number) {
  try {
    const [{result}] = await chrome.scripting.executeScript({
      target: {tabId},
      func: (videoId: string, seconds: number) => {
        if (location.pathname !== '/watch' || new URL(location.href).searchParams.get('v') !== videoId) return false;
        const player = document.querySelector('#movie_player');
        const video = player?.querySelector<HTMLVideoElement>('video.html5-main-video');
        if (
          !player ||
          !video?.readyState ||
          player.classList.contains('ad-showing') ||
          player.classList.contains('ad-interrupting')
        )
          return false;
        video.currentTime = seconds;
        return true;
      },
      args: [id, time],
    });
    return result;
  } catch (error) {
    if (isTransientScriptError(error)) {
      console.warn(error);
      return false;
    }
    throw error;
  }
}

function inspectDomHealth() {
  const url = new URL(location.href);
  const videoId = url.pathname === '/watch' ? url.searchParams.get('v') || '' : '';
  const watch = document.querySelector('ytd-watch-flexy');
  const flexyId = watch?.getAttribute('video-id') || '';
  const player = document.querySelector('#movie_player');
  const video = player?.querySelector<HTMLVideoElement>('video.html5-main-video');
  const tracks = video ? [...video.textTracks].filter(item => ['captions', 'subtitles'].includes(item.kind)) : [];
  const activeTrack = tracks.find(item => item.mode !== 'disabled' && item.cues?.length);
  const ccBtn = player?.querySelector<HTMLButtonElement>('button.ytp-subtitles-button');
  const segSelector =
    'ytd-transcript-segment-renderer, transcript-segment-view-model, yt-transcript-segment-view-model';
  const segCount = [...document.querySelectorAll(segSelector)].filter(
    n => n.getClientRects().length && !n.closest('[hidden]'),
  ).length;
  const description = document.querySelector('ytd-watch-metadata') || document.querySelector('#description');
  const showTranscriptBtn = description?.querySelector(
    'ytd-video-description-transcript-section-renderer button, #show-transcript button, button[aria-label="Show transcript"]',
  );
  let canCanvasRead = false;
  if (video && video.videoWidth > 0 && video.readyState >= 2) {
    try {
      const probeCanvas = document.createElement('canvas');
      probeCanvas.width = 4;
      probeCanvas.height = 4;
      const context = probeCanvas.getContext('2d');
      if (context) {
        context.drawImage(video, 0, 0, 4, 4);
        context.getImageData(0, 0, 1, 1);
        canCanvasRead = true;
      }
    } catch {
      canCanvasRead = false;
    }
  }
  return {
    isWatchPage: Boolean(videoId),
    videoId,
    flexyFound: Boolean(watch),
    flexyMatches: !flexyId || flexyId === videoId,
    playerFound: Boolean(player),
    videoFound: Boolean(video),
    readyState: video?.readyState ?? 0,
    duration: video && Number.isFinite(video.duration) ? Math.round(video.duration) : 0,
    ad: Boolean(player?.classList.contains('ad-showing') || player?.classList.contains('ad-interrupting')),
    captionWindowFound: Boolean(player?.querySelector('.ytp-caption-window-container')),
    ccButtonFound: Boolean(ccBtn),
    ccButtonDisabled: ccBtn ? ccBtn.disabled || ccBtn.getAttribute('aria-disabled') === 'true' : true,
    ccEnabled: ccBtn?.getAttribute('aria-pressed') === 'true',
    textTracksCount: tracks.length,
    activeTrackCues: activeTrack?.cues?.length ?? 0,
    transcriptSegmentsVisible: segCount,
    showTranscriptButtonFound: Boolean(showTranscriptBtn),
    rollingActive: Boolean(globalThis.lectureNotesCapture),
    capturedLines: globalThis.lectureNotesCapture?.lines?.length ?? 0,
    canCanvasRead,
  };
}

export async function probeLectureDom(tabId: number) {
  const [{result}] = await chrome.scripting.executeScript({target: {tabId}, func: inspectDomHealth});
  return result;
}
