import {MAX_PLAYLIST_ITEMS, isYouTubeVideoId} from '../../domain/playlist.ts';
import type {PlaylistEntry, VideoMeta} from '../../domain/playlist.ts';
import {asList, asRecord} from '../../domain/validation.ts';

/**
 * Reads public (and, when signed in, private) YouTube playlists and video descriptions from youtube.com pages.
 * Runs in extension pages: the `https://www.youtube.com/*` host permission allows these cross-origin requests.
 * Everything read here is untrusted page data: it is decoded field by field and only ever rendered as text.
 */

export type FetchedEntry = Omit<PlaylistEntry, 'addedAt'>;

export interface FetchedPlaylist {
  listId: string;
  title: string;
  description: string;
  channel: string;
  items: FetchedEntry[];
  /** True when YouTube stopped returning further pages before the end. */
  partial: boolean;
}

export class YouTubeFetchError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'YouTubeFetchError';
  }
}

const MAX_CONTINUATIONS = 60;

/** Finds `name = {…}` in page HTML and parses the object literal (JSON). */
export function extractJsonAssignment(html: string, name: string): unknown {
  const pattern = new RegExp(`(?:var\\s+|window\\[["']|\\b)${name}(?:["']\\])?\\s*=\\s*\\{`);
  const match = pattern.exec(html);
  if (!match) return undefined;
  const start = match.index + match[0].length - 1;
  let depth = 0;
  let inString = false;
  for (let i = start; i < html.length; i++) {
    const char = html[i];
    if (inString) {
      if (char === '\\') i++;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') inString = true;
    else if (char === '{') depth++;
    else if (char === '}' && --depth === 0) {
      try {
        return JSON.parse(html.slice(start, i + 1));
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

function runsText(value: unknown): string {
  const record = asRecord(value);
  if (!record) return typeof value === 'string' ? value : '';
  if (typeof record.simpleText === 'string') return record.simpleText;
  if (typeof record.content === 'string') return record.content;
  return asList(record.runs)
    .map(run => {
      const text = asRecord(run)?.text;
      return typeof text === 'string' ? text : '';
    })
    .join('');
}

function lastThumbnail(value: unknown): string {
  const thumbs = asList(asRecord(value)?.thumbnails);
  const url = asRecord(thumbs.at(-1))?.url;
  return typeof url === 'string' && /^https:\/\//.test(url) ? url.split('?')[0] : '';
}

function clockToSeconds(value: string) {
  if (!/^\d+(?::\d{1,2}){0,2}$/.test(value.trim())) return 0;
  return value
    .trim()
    .split(':')
    .map(Number)
    .reduce((sum, part) => sum * 60 + part, 0);
}

/** Visits every object in a JSON tree (iteratively, so huge pages cannot overflow the stack). */
function walk(root: unknown, visit: (key: string, value: Record<string, unknown>) => void) {
  const stack: [string, unknown][] = [['', root]];
  while (stack.length) {
    const [key, value] = stack.pop()!;
    if (Array.isArray(value)) {
      for (let i = value.length - 1; i >= 0; i--) stack.push([key, value[i]]);
      continue;
    }
    const record = asRecord(value);
    if (!record) continue;
    visit(key, record);
    const entries = Object.entries(record);
    for (let i = entries.length - 1; i >= 0; i--) stack.push(entries[i]);
  }
}

function entryFromPlaylistVideo(renderer: Record<string, unknown>): FetchedEntry | undefined {
  const videoId = renderer.videoId;
  if (typeof videoId !== 'string' || !isYouTubeVideoId(videoId)) return undefined;
  if (renderer.isPlayable === false) return undefined;
  const length = Number(renderer.lengthSeconds);
  return {
    videoId,
    title: runsText(renderer.title) || videoId,
    duration: Number.isFinite(length) && length > 0 ? length : clockToSeconds(runsText(renderer.lengthText)),
    channel: runsText(renderer.shortBylineText) || undefined,
    thumbnail: lastThumbnail(renderer.thumbnail) || undefined,
  };
}

function entryFromLockup(lockup: Record<string, unknown>): FetchedEntry | undefined {
  const videoId = lockup.contentId;
  if (typeof videoId !== 'string' || !isYouTubeVideoId(videoId)) return undefined;
  if (typeof lockup.contentType === 'string' && !lockup.contentType.includes('VIDEO')) return undefined;
  const metadata = asRecord(asRecord(asRecord(lockup.metadata)?.lockupMetadataViewModel));
  let duration = 0;
  walk(lockup.contentImage, (_key, value) => {
    if (!duration && typeof asRecord(value.thumbnailBadgeViewModel)?.text === 'string') {
      duration = clockToSeconds(String(asRecord(value.thumbnailBadgeViewModel)?.text));
    }
  });
  return {videoId, title: runsText(metadata?.title) || videoId, duration};
}

/** Pulls playlist entries and the next continuation token out of a page or a continuation response. */
export function readPlaylistChunk(data: unknown): {items: FetchedEntry[]; continuation: string | null} {
  const items: FetchedEntry[] = [];
  let continuation: string | null = null;
  walk(data, (key, value) => {
    if (key === 'playlistVideoRenderer') {
      const entry = entryFromPlaylistVideo(value);
      if (entry) items.push(entry);
    } else if (key === 'lockupViewModel') {
      const entry = entryFromLockup(value);
      if (entry) items.push(entry);
    } else if (key === 'continuationCommand' && !continuation && typeof value.token === 'string') {
      continuation = value.token;
    }
  });
  return {items, continuation};
}

/** Playlist title, description and owner from the first page's `ytInitialData`. */
export function readPlaylistHeader(data: unknown) {
  let title = '';
  let description = '';
  let channel = '';
  let alert = '';
  walk(data, (key, value) => {
    if (key === 'playlistMetadataRenderer') {
      if (!title && typeof value.title === 'string') title = value.title;
      if (!description && typeof value.description === 'string') description = value.description;
    } else if (key === 'playlistHeaderRenderer' || key === 'playlistSidebarSecondaryInfoRenderer') {
      channel ||=
        runsText(value.ownerText) || runsText(asRecord(asRecord(value.videoOwner)?.videoOwnerRenderer)?.title);
    } else if (key === 'alertRenderer' || key === 'alertWithButtonRenderer') {
      alert ||= runsText(value.text);
    }
  });
  return {title, description, channel, alert};
}

function readClientConfig(html: string) {
  const key = /"INNERTUBE_API_KEY"\s*:\s*"([\w-]+)"/.exec(html)?.[1] ?? '';
  const version = /"INNERTUBE_CLIENT_VERSION"\s*:\s*"([\d.]+)"/.exec(html)?.[1] ?? '2.20250101.00.00';
  const visitor = /"VISITOR_DATA"\s*:\s*"([^"]+)"/.exec(html)?.[1] ?? '';
  return {key, version, visitor};
}

async function fetchText(url: string, signal?: AbortSignal) {
  let response: Response;
  try {
    response = await fetch(url, {credentials: 'include', signal, headers: {'Accept-Language': 'en'}});
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new YouTubeFetchError('Could not reach YouTube. Check your connection and try again.');
  }
  if (!response.ok) throw new YouTubeFetchError(`YouTube answered with an error (${response.status}).`);
  return response.text();
}

/** Downloads every entry of a YouTube playlist, following continuation pages. */
export async function fetchYouTubePlaylist(
  listId: string,
  {
    signal,
    onProgress,
  }: {
    signal?: AbortSignal;
    onProgress?: (count: number) => void;
  } = {},
): Promise<FetchedPlaylist> {
  const html = await fetchText(
    'https://www.youtube.com/playlist?list=' + encodeURIComponent(listId) + '&hl=en',
    signal,
  );
  const data = extractJsonAssignment(html, 'ytInitialData');
  if (!data) {
    throw new YouTubeFetchError(
      'YouTube did not return this playlist. Open youtube.com once in this browser (to accept its cookie notice), then try again.',
    );
  }
  const header = readPlaylistHeader(data);
  const first = readPlaylistChunk(data);
  const items = [...first.items];
  if (!items.length && header.alert) throw new YouTubeFetchError(header.alert);
  if (!items.length && !header.title) {
    throw new YouTubeFetchError(
      'This playlist is private or does not exist. Make it Public or Unlisted on YouTube, or sign in to YouTube in this browser.',
    );
  }
  onProgress?.(items.length);

  const config = readClientConfig(html);
  let continuation = first.continuation;
  let partial = false;
  for (let page = 0; continuation && page < MAX_CONTINUATIONS && items.length < MAX_PLAYLIST_ITEMS; page++) {
    try {
      const response = await fetch(
        'https://www.youtube.com/youtubei/v1/browse?prettyPrint=false' + (config.key ? '&key=' + config.key : ''),
        {
          method: 'POST',
          credentials: 'include',
          signal,
          headers: {
            'Content-Type': 'application/json',
            ...(config.visitor ? {'X-Goog-Visitor-Id': config.visitor} : {}),
          },
          body: JSON.stringify({
            context: {client: {clientName: 'WEB', clientVersion: config.version, hl: 'en'}},
            continuation,
          }),
        },
      );
      if (!response.ok) throw new Error(String(response.status));
      const chunk = readPlaylistChunk(await response.json());
      if (!chunk.items.length) break;
      items.push(...chunk.items);
      onProgress?.(items.length);
      continuation = chunk.continuation;
    } catch (error) {
      if (signal?.aborted) throw error;
      partial = true;
      break;
    }
  }
  if (continuation && !partial && items.length < MAX_PLAYLIST_ITEMS) partial = true;

  const seen = new Set<string>();
  return {
    listId,
    title: header.title || 'YouTube playlist',
    description: header.description,
    channel: header.channel,
    items: items
      .filter(item => !seen.has(item.videoId) && Boolean(seen.add(item.videoId)))
      .slice(0, MAX_PLAYLIST_ITEMS),
    partial,
  };
}

/** Title, description, channel and publish date from a watch page's `ytInitialPlayerResponse`. */
export function readWatchPageMeta(videoId: string, html: string): VideoMeta | undefined {
  const player = asRecord(extractJsonAssignment(html, 'ytInitialPlayerResponse'));
  const details = asRecord(player?.videoDetails);
  if (details?.videoId !== videoId) return undefined;
  const micro = asRecord(asRecord(player?.microformat)?.playerMicroformatRenderer);
  const published = String(micro?.publishDate ?? micro?.uploadDate ?? '').slice(0, 10);
  const length = Number(details.lengthSeconds);
  return {
    videoId,
    title: typeof details.title === 'string' ? details.title : '',
    description: typeof details.shortDescription === 'string' ? details.shortDescription : runsText(micro?.description),
    channel: typeof details.author === 'string' ? details.author : '',
    publishedAt: /^\d{4}-\d{2}-\d{2}$/.test(published) ? published : '',
    duration: Number.isFinite(length) ? length : 0,
    thumbnail: lastThumbnail(details.thumbnail),
    fetchedAt: Date.now(),
    edited: false,
  };
}

export async function fetchYouTubeVideoMeta(videoId: string, signal?: AbortSignal): Promise<VideoMeta> {
  if (!isYouTubeVideoId(videoId)) throw new YouTubeFetchError('Not a YouTube video.');
  const html = await fetchText('https://www.youtube.com/watch?v=' + encodeURIComponent(videoId) + '&hl=en', signal);
  const meta = readWatchPageMeta(videoId, html);
  if (!meta) throw new YouTubeFetchError('YouTube did not return this video’s details.');
  return meta;
}
