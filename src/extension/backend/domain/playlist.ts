import {asList, asRecord} from './validation.ts';

/** Where a playlist came from. A YouTube playlist can be synced again later. */
export interface PlaylistSource {
  kind: 'youtube';
  listId: string;
  /** Epoch ms of the last successful sync. */
  syncedAt: number;
  channel?: string;
}

export interface PlaylistEntry {
  /** Lecture id: a YouTube id, `udemy:/course/...` or `local:...`. */
  videoId: string;
  title: string;
  /** Seconds, 0 when unknown. */
  duration: number;
  channel?: string;
  thumbnail?: string;
  addedAt: number;
}

export interface Playlist {
  id: string;
  title: string;
  description: string;
  items: PlaylistEntry[];
  source?: PlaylistSource;
  createdAt: number;
  updatedAt: number;
}

/** What a video page tells us beyond the lecture itself, shown under the player like YouTube does. */
export interface VideoMeta {
  videoId: string;
  title: string;
  description: string;
  channel: string;
  /** ISO date (YYYY-MM-DD) or ''. */
  publishedAt: string;
  duration: number;
  thumbnail: string;
  /** Epoch ms when fetched from the site; 0 for text the user wrote. */
  fetchedAt: number;
  /** True when the user wrote or edited the description. Sync never overwrites it. */
  edited: boolean;
}

export const MAX_PLAYLIST_ITEMS = 5000;
const listIdPattern = /^[A-Za-z0-9_-]{2,64}$/;
const youtubeIdPattern = /^[A-Za-z0-9_-]{11}$/;

function text(value: unknown, fallback = '') {
  return typeof value === 'string' ? value : fallback;
}

