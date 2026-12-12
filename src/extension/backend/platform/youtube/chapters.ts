import type {Chapter} from '../../domain/lecture.ts';

type ChapterSource = 'native' | 'panel' | 'description';
type YoutubeText = string | {simpleText?: string; runs?: {text?: string}[]};
interface WatchEndpoint {
  watchEndpoint?: {videoId?: string; startTimeSeconds?: number | string};
}
interface ChapterMarker {
  title?: YoutubeText;
  timeDescription?: YoutubeText;
  onTap?: WatchEndpoint;
}
interface ChapterPanel {
  panelIdentifier?: string;
  content?: {macroMarkersListRenderer?: {contents?: {macroMarkersListItemRenderer?: ChapterMarker}[]}};
}
interface DecoratedPlayerBar {
  decoratedPlayerBarRenderer?: DecoratedPlayerBar;
  playerBar?: {
    multiMarkersPlayerBarRenderer?: {
      markersMap?: {
        key: string;
        value?: {chapters?: {chapterRenderer?: {title?: YoutubeText; timeRangeStartMillis?: number | string}}[]};
      }[];
    };
  };
}
interface WatchData {
  currentVideoEndpoint?: WatchEndpoint;
  playerOverlays?: {playerOverlayRenderer?: {decoratedPlayerBarRenderer?: DecoratedPlayerBar}};
  engagementPanels?: {engagementPanelSectionListRenderer?: ChapterPanel}[];
}
interface PlayerResponse {
  videoDetails?: {videoId?: string; shortDescription?: string};
}
interface WatchElement extends Element {
  data?: WatchData & {response?: WatchData};
}
interface PlayerElement extends Element {
  getVideoData?: () => {video_id?: string};
  getPlayerResponse?: () => PlayerResponse;
}
interface MarkerElement extends Element {
  data?: ChapterMarker;
}
interface PanelElement extends Element {
  data?: ChapterPanel;
}

declare global {
  var ytInitialData: WatchData | undefined;
  var ytInitialPlayerResponse: PlayerResponse | undefined;
}

// Read chapter metadata already loaded by the YouTube watch page.
function inspectChapters(videoId: string): {source: ChapterSource; rows: Chapter[]} | null {
  const url = new URL(location.href);
  if (url.pathname !== '/watch' || url.searchParams.get('v') !== videoId) return null;
  const watch = document.querySelector<WatchElement>('ytd-watch-flexy');
  const player = document.querySelector<PlayerElement>('#movie_player');
  const watchingId = watch?.getAttribute('video-id');
  const playerId = player?.getVideoData?.()?.video_id;
  if ((watchingId && watchingId !== videoId) || (playerId && playerId !== videoId)) return null;

  const text = (value?: YoutubeText) =>
    typeof value === 'string' ? value : (value?.simpleText ?? value?.runs?.map(run => run.text ?? '').join('') ?? '');
  const clock = (value: string) => {
    const pieces = value
      .trim()
      .match(/^(?:\d+:)?\d{1,3}:\d{2}$/)?.[0]
      .split(':');
    return pieces?.reduce((seconds, part) => seconds * 60 + Number(part), 0) ?? NaN;
  };
  const chapter = (title: YoutubeText | undefined, start: number): Chapter => ({title: text(title), start});
  const marker = (item: ChapterMarker) => {
    const endpoint = item.onTap?.watchEndpoint;
    if (endpoint?.videoId && endpoint.videoId !== videoId) return null;
    const start = endpoint?.startTimeSeconds;
    return chapter(item.title, start == null ? clock(text(item.timeDescription)) : Number(start));
  };
  const chapterPanel = (panel?: string) =>
    /^engagement-panel-macro-markers-(?:(?:description|auto)-)?chapters$/.test(panel ?? '');
  const valid = (rows: (Chapter | null)[]) =>
    rows.filter((row): row is Chapter => Boolean(row?.title.trim() && Number.isFinite(row.start) && row.start >= 0));
  const responseId = (data?: WatchData) => data?.currentVideoEndpoint?.watchEndpoint?.videoId;
  const results: WatchData[] = [];
  const liveData = watch?.data;
  for (const data of [liveData?.response, liveData]) {
    const id = responseId(data);
    if (data && (id === videoId || (!id && watchingId === videoId && playerId === videoId))) results.push(data);
  }
  const initial = globalThis.ytInitialData;
  if ((responseId(initial) || globalThis.ytInitialPlayerResponse?.videoDetails?.videoId) === videoId && initial)
    results.push(initial);

  for (const data of results) {
    const decorated = data.playerOverlays?.playerOverlayRenderer?.decoratedPlayerBarRenderer;
    const bar = (decorated?.decoratedPlayerBarRenderer ?? decorated)?.playerBar?.multiMarkersPlayerBarRenderer;
    for (const kind of ['DESCRIPTION_CHAPTERS', 'AUTO_CHAPTERS']) {
      const group = bar?.markersMap?.find(item => item.key === kind && item.value?.chapters?.length);
      const rows = valid(
        (group?.value?.chapters ?? []).map(({chapterRenderer: item}) =>
          item
            ? chapter(item.title, item.timeRangeStartMillis == null ? NaN : Number(item.timeRangeStartMillis) / 1000)
            : null,
        ),
      );
      if (rows.length >= 2) return {source: 'native', rows};
    }
    for (const {engagementPanelSectionListRenderer: panel} of data.engagementPanels ?? []) {
      if (!panel || !chapterPanel(panel.panelIdentifier)) continue;
      const rows = valid(
        (panel.content?.macroMarkersListRenderer?.contents ?? []).map(({macroMarkersListItemRenderer: item}) =>
          item ? marker(item) : null,
        ),
      );
      if (rows.length >= 2) return {source: 'native', rows};
    }
  }

  const selector =
    'ytd-macro-markers-list-item-renderer, macro-markers-list-item-view-model, yt-macro-markers-list-item-view-model';
  const panelMarkers = valid(
    [...document.querySelectorAll<MarkerElement>(selector)].map(node => {
      const panel = node.closest<PanelElement>('ytd-engagement-panel-section-list-renderer');
      const panelId = panel?.getAttribute('target-id') ?? panel?.data?.panelIdentifier;
      if (panelId && !chapterPanel(panelId)) return null;
      const data = node.data?.title ? marker(node.data) : null;
      if (data?.title && Number.isFinite(data.start)) return data;
      const title = node.querySelector('#title, [class*="chapter-title"], [class*="-title"]')?.textContent?.trim();
      const time =
        node.querySelector('#time, #time-text, [class*="timestamp"], [class*="time-description"]')?.textContent ?? '';
      return chapter(title, clock(time));
    }),
  );
  const panelResult = panelMarkers.length >= 2 ? {source: 'panel' as const, rows: panelMarkers} : null;

  const playerResponse = player?.getPlayerResponse?.();
  const descriptionNode = document.querySelector(
    '#description-inline-expander #expanded, #description-inline-expander #attributed-snippet-text',
  );
  const description =
    (playerResponse?.videoDetails?.videoId === videoId && playerResponse.videoDetails.shortDescription) ||
    descriptionNode?.textContent ||
    '';
  const timePattern = '(?:[0-9]+:)?[0-9]{1,3}:[0-9]{2}';
  const atStart = new RegExp('^\\s*[([]?(' + timePattern + ')[)\\]]?(?:\\s+|[–—:-]\\s*)(.+?)\\s*$');
  const atEnd = new RegExp('^\\s*(.+?)\\s+[([]?(' + timePattern + ')[)\\]]?\\s*$');
  let rows: Chapter[] = [];
  let labeled = false;
  const complete = () => rows.length >= (labeled ? 2 : 3);
  for (const line of description.split(/\r?\n/)) {
    const first = line.match(atStart);
    const last = first ? null : line.match(atEnd);
    if (!first && !last) {
      if (line.trim()) {
        if (complete()) break;
        rows = [];
        labeled = /^\s*(?:video )?(?:chapters|timestamps|parts|contents)\s*:?\s*$/i.test(line);
      }
      continue;
    }
    const start = clock(first?.[1] ?? last?.[2] ?? '');
    const title = (first?.[2] ?? last?.[1] ?? '').replace(/^\s*[-–—:|]+\s*|\s*[-–—:|]+\s*$/g, '').trim();
    if (start === 0) rows = [];
    if (title && (rows.length ? start - (rows.at(-1)?.start ?? 0) >= (labeled ? 1 : 10) : start === 0 || labeled)) {
      rows.push({title, start});
    }
  }
  if (complete() && (!panelResult || rows.length > panelResult.rows.length)) {
    return {source: 'description', rows};
  }
  return panelResult;
}

