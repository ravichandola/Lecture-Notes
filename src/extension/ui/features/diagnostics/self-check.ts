import {probeChaptersDom} from '../../../backend/platform/youtube/chapters.ts';
import {GEMINI_ORIGIN} from '../../../backend/platform/gemini.ts';
import {getAiRuntimeState} from '../../../backend/platform/ai/router.ts';
import {readHistory} from '../../../backend/database/history.ts';
import {probeLectureDom} from '../../../backend/platform/youtube/player.ts';
import {asRecord} from '../../../backend/domain/validation.ts';

type CheckStatus = 'ok' | 'warn' | 'fail' | 'na';
interface CheckItem {
  id: string;
  label: string;
  status: CheckStatus;
  message: string;
  nextStep: string;
  technical?: string;
  errorCode?: string;
}

type Probe<T> =
  | {ok: true; data: T; na?: false; error?: undefined}
  | {ok: false; error: unknown; data?: undefined; na?: false}
  | {na: true; ok?: false; error?: undefined; data?: undefined};

interface CheckOptions {
  target?: {
    videoId: string;
    tabId: number;
    chapterSource?: string;
    chapters?: readonly unknown[];
    rows?: readonly unknown[];
  };
  tab?: chrome.tabs.Tab;
  hasGeminiKey: boolean;
  timeoutMs: number;
}

function describeError(error: unknown): string {
  return String(asRecord(error)?.message ?? error ?? '');
}

function withCheckTimeout<T>(promise: Promise<T>, ms = 3000): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(Object.assign(new Error('Check timed out after ' + ms + ' ms.'), {code: 'TIMEOUT'})),
      ms,
    );
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

export function formatSelfCheckReport(
  report: Awaited<ReturnType<typeof checkLectureEnvironment>> | null,
  {includeVideoId = false} = {},
) {
  if (!report) return '';
  const manifestVersion = globalThis.chrome?.runtime?.getManifest?.()?.version || '2.0.3';
  const ua = String(globalThis.navigator?.userAgent || 'Node');
  const chromeMatch = ua.match(/Chrome\/([0-9.]+)/);
  const chromeVersion = chromeMatch ? chromeMatch[1] : ua;
  const lines = [
    'NoteStream Self-Check Report',
    'Extension version: ' + manifestVersion,
    'Chrome version: ' + chromeVersion,
    'Overall: ' + String(report.overall || 'unknown').toUpperCase(),
  ];
  if (includeVideoId && report.videoId) lines.push('Video ID: ' + report.videoId);
  if (report.meta) {
    lines.push(
      'Chapter source: ' + (report.meta.chapterSource || 'none') + ' (' + (report.meta.chapterCount ?? 0) + ')',
    );
    lines.push(
      'Caption counts: transcript=' +
        (report.meta.transcriptCount ?? 0) +
        ', track=' +
        (report.meta.trackCount ?? 0) +
        ', rolling=' +
        (report.meta.rollingCount ?? 0) +
        ', merged=' +
        (report.meta.mergedCount ?? 0),
    );
  }
  lines.push('Checks:');
  for (const item of report.items ?? []) {
    const code = item.errorCode ? ' [' + item.errorCode + ']' : '';
    lines.push('- ' + item.label + ': ' + String(item.status).toUpperCase() + code + ' — ' + item.message);
  }
  return lines.join('\n');
}