function finite(value: unknown, fallback = 0) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** Accepts a playlist URL (watch?v=…&list=…, /playlist?list=…, youtu.be/…?list=…) or a bare list id. */
export function parseYouTubePlaylistId(input: string): string | null {
  const value = input.trim();
  if (!value) return null;
  if (listIdPattern.test(value) && !value.includes('/')) return value;
  try {
    const url = new URL(/^[a-z]+:\/\//i.test(value) ? value : 'https://' + value);
    const host = url.hostname.replace(/^(www|m|music)\./, '');
    if (host !== 'youtube.com' && host !== 'youtu.be') return null;
    const list = url.searchParams.get('list') ?? '';
    return listIdPattern.test(list) ? list : null;
  } catch {
    return null;
  }
}

export function isYouTubeVideoId(id: string) {
  return youtubeIdPattern.test(id);
}

export function youtubeThumbnail(videoId: string) {
  return isYouTubeVideoId(videoId) ? `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg` : '';
}

export function youtubeWatchUrl(videoId: string, listId?: string, start = 0) {
  const params = new URLSearchParams({v: videoId});
  if (listId) params.set('list', listId);
  if (start > 0) params.set('t', Math.floor(start) + 's');
  return 'https://www.youtube.com/watch?' + params.toString();
}

export function readPlaylistEntry(value: unknown): PlaylistEntry | undefined {
  const record = asRecord(value);
  const videoId = text(record?.videoId);
  if (!videoId) return undefined;
  return {
    videoId,
    title: text(record?.title) || videoId,
    duration: Math.max(0, finite(record?.duration)),
    channel: text(record?.channel) || undefined,
    thumbnail: text(record?.thumbnail) || undefined,
    addedAt: finite(record?.addedAt),
  };
}

/** Decodes a stored playlist. Bad entries are dropped instead of failing the whole list. */
export function readPlaylist(value: unknown): Playlist | undefined {
  const record = asRecord(value);
  const id = text(record?.id);
  if (!id) return undefined;
  const source = asRecord(record?.source);
  const listId = text(source?.listId);
  const seen = new Set<string>();
  const items = asList(record?.items)
    .map(readPlaylistEntry)
    .filter((item): item is PlaylistEntry => {
      if (!item || seen.has(item.videoId)) return false;
      seen.add(item.videoId);
      return true;
    });
  return {
    id,
    title: text(record?.title).trim() || 'Untitled playlist',
    description: text(record?.description),
    items,
    source:
      source?.kind === 'youtube' && listIdPattern.test(listId)
        ? {kind: 'youtube', listId, syncedAt: finite(source.syncedAt), channel: text(source.channel) || undefined}
        : undefined,
    createdAt: finite(record?.createdAt),
    updatedAt: finite(record?.updatedAt),
  };
}

export function readVideoMeta(value: unknown): VideoMeta | undefined {
  const record = asRecord(value);
  const videoId = text(record?.videoId);
  if (!videoId) return undefined;
  return {
    videoId,
    title: text(record?.title),
    description: text(record?.description),
    channel: text(record?.channel),
    publishedAt: text(record?.publishedAt),
    duration: Math.max(0, finite(record?.duration)),
    thumbnail: text(record?.thumbnail),
    fetchedAt: finite(record?.fetchedAt),
    edited: Boolean(record?.edited),
  };
}

export function createPlaylist(title: string, now = Date.now(), id: string = crypto.randomUUID()): Playlist {
  return {id, title: title.trim() || 'Untitled playlist', description: '', items: [], createdAt: now, updatedAt: now};
}

export function playlistHas(playlist: Playlist, videoId: string) {
  return playlist.items.some(item => item.videoId === videoId);
}

/** Adds entries that are not in the playlist yet, at the end. Returns the same object when nothing changed. */
export function addToPlaylist(
  playlist: Playlist,
  entries: readonly Omit<PlaylistEntry, 'addedAt'>[],
  now = Date.now(),
): Playlist {
  const known = new Set(playlist.items.map(item => item.videoId));
  const added: PlaylistEntry[] = [];
  for (const entry of entries) {
    if (!entry.videoId || known.has(entry.videoId)) continue;
    known.add(entry.videoId);
    added.push({...entry, addedAt: now});
  }
  if (!added.length) return playlist;
  return {...playlist, items: [...playlist.items, ...added].slice(0, MAX_PLAYLIST_ITEMS), updatedAt: now};
}

export function removeFromPlaylist(playlist: Playlist, videoId: string, now = Date.now()): Playlist {
  if (!playlistHas(playlist, videoId)) return playlist;
  return {...playlist, items: playlist.items.filter(item => item.videoId !== videoId), updatedAt: now};
}

/** Moves an entry by `delta` places (−1 = up), clamped to the list. */
export function moveInPlaylist(playlist: Playlist, videoId: string, delta: number, now = Date.now()): Playlist {
  const from = playlist.items.findIndex(item => item.videoId === videoId);
  if (from < 0) return playlist;
  const to = Math.max(0, Math.min(playlist.items.length - 1, from + delta));
  if (to === from) return playlist;
  const items = [...playlist.items];
  const [moved] = items.splice(from, 1);
  items.splice(to, 0, moved);
  return {...playlist, items, updatedAt: now};
}

/**
 * Applies a fresh YouTube listing to a synced playlist: YouTube's order wins, videos removed on YouTube go,
 * new ones are added. Entries you added by hand (not YouTube videos, e.g. local files) stay at the end.
 */
export function applyPlaylistSync(
  playlist: Playlist,
  fetched: {
    title?: string;
    description?: string;
    channel?: string;
    items: readonly Omit<PlaylistEntry, 'addedAt'>[];
  },
  listId: string,
  now = Date.now(),
): Playlist {
  const previous = new Map(playlist.items.map(item => [item.videoId, item]));
  const seen = new Set<string>();
  const items: PlaylistEntry[] = [];
  for (const entry of fetched.items) {
    if (!entry.videoId || seen.has(entry.videoId)) continue;
    seen.add(entry.videoId);
    items.push({...entry, addedAt: previous.get(entry.videoId)?.addedAt || now});
  }
  for (const entry of playlist.items) {
    if (!seen.has(entry.videoId) && !isYouTubeVideoId(entry.videoId)) items.push(entry);
  }
  return {
    ...playlist,
    title: fetched.title?.trim() || playlist.title,
    description: fetched.description ?? playlist.description,
    items: items.slice(0, MAX_PLAYLIST_ITEMS),
    source: {kind: 'youtube', listId, syncedAt: now, channel: fetched.channel || playlist.source?.channel},
    updatedAt: now,
  };
}

/** Synced playlists refresh themselves when opened if older than this. */
export const PLAYLIST_SYNC_STALE_MS = 12 * 60 * 60 * 1000;

export function isSyncStale(playlist: Playlist, now = Date.now()) {
  return Boolean(playlist.source) && now - (playlist.source?.syncedAt ?? 0) > PLAYLIST_SYNC_STALE_MS;
}

export function playlistNeighbours(playlist: Playlist, videoId: string) {
  const index = playlist.items.findIndex(item => item.videoId === videoId);
  return {
    index,
    previous: index > 0 ? playlist.items[index - 1] : undefined,
    next: index >= 0 && index < playlist.items.length - 1 ? playlist.items[index + 1] : undefined,
  };
}

export function playlistDuration(playlist: Playlist) {
  return playlist.items.reduce((sum, item) => sum + item.duration, 0);
}

/** Watched fraction (0–1) per entry, from saved lecture progress. */
export function playlistProgress(
  playlist: Playlist,
  watched: ReadonlyMap<string, {watchedThrough: number; duration: number}>,
) {
  let done = 0;
  let started = 0;
  for (const item of playlist.items) {
    const lecture = watched.get(item.videoId);
    if (!lecture || lecture.watchedThrough <= 0) continue;
    started += 1;
    const total = lecture.duration || item.duration;
    if (total > 0 && lecture.watchedThrough >= total * 0.9) done += 1;
  }
  return {done, started, total: playlist.items.length};
}

/** First entry not watched to the end, else the first entry. */
export function resumeEntry(
  playlist: Playlist,
  watched: ReadonlyMap<string, {watchedThrough: number; duration: number}>,
) {
  return (
    playlist.items.find(item => {
      const lecture = watched.get(item.videoId);
      const total = lecture?.duration || item.duration;
      return !lecture || total <= 0 || lecture.watchedThrough < total * 0.9;
    }) ?? playlist.items[0]
  );
}

export type DescriptionPart =
  | {kind: 'text'; text: string}
  | {kind: 'link'; text: string; href: string}
  | {kind: 'time'; text: string; seconds: number}
  | {kind: 'hashtag'; text: string};

const descriptionToken =
  /(https?:\/\/[^\s<>"')\]]+[^\s<>"')\].,;:!?])|(?<![\w:])((?:\d{1,2}:)?\d{1,2}:\d{2})(?![\w:])|(?<![\w#])(#[\p{L}\p{N}_]{2,})/gu;

function clockSeconds(value: string) {
  const parts = value.split(':').map(Number);
  if (parts.some(part => !Number.isFinite(part))) return NaN;
  if (parts.length === 3 && (parts[1] > 59 || parts[2] > 59)) return NaN;
  if (parts.length === 2 && parts[1] > 59) return NaN;
  return parts.reduce((sum, part) => sum * 60 + part, 0);
}

/** Splits a description into plain text, safe http(s) links, clickable timestamps and hashtags. */
export function linkifyDescription(description: string): DescriptionPart[] {
  const parts: DescriptionPart[] = [];
  let last = 0;
  for (const match of description.matchAll(descriptionToken)) {
    const index = match.index ?? 0;
    const [token, url, time, tag] = match;
    let part: DescriptionPart | undefined;
    if (url) part = {kind: 'link', text: url, href: url};
    else if (time) {
      const seconds = clockSeconds(time);
      if (Number.isFinite(seconds)) part = {kind: 'time', text: time, seconds};
    } else if (tag) part = {kind: 'hashtag', text: tag};
    if (!part) continue;
    if (index > last) parts.push({kind: 'text', text: description.slice(last, index)});
    parts.push(part);
    last = index + token.length;
  }
  if (last < description.length) parts.push({kind: 'text', text: description.slice(last)});
  return parts;
}

/** YouTube-style relative date: "3 days ago", "2 years ago". */
export function relativeDate(isoDate: string, now = Date.now()) {
  const time = Date.parse(isoDate);
  if (!Number.isFinite(time)) return '';
  const days = Math.floor((now - time) / 86_400_000);
  if (days < 1) return 'today';
  const units: [number, string][] = [
    [365, 'year'],
    [30, 'month'],
    [7, 'week'],
    [1, 'day'],
  ];
  for (const [size, unit] of units) {
    if (days >= size) {
      const count = Math.floor(days / size);
      return `${count} ${unit}${count === 1 ? '' : 's'} ago`;
    }
  }
  return '';
}