export function normalizeChapterRows(result?: ReturnType<typeof inspectChapters>) {
  if (!result) return null;
  const chapters = new Map<number, Chapter>();
  for (const {title, start} of result.rows) {
    if (!chapters.has(start)) chapters.set(start, {title: title.replace(/\s+/g, ' ').trim(), start});
  }
  const rows = [...chapters.values()].sort((a, b) => a.start - b.start);
  if (rows.length < 2) return null;
  if (rows[0].start > 0) rows.unshift({title: 'Before the first chapter', start: 0});
  return {
    source: result.source,
    chapters: rows.map((row, index) => ({...row, end: rows[index + 1]?.start ?? Infinity})),
  };
}

export async function readChapters(tabId: number, videoId: string) {
  const [{result}] = await chrome.scripting.executeScript({
    target: {tabId},
    world: 'MAIN',
    func: inspectChapters,
    args: [videoId],
  });
  return normalizeChapterRows(result);
}

export {inspectChapters};

function inspectChaptersHealth() {
  const watch = document.querySelector<WatchElement>('ytd-watch-flexy');
  const player = document.querySelector<PlayerElement>('#movie_player');
  const decorated =
    watch?.data?.playerOverlays?.playerOverlayRenderer?.decoratedPlayerBarRenderer ??
    globalThis.ytInitialData?.playerOverlays?.playerOverlayRenderer?.decoratedPlayerBarRenderer;
  const bar = (decorated?.decoratedPlayerBarRenderer ?? decorated)?.playerBar?.multiMarkersPlayerBarRenderer;
  const nativeMarkers = bar?.markersMap?.reduce((count, g) => count + (g?.value?.chapters?.length ?? 0), 0) ?? 0;
  const panelCount = document.querySelectorAll(
    'ytd-macro-markers-list-item-renderer, macro-markers-list-item-view-model, yt-macro-markers-list-item-view-model',
  ).length;
  const descLen = (
    player?.getPlayerResponse?.()?.videoDetails?.shortDescription ||
    document.querySelector(
      '#description-inline-expander #expanded, #description-inline-expander #attributed-snippet-text',
    )?.textContent ||
    ''
  ).length;
  return {
    hasWatchData: Boolean(watch?.data),
    hasInitialData: Boolean(globalThis.ytInitialData),
    nativeMarkers,
    panelCount,
    descriptionLength: descLen,
  };
}

export async function probeChaptersDom(tabId: number, videoId: string) {
  const [[{result}], resolved] = await Promise.all([
    chrome.scripting.executeScript({target: {tabId}, world: 'MAIN', func: inspectChaptersHealth}),
    readChapters(tabId, videoId),
  ]);
  return result
    ? {...result, detectedSource: resolved?.source ?? 'none', chapterCount: resolved?.chapters.length ?? 0}
    : undefined;
}
