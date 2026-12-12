/**
 * Any other site with an HTML5 video and text tracks. There is no host permission for these pages: the panel reads
 * one only after the learner clicks the NoteStream toolbar icon on it, which grants `activeTab` for that page.
 * Only the top frame is read, so a player embedded from another origin is not covered.
 */
import {cleanRows} from '../../domain/transcript.ts';
import type {CaptionRow} from '../../domain/timeline.ts';

// Injected into the page: keep these functions independent of module closures.
function inspectLecture(url: string) {
  if (location.href.split('#')[0] !== url) return null;
  const area = (item: Element) => {
    const box = item.getBoundingClientRect();
    return box.width * box.height;
  };
  const video = [...document.querySelectorAll('video')]
    .filter(item => item.getClientRects().length && item.readyState)
    .sort((a, b) => area(b) - area(a))[0];
  if (!video) return null;

  const tracks = [...video.textTracks].filter(track => ['captions', 'subtitles'].includes(track.kind));
  // One track only: mixing a page's languages would interleave them. Prefer the one the learner has on.
  const track =
    tracks.find(item => item.mode === 'showing') ?? tracks.find(item => item.language.startsWith('en')) ?? tracks[0];
  // A disabled track never loads its cues. 'hidden' loads them without drawing captions over the video.
  if (track && track.mode === 'disabled') track.mode = 'hidden';
  const timed = Array.from(track?.cues ?? []);
  const cues = timed.map(cue => ({
    start: cue.startTime,
    text: 'text' in cue ? (cue as VTTCue).getCueAsHTML?.().textContent || (cue as VTTCue).text : '',
  }));
  return {
    title: document.querySelector('h1')?.textContent?.trim() || document.title,
    time: video.currentTime,
    duration: Number.isFinite(video.duration) ? video.duration : 0,
    paused: video.paused,
    ended: video.ended,
    seeking: video.seeking,
    ad: false,
    cues,
    fullTrack: Number.isFinite(video.duration) && (timed.at(-1)?.endTime ?? -Infinity) >= video.duration - 30,
  };
}

/** The page's lecture, or null when it has no loaded video. */
export async function readWebLecture(tabId: number, id: string, url: string) {
  const [{result}] = await chrome.scripting.executeScript({target: {tabId}, func: inspectLecture, args: [url]});
  return (
    result && {
      ...result,
      id,
      transcript: [] as CaptionRow[],
      captions: [] as CaptionRow[],
      cues: cleanRows(result.cues),
    }
  );
}

export async function seekWebLecture(tabId: number, url: string, time: number) {
  const [{result}] = await chrome.scripting.executeScript({
    target: {tabId},
    func: (expected: string, seconds: number) => {
      if (location.href.split('#')[0] !== expected) return false;
      const area = (item: Element) => {
        const box = item.getBoundingClientRect();
        return box.width * box.height;
      };
      const video = [...document.querySelectorAll('video')]
        .filter(item => item.getClientRects().length && item.readyState)
        .sort((a, b) => area(b) - area(a))[0];
      if (!video) return false;
      video.currentTime = seconds;
      return true;
    },
    args: [url, time],
  });
  return result;
}
