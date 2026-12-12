import {cleanRows} from '../../domain/transcript.ts';
import type {CaptionRow} from '../../domain/timeline.ts';

declare global {
  var lectureNotesUdemyCaption:
    {path: string; video: HTMLVideoElement; rows: CaptionRow[]; row?: CaptionRow} | undefined;
}

function inspectLecture(path: string) {
  if (location.origin !== 'https://www.udemy.com' || location.pathname.replace(/\/$/, '') !== path) return null;
  const video = [...document.querySelectorAll('video')].find(item => item.getClientRects().length && item.readyState);
  if (!video) return null;

  const tracks = [...video.textTracks].filter(
    track => track.mode !== 'disabled' && ['captions', 'subtitles'].includes(track.kind),
  );
  const track =
    tracks.find(item => item.mode === 'showing' && item.cues?.length) ?? tracks.find(item => item.cues?.length);
  const timed = Array.from(track?.cues ?? []);
  const cues = timed.map(cue => ({
    start: cue.startTime,
    text: 'text' in cue ? (cue as VTTCue).getCueAsHTML?.().textContent || (cue as VTTCue).text : '',
  }));
  let capture = globalThis.lectureNotesUdemyCaption;
  if (capture?.path !== path || capture.video !== video) {
    capture = globalThis.lectureNotesUdemyCaption = {path, video, rows: []};
  }
  if (cues.length || video.seeking) {
    capture.row = undefined;
  } else {
    const selector =
      '[data-purpose="captions-cue-text"], [class*="captions-display--captions-cue-text"], .vjs-text-track-display';
    const lines = [...document.querySelectorAll(selector)].filter(
      node => node.getClientRects().length && !node.closest('[hidden], [aria-hidden="true"]'),
    );
    const text = lines
      .map(node => (node as HTMLElement).innerText || node.textContent)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (!text) {
      capture.row = undefined;
    } else {
      const previous = capture.row;
      const elapsed = previous ? video.currentTime - previous.start : Infinity;
      if (!previous || previous.text !== text || elapsed < 0) {
        capture.row = {start: video.currentTime, text};
        if (!capture.rows.slice(-20).some(row => row.text === text && Math.abs(row.start - video.currentTime) < 2)) {
          capture.rows.push(capture.row);
        }
      }
    }
  }

  return {
    title: document.querySelector('[data-purpose="lecture-heading"]')?.textContent?.trim() || document.title,
    time: video.currentTime,
    duration: Number.isFinite(video.duration) ? video.duration : 0,
    paused: video.paused,
    ended: video.ended,
    seeking: video.seeking,
    ad: false,
    cues,
    captions: capture.rows,
    fullTrack: Number.isFinite(video.duration) && (timed.at(-1)?.endTime ?? -Infinity) >= video.duration - 30,
  };
}

export async function readUdemyLecture(tabId: number, id: string, path: string) {
  const [{result}] = await chrome.scripting.executeScript({target: {tabId}, func: inspectLecture, args: [path]});
  return (
    result && {
      ...result,
      id,
      transcript: [] as CaptionRow[],
      captions: cleanRows(result.captions),
      cues: cleanRows(result.cues),
    }
  );
}

export async function seekUdemyLecture(tabId: number, path: string, time: number) {
  const [{result}] = await chrome.scripting.executeScript({
    target: {tabId},
    func: (pathname: string, seconds: number) => {
      if (location.origin !== 'https://www.udemy.com' || location.pathname.replace(/\/$/, '') !== pathname)
        return false;
      const video = [...document.querySelectorAll('video')].find(
        item => item.getClientRects().length && item.readyState,
      );
      if (!video) return false;
      video.currentTime = seconds;
      return true;
    },
    args: [path, time],
  });
  return result;
}
