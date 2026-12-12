import {localLectureId} from '../../domain/lecture-source.ts';
import {cleanRows, isTransientScriptError} from '../../domain/transcript.ts';
import type {CaptionRow} from '../../domain/timeline.ts';
import type {Chapter} from '../../domain/lecture.ts';

export interface LocalLectureSnapshot {
  id: string;
  title: string;
  time: number;
  duration: number;
  paused: boolean;
  ended: boolean;
  seeking: boolean;
  ad: boolean;
  cues: CaptionRow[];
  captions: CaptionRow[];
  transcript: CaptionRow[];
  chapters?: Chapter[];
  fullTrack: boolean;
}

export interface LocalFrameCapture {
  start: number;
  image: string;
}

type LocalRequest =
  | {type: 'notestream:local-read'; videoId: string}
  | {type: 'notestream:local-seek'; videoId: string; time: number}
  | {type: 'notestream:local-frame'; videoId: string};

async function sendToPlayerTab<T>(tabId: number, payload: LocalRequest): Promise<T | null> {
  const sendMessage = (
    globalThis as {
      chrome?: {tabs?: {sendMessage?: (id: number, message: unknown) => Promise<T | undefined>}};
    }
  ).chrome?.tabs?.sendMessage;
  if (!sendMessage) return null;
  try {
    return (await sendMessage(tabId, payload)) ?? null;
  } catch (error) {
    if (isTransientScriptError(error)) return null;
    throw error;
  }
}

export async function readLocalLecture(tabId: number, videoId: string): Promise<LocalLectureSnapshot | null> {
  if (!localLectureId(videoId)) return null;
  const result = await sendToPlayerTab<LocalLectureSnapshot>(tabId, {type: 'notestream:local-read', videoId});
  if (!result || result.id !== videoId) return null;
  return {
    ...result,
    cues: cleanRows(result.cues ?? []),
    captions: cleanRows(result.captions ?? []),
    transcript: cleanRows(result.transcript ?? []),
  };
}

export async function seekLocalLecture(tabId: number, videoId: string, time: number): Promise<boolean> {
  if (!localLectureId(videoId)) return false;
  const result = await sendToPlayerTab<{ok?: boolean}>(tabId, {type: 'notestream:local-seek', videoId, time});
  return Boolean(result?.ok);
}

export async function captureLocalFrame(tabId: number, videoId: string): Promise<LocalFrameCapture | null> {
  if (!localLectureId(videoId)) return null;
  const result = await sendToPlayerTab<LocalFrameCapture>(tabId, {type: 'notestream:local-frame', videoId});
  return result?.image && Number.isFinite(result.start) ? result : null;
}

export async function openLocalPlayerTab(videoId?: string, start?: number, playlistId?: string): Promise<void> {
  const api = (
    globalThis as {
      chrome?: {
        runtime?: {getURL?: (path: string) => string};
        tabs?: {
          query?: (queryInfo: {url: string}) => Promise<chrome.tabs.Tab[]>;
          update?: (tabId: number, props: {url?: string; active?: boolean}) => Promise<unknown>;
          create?: (props: {url: string}) => Promise<unknown>;
        };
        windows?: {update?: (windowId: number, props: {focused: boolean}) => Promise<unknown>};
      };
    }
  ).chrome;
  if (!api?.runtime?.getURL || !api.tabs?.create) return;

  const baseUrl = api.runtime.getURL('extension/pages/player.html');
  const params = new URLSearchParams();
  if (videoId && localLectureId(videoId)) params.set('video', videoId);
  if (typeof start === 'number' && Number.isFinite(start) && start > 0) params.set('t', String(Math.floor(start)));
  if (playlistId) params.set('playlist', playlistId);
  const targetUrl = params.toString() ? baseUrl + '?' + params.toString() : baseUrl;

  try {
    const existing = (await api.tabs.query?.({url: baseUrl + '*'})) ?? [];
    const matching = videoId
      ? existing.find(item => {
          try {
            return item.url ? new URL(item.url).searchParams.get('video') === videoId : false;
          } catch {
            return false;
          }
        })
      : existing[0];

    if (matching?.id !== undefined) {
      const openPlaylist = (() => {
        try {
          return matching.url ? new URL(matching.url).searchParams.get('playlist') : null;
        } catch {
          return null;
        }
      })();
      if (playlistId && openPlaylist !== playlistId) {
        // A reload would lose the opened file, so only re-target the tab when it shows another playlist.
        await api.tabs.update?.(matching.id, {url: targetUrl, active: true});
      } else if (videoId && typeof start === 'number' && Number.isFinite(start) && start >= 0) {
        const sought = await seekLocalLecture(matching.id, videoId, start).catch(() => false);
        await api.tabs.update?.(matching.id, sought ? {active: true} : {url: targetUrl, active: true});
      } else {
        await api.tabs.update?.(matching.id, {active: true});
      }
      if (matching.windowId != null) await api.windows?.update?.(matching.windowId, {focused: true});
      return;
    }
  } catch {
    // Fall back to opening a new player tab.
  }

  await api.tabs.create({url: targetUrl});
}