export async function checkLectureEnvironment({target, tab, hasGeminiKey, timeoutMs}: CheckOptions) {
  const videoId = target?.videoId || '';
  const meta = {
    chapterSource: target?.chapterSource || 'none',
    chapterCount: target?.chapters?.length ?? 0,
    transcriptCount: 0,
    trackCount: 0,
    rollingCount: 0,
    mergedCount: target?.rows?.length ?? 0,
  };
  let activeTab = tab;
  let tabTimedOut = false;
  let tabErr = '';
  try {
    const [queried] = await withCheckTimeout(
      globalThis.chrome?.tabs?.query?.({active: true, currentWindow: true}) ?? Promise.resolve([tab]),
      timeoutMs,
    );
    if (queried) activeTab = queried;
  } catch (error) {
    tabTimedOut = asRecord(error)?.code === 'TIMEOUT';
    tabErr = describeError(error);
  }

  const activeUrl = (() => {
    try {
      return activeTab?.url ? new URL(activeTab.url) : null;
    } catch {
      return null;
    }
  })();
  const urlVid =
    activeUrl?.hostname === 'www.youtube.com' && activeUrl.pathname === '/watch' && activeUrl.searchParams.get('v');
  const isWatch = Boolean(urlVid || (target && activeTab?.id === target.tabId));
  const watchTabId = activeTab?.id ?? target?.tabId;
  const watchVideoId = urlVid || videoId;

  const tabItem: CheckItem = tabTimedOut
    ? {
        id: 'tab',
        label: 'Tab',
        status: 'fail',
        message: 'Timed out',
        nextStep: 'Re-run Self-check or reload Chrome.',
        technical: tabErr,
        errorCode: 'TIMEOUT',
      }
    : isWatch
      ? {
          id: 'tab',
          label: 'Tab',
          status: 'ok',
          message: 'On a YouTube lecture page.',
          nextStep: '',
        }
      : {
          id: 'tab',
          label: 'Tab',
          status: 'fail',
          message: "This isn't a YouTube lecture page. Open a video.",
          nextStep: 'Switch to or open a www.youtube.com/watch video tab.',
          technical: tabErr || 'Active URL is not a YouTube /watch page.',
          errorCode: 'NO_WATCH_TAB',
        };

  const probeDomPromise: Promise<Probe<Awaited<ReturnType<typeof probeLectureDom>>>> =
    isWatch && watchTabId
      ? withCheckTimeout(probeLectureDom(watchTabId), timeoutMs)
          .then(data => ({ok: true as const, data}))
          .catch(error => ({ok: false as const, error}))
      : Promise.resolve({na: true as const});

  const probeChapPromise: Promise<Probe<Awaited<ReturnType<typeof probeChaptersDom>>>> =
    isWatch && watchTabId
      ? withCheckTimeout(probeChaptersDom(watchTabId, watchVideoId), timeoutMs)
          .then(data => ({ok: true as const, data}))
          .catch(error => ({ok: false as const, error}))
      : Promise.resolve({na: true as const});

  const geminiPromise: Promise<
    Probe<{originGranted?: boolean; aiState?: Awaited<ReturnType<typeof getAiRuntimeState>>}>
  > = withCheckTimeout(
    (async () => {
      const [originGranted, aiState] = await Promise.all([
        globalThis.chrome?.permissions?.contains?.({origins: [GEMINI_ORIGIN]}),
        getAiRuntimeState(hasGeminiKey ? 'present' : ''),
      ]);
      return {originGranted, aiState};
    })(),
    timeoutMs,
  )
    .then(data => ({ok: true as const, data}))
    .catch(error => ({ok: false as const, error}));

  const storagePromise: Promise<Probe<{idbOk: boolean; idbErr: string; hasSession: boolean}>> = withCheckTimeout(
    (async () => {
      let idbOk = true;
      let idbErr = '';
      try {
        await readHistory(watchVideoId || '__self_check__');
      } catch (error) {
        idbOk = false;
        idbErr = describeError(error);
      }
      const hasSession = Boolean(globalThis.chrome?.storage?.session?.get);
      return {idbOk, idbErr, hasSession};
    })(),
    timeoutMs,
  )
    .then(data => ({ok: true as const, data}))
    .catch(error => ({ok: false as const, error}));

  const screenshotPermPromise = withCheckTimeout(
    (async () => {
      const hasActiveTab = await globalThis.chrome?.permissions?.contains?.({permissions: ['activeTab']});
      return {hasActiveTab};
    })(),
    timeoutMs,
  )
    .then(data => ({ok: true as const, data}))
    .catch(() => ({ok: true, data: {hasActiveTab: undefined}}));

  const [domRes, chapRes, geminiRes, storageRes, permRes] = await Promise.all([
    probeDomPromise,
    probeChapPromise,
    geminiPromise,
    storagePromise,
    screenshotPermPromise,
  ]);

  const items: CheckItem[] = [tabItem];
  const dom = domRes.ok ? domRes.data : null;
  if (dom) {
    meta.transcriptCount = dom.transcriptSegmentsVisible ?? 0;
    meta.trackCount = dom.activeTrackCues ?? 0;
    meta.rollingCount = dom.capturedLines ?? 0;
  }

  // 2. Player
  if (domRes.na) {
    items.push({
      id: 'player',
      label: 'Player',
      status: 'na',
      message: 'Not applicable (no YouTube video open).',
      nextStep: '',
    });
  } else if (!domRes.ok || !dom) {
    const timedOut = asRecord(domRes.error)?.code === 'TIMEOUT';
    items.push({
      id: 'player',
      label: 'Player',
      status: 'fail',
      message: timedOut ? 'Timed out' : 'Player not found. Reload the page.',
      nextStep: 'Reload the YouTube tab and run Self-check again.',
      technical: describeError(domRes.error),
      errorCode: timedOut ? 'TIMEOUT' : 'PLAYER_PROBE_ERR',
    });
  } else if (!dom?.playerFound || !dom?.videoFound || dom.readyState < 1) {
    items.push({
      id: 'player',
      label: 'Player',
      status: 'fail',
      message: 'Player not found. Reload the page.',
      nextStep: 'Refresh the YouTube page or wait for the video to start loading.',
      technical: `playerFound=${Boolean(dom?.playerFound)}, videoFound=${Boolean(dom?.videoFound)}, readyState=${dom?.readyState ?? 0}`,
      errorCode: 'PLAYER_MISSING',
    });
  } else if (dom.ad) {
    items.push({
      id: 'player',
      label: 'Player',
      status: 'warn',
      message: 'An ad is currently playing.',
      nextStep: 'Notes resume automatically once the video starts.',
      technical: 'movie_player has ad-showing/ad-interrupting class.',
      errorCode: 'AD_PLAYING',
    });
  } else {
    items.push({
      id: 'player',
      label: 'Player',
      status: 'ok',
      message: `Player ready (${dom.duration}s video).`,
      nextStep: '',
    });
  }

  // 3. Captions: transcript rows
  if (domRes.na) {
    items.push({
      id: 'captions_transcript',
      label: 'Captions: transcript rows',
      status: 'na',
      message: 'Not applicable.',
      nextStep: '',
    });
  } else if (!domRes.ok || !dom) {
    const timedOut = asRecord(domRes.error)?.code === 'TIMEOUT';
    items.push({
      id: 'captions_transcript',
      label: 'Captions: transcript rows',
      status: timedOut ? 'fail' : 'warn',
      message: timedOut ? 'Timed out' : 'No rows found in the transcript panel.',
      nextStep: 'Open "Show transcript" below the video if available.',
      technical: describeError(domRes.error),
      errorCode: timedOut ? 'TIMEOUT' : 'TRANSCRIPT_PROBE_ERR',
    });
  } else if (dom.transcriptSegmentsVisible > 0) {
    items.push({
      id: 'captions_transcript',
      label: 'Captions: transcript rows',
      status: 'ok',
      message: `${dom.transcriptSegmentsVisible} transcript rows visible.`,
      nextStep: '',
    });
  } else {
    items.push({
      id: 'captions_transcript',
      label: 'Captions: transcript rows',
      status: dom.activeTrackCues > 0 || dom.capturedLines > 0 ? 'warn' : 'fail',
      message: 'No rows found in the transcript panel.',
      nextStep: dom.showTranscriptButtonFound
        ? 'Expand the video description and click "Show transcript" for full-lecture notes.'
        : 'Use CC subtitles instead if this video has no transcript panel.',
      technical: `transcriptSegmentsVisible=0, showTranscriptButtonFound=${Boolean(dom.showTranscriptButtonFound)}`,
      errorCode: 'NO_TRANSCRIPT_ROWS',
    });
  }

  // 4. Captions: text track
  if (domRes.na) {
    items.push({
      id: 'captions_track',
      label: 'Captions: text track',
      status: 'na',
      message: 'Not applicable.',
      nextStep: '',
    });
  } else if (!domRes.ok || !dom) {
    const timedOut = asRecord(domRes.error)?.code === 'TIMEOUT';
    items.push({
      id: 'captions_track',
      label: 'Captions: text track',
      status: 'fail',
      message: timedOut ? 'Timed out' : 'Turn on CC, or this video has no captions.',
      nextStep: 'Click CC on the YouTube player.',
      technical: describeError(domRes.error),
      errorCode: timedOut ? 'TIMEOUT' : 'TRACK_PROBE_ERR',
    });
  } else if (dom.activeTrackCues > 0) {
    items.push({
      id: 'captions_track',
      label: 'Captions: text track',
      status: 'ok',
      message: `${dom.activeTrackCues} track cues available.`,
      nextStep: '',
    });
  } else {
    items.push({
      id: 'captions_track',
      label: 'Captions: text track',
      status: dom.transcriptSegmentsVisible > 0 || dom.capturedLines > 0 ? 'warn' : 'fail',
      message: 'Turn on CC, or this video has no captions.',
      nextStep:
        dom.ccButtonFound && !dom.ccButtonDisabled
          ? 'Click the CC button on YouTube to enable subtitles.'
          : 'This video appears to have no YouTube captions.',
      technical: `textTracksCount=${dom.textTracksCount}, activeTrackCues=0, ccEnabled=${dom.ccEnabled}`,
      errorCode: 'NO_TEXT_TRACK',
    });
  }

  // 5. Captions: rolling
  if (domRes.na) {
    items.push({
      id: 'captions_rolling',
      label: 'Captions: rolling',
      status: 'na',
      message: 'Not applicable.',
      nextStep: '',
    });
  } else if (!domRes.ok || !dom) {
    const timedOut = asRecord(domRes.error)?.code === 'TIMEOUT';
    items.push({
      id: 'captions_rolling',
      label: 'Captions: rolling',
      status: 'fail',
      message: timedOut ? 'Timed out' : "Couldn't capture live captions.",
      nextStep: 'Turn on CC and let the video play briefly.',
      technical: describeError(domRes.error),
      errorCode: timedOut ? 'TIMEOUT' : 'ROLLING_PROBE_ERR',
    });
  } else if (dom.rollingActive && (dom.capturedLines > 0 || dom.ccEnabled)) {
    items.push({
      id: 'captions_rolling',
      label: 'Captions: rolling',
      status: 'ok',
      message:
        dom.capturedLines > 0
          ? `Capturing live captions (${dom.capturedLines} lines).`
          : 'Collector active — waiting for spoken captions.',
      nextStep: '',
    });
  } else {
    items.push({
      id: 'captions_rolling',
      label: 'Captions: rolling',
      status: dom.transcriptSegmentsVisible > 0 || dom.activeTrackCues > 0 ? 'warn' : 'fail',
      message: "Couldn't capture live captions.",
      nextStep: 'Make sure CC is enabled while playback is running.',
      technical: `rollingActive=${dom.rollingActive}, capturedLines=${dom.capturedLines}, captionWindowFound=${dom.captionWindowFound}`,
      errorCode: 'NO_ROLLING_CC',
    });
  }

  // 6. Chapters (Warning, not Failed)
  if (chapRes.na) {
    items.push({id: 'chapters', label: 'Chapters', status: 'na', message: 'Not applicable.', nextStep: ''});
  } else if (!chapRes.ok) {
    const timedOut = asRecord(chapRes.error)?.code === 'TIMEOUT';
    items.push({
      id: 'chapters',
      label: 'Chapters',
      status: timedOut ? 'fail' : 'warn',
      message: timedOut ? 'Timed out' : 'No chapters found. Using timed sections.',
      nextStep: 'Notes still work in timed 30-second sections.',
      technical: describeError(chapRes.error),
      errorCode: timedOut ? 'TIMEOUT' : 'CHAPTER_PROBE_ERR',
    });
  } else {
    const ch = chapRes.data;
    const count = Math.max(target?.chapters?.length ?? 0, ch?.chapterCount ?? 0);
    meta.chapterSource = ch?.detectedSource || target?.chapterSource || 'none';
    meta.chapterCount = count;
    if (count >= 2) {
      items.push({
        id: 'chapters',
        label: 'Chapters',
        status: 'ok',
        message: `${count} chapters found (${meta.chapterSource}).`,
        nextStep: '',
      });
    } else {
      items.push({
        id: 'chapters',
        label: 'Chapters',
        status: 'warn',
        message: 'No chapters found. Using timed sections.',
        nextStep: 'This video has fewer than 2 chapters; automatic 30s sections are used.',
        technical: `native=${ch?.nativeMarkers ?? 0}, panel=${ch?.panelCount ?? 0}, descLen=${ch?.descriptionLength ?? 0}`,
        errorCode: 'NO_CHAPTERS',
      });
    }
  }

  // 7. Gemini / Built-in AI
  if (!geminiRes.ok) {
    items.push({
      id: 'gemini',
      label: 'Gemini',
      status: 'fail',
      message: 'Timed out',
      nextStep: 'Re-run Self-check.',
      technical: describeError(geminiRes.error),
      errorCode: 'TIMEOUT',
    });
  } else if (!hasGeminiKey) {
    const ai = geminiRes.data.aiState;
    if (ai?.engine === 'chrome' && ai.chromeReady) {
      items.push({
        id: 'gemini',
        label: 'AI Engine',
        status: 'ok',
        message: 'Chrome Built-in AI (on-device) is active.',
        nextStep: '',
      });
    } else if (ai?.chromeSupported && ai.needsDownload) {
      items.push({
        id: 'gemini',
        label: 'AI Engine',
        status: 'warn',
        message: 'Chrome Built-in AI needs one-time download.',
        nextStep: 'Click Enable Chrome Built-in AI in Settings or paste a Gemini API key.',
        technical: `languageModel=${ai.capabilities.languageModel}, summarizer=${ai.capabilities.summarizer}`,
        errorCode: 'CHROME_AI_DOWNLOADABLE',
      });
    } else {
      items.push({
        id: 'gemini',
        label: 'Gemini',
        status: 'warn',
        message: 'Gemini is not connected.',
        nextStep: 'Paste your Gemini API key in Settings or the 3-step setup guide.',
        technical: 'No API key stored in memory or session storage.',
        errorCode: 'GEMINI_NO_KEY',
      });
    }
  } else if (geminiRes.data.originGranted === false) {
    items.push({
      id: 'gemini',
      label: 'Gemini',
      status: 'fail',
      message: 'Gemini is not connected.',
      nextStep: 'Click Connect in Settings and allow Chrome permission for generativelanguage.googleapis.com.',
      technical: 'Host permission denied or revoked.',
      errorCode: 'GEMINI_NO_PERMISSION',
    });
  } else {
    items.push({
      id: 'gemini',
      label: 'Gemini',
      status: 'ok',
      message: 'Gemini key and origin permission are active.',
      nextStep: '',
    });
  }

  // 8. Storage
  if (!storageRes.ok) {
    items.push({
      id: 'storage',
      label: 'Storage',
      status: 'fail',
      message: 'Timed out',
      nextStep: 'Restart Chrome or reload the extension.',
      technical: describeError(storageRes.error),
      errorCode: 'TIMEOUT',
    });
  } else if (!storageRes.data.idbOk) {
    items.push({
      id: 'storage',
      label: 'Storage',
      status: 'fail',
      message: "History can't be saved.",
      nextStep: 'Check Chrome site/extension storage settings. You can still export current notes.',
      technical: storageRes.data.idbErr || 'IndexedDB open failed.',
      errorCode: 'IDB_FAIL',
    });
  } else if (!storageRes.data.hasSession) {
    items.push({
      id: 'storage',
      label: 'Storage',
      status: 'warn',
      message: 'The key will only be remembered for this panel.',
      nextStep: 'chrome.storage.session is unavailable in this environment; reconnect if you close the panel.',
      technical: 'chrome.storage.session API missing.',
      errorCode: 'NO_SESSION_STORAGE',
    });
  } else {
    items.push({
      id: 'storage',
      label: 'Storage',
      status: 'ok',
      message: 'IndexedDB history and session storage are available.',
      nextStep: '',
    });
  }

  // 9. Screenshot
  if (domRes.na) {
    items.push({id: 'screenshot', label: 'Screenshot', status: 'na', message: 'Not applicable.', nextStep: ''});
  } else if (!domRes.ok || !dom) {
    items.push({
      id: 'screenshot',
      label: 'Screenshot',
      status: 'warn',
      message: 'Open NoteStream from the toolbar.',
      nextStep: 'Click the NoteStream extension icon on the YouTube tab to grant screenshot access.',
      technical: describeError(domRes.error),
      errorCode: 'SCREENSHOT_PROBE_ERR',
    });
  } else if (dom?.canCanvasRead || permRes.data?.hasActiveTab) {
    items.push({
      id: 'screenshot',
      label: 'Screenshot',
      status: 'ok',
      message: dom?.canCanvasRead ? 'Canvas frame capture is ready.' : 'Toolbar capture fallback is ready.',
      nextStep: '',
    });
  } else {
    items.push({
      id: 'screenshot',
      label: 'Screenshot',
      status: 'fail',
      message: 'Open NoteStream from the toolbar.',
      nextStep: 'Launch the panel from the toolbar button on this YouTube tab.',
      technical: `canCanvasRead=${Boolean(dom?.canCanvasRead)}, activeTabPerm=${Boolean(permRes.data?.hasActiveTab)}`,
      errorCode: 'NO_CAPTURE_PATH',
    });
  }

  const overall = items.some(i => i.status === 'fail') ? 'fail' : items.some(i => i.status === 'warn') ? 'warn' : 'ok';
  return {checkedAt: Date.now(), videoId, overall, meta, items};
}
