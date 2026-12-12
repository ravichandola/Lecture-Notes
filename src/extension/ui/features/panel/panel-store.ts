import {hasProductAccess} from '../../../backend/platform/cloud/workspace.ts';
import {
  lectureId,
  lectureSource,
  localLectureId,
  udemyLecturePath,
  webLectureId,
  webLectureUrl,
} from '../../../backend/domain/lecture-source.ts';
import {openLocalPlayerTab, readLocalLecture, seekLocalLecture} from '../../../backend/platform/local/player.ts';
import {readUdemyLecture, seekUdemyLecture} from '../../../backend/platform/udemy/player.ts';
import {readWebLecture, seekWebLecture} from '../../../backend/platform/web/player.ts';
import {
  chapterAt,
  cleanRows,
  isTransientScriptError,
  makeSections,
  sectionAt,
  timestamp,
  videoLink,
} from '../../../backend/domain/transcript.ts';
import {readChapters} from '../../../backend/platform/youtube/chapters.ts';
import {readLecture, seekLecture} from '../../../backend/platform/youtube/player.ts';
import {GEMINI_ORIGIN} from '../../../backend/platform/gemini.ts';
import {
  explainCapturedSlide,
  generateSectionNotes,
  transformStudyText,
  translateStudyText,
} from '../../../backend/platform/ai/client.ts';
import {detectLanguageWithChrome} from '../../../backend/platform/chrome-ai/language.ts';
import type {TextTransformAction, TranslationTargetCode} from '../../../backend/platform/ai/client.ts';
import {activateChromeAi, getAiRuntimeState, setAiMode} from '../../../backend/platform/ai/router.ts';
import type {AiMode, AiRuntimeState} from '../../../backend/platform/ai/router.ts';
import {captureFrame, usefulFrame} from '../../../backend/platform/youtube/frames.ts';
import {recordStudy} from '../../common/fx/xp-store.ts';
import {
  deleteLectureNotes,
  deleteSectionRecords,
  HISTORY_CHANNEL,
  isOwnHistoryChange,
  notifyHistoryChange,
  readHistory,
  writeHistory,
} from '../../../backend/database/history.ts';
import {
  DEFAULT_LANGUAGE,
  LANGUAGE_IDS,
  createLanguageMap,
  isSupportedLanguage,
  languageLabel,
} from '../../../backend/domain/languages.ts';
import {buildFlashcards, dailyDeck, reviewedToday} from '../../../backend/study/revision.ts';
import {exportLectureNotes} from '../exports/note-export.ts';
import {checkLectureEnvironment} from '../diagnostics/self-check.ts';
import type {Language} from '../../../backend/domain/languages.ts';
import type {
  Chapter,
  InterviewQuestion,
  Lecture,
  NoteEdits,
  NoteSection,
  NoteTopic,
  QuizResult,
  Revision,
  Screenshot,
} from '../../../backend/domain/lecture.ts';
import type {CaptionRow} from '../../../backend/domain/timeline.ts';
import {asList, asRecord} from '../../../backend/domain/validation.ts';
import type {CapturedFrame} from '../../../backend/platform/youtube/frames.ts';
import {readRevision} from '../../../backend/database/history.ts';
import {
  readCaption,
  readChapters as readStoredChapters,
  readScreenshot,
  readStoredEdits,
  readStoredSummary,
} from '../../../backend/database/record-values.ts';
import type {QuizArchive} from '../../../backend/study/revision.ts';
import type {ExportOptions, ExportRequest} from '../exports/note-export.ts';

type Scope = 'follow' | 'all';
type HistoryPart = readonly [string, unknown];
type Playback = Lecture & {
  time: number;
  duration: number;
  paused: boolean;
  ended?: boolean;
  seeking?: boolean;
  ad?: boolean;
};
type SavedFrame = Screenshot & {visual?: CapturedFrame['visual']};
type SavedSummary = {
  status?: 'ready';
  first: number;
  last: number;
  topics: NoteTopic[];
  signature?: string;
  previous?: never;
};
type Summary = SavedSummary | {status: 'pending'; previous?: SavedSummary; first?: never; last?: never; topics?: never};
interface LanguageState {
  summaries: Map<number, Summary>;
  edits: Map<number, NoteEdits>;
  undo: Map<number, SavedSummary>;
  regenErrors: Map<number, string>;
  practice: {
    active?: unknown;
    quiz: {result?: QuizResult; stale?: boolean};
    interview: {result?: {questions: InterviewQuestion[]}; stale?: boolean};
  };
  archive: QuizArchive;
  revision: Revision;
  notesClearedUntil: number;
  failure?: {attempts: number; until: number; message: string};
}

interface PanelSession {
  id: string;
  tabId: number;
  videoId: string;
  lecture?: Playback;
  watchedThrough: number;
  pausedAt: number;
  captionAttemptAt: number;
  attempted: boolean;
  fullTrack: boolean;
  fullTranscript: boolean;
  chapters: Chapter[];
  chapterSource: string;
  nextChapterCheck: number;
  chapterChecks: number;
  transcript: CaptionRow[];
  cues: CaptionRow[];
  captions: CaptionRow[];
  rows: CaptionRow[];
  archivedRows: CaptionRow[];
  savedRows: Map<string, string>;
  language: Language;
  languages: Record<Language, LanguageState>;
  frames: Map<number, SavedFrame>;
  autoFrames: boolean;
  scope: Scope;
  frameAttemptAt: number;
  frameBusy: boolean;
  frameStatus: string;
  selectedChapter?: number;
  historyStatus?: string;
  historyReady?: Promise<void>;
  savingHistory?: boolean;
  savedProgress?: string;
  manualCapture?: boolean;
  captureQueued?: boolean;
  lastFrameSample?: number;
  detectedLanguage?: string;
  detectChecked?: boolean;
}

interface PanelJob {
  target: PanelSession;
  language: Language;
  controller: AbortController;
}
/** `live` jobs cover the section being watched right now; pausing cancels only those. */
interface NotesJob extends PanelJob {
  entryId: number;
  previous?: SavedSummary;
  apiKey?: string;
  live: boolean;
}

function restoreFrame(value: unknown): SavedFrame | undefined {
  const frame = readScreenshot(value);
  if (!frame) return undefined;
  const analysis = asRecord(asRecord(value)?.visual);
  return analysis?.pixels instanceof Uint8Array &&
    typeof analysis.edgeRatio === 'number' &&
    typeof analysis.flatRatio === 'number'
    ? {
        ...frame,
        visual: {
          pixels: new Uint8Array(analysis.pixels),
          edgeRatio: analysis.edgeRatio,
          flatRatio: analysis.flatRatio,
        },
      }
    : frame;
}

function restoreStudyRecord(state: LanguageState, kind: string, id: string, value: unknown): void {
  const data = asRecord(value);
  if (!data) return;
  if (kind === 'miss' && typeof data.key === 'string' && typeof data.front === 'string') {
    state.archive[data.key] = data as unknown as QuizArchive[string];
  }
  if (kind === 'revision') state.revision = readRevision(data);
  if (kind === 'practice' && Array.isArray(data.questions)) {
    if (id === 'quiz') state.practice.quiz.result = data as unknown as QuizResult;
    if (id === 'interview') state.practice.interview.result = data as {questions: InterviewQuestion[]};
  }
}

export {formatSelfCheckReport} from '../diagnostics/self-check.ts';

const VISUAL_CUE =
  /\b(?:slide|diagram|figure|whiteboard|chart|graph|equation|formula|code|table|sketch|draw|look here|see here|notice|on (?:the )?(?:screen|board)|screen (?:par|pe)|board (?:par|pe)|dekho|yahan|likha)\b/i;
const MAX_AI_JOBS = 2;
const sessions = new Map<string, PanelSession>();
const listeners = new Set<() => void>();
const aiJobs = new Set<NotesJob>();
let tab: chrome.tabs.Tab | undefined;
let session: PanelSession | undefined;
let key: string | undefined;
let regenJob: (PanelJob & {sectionId: number}) | undefined;
let reading = false;
let refreshRequested = false;
let retryRequested = false;
let tabRevision = 0;
let connecting = false;
let connectedPulse = 0;
let feedback = '';
let playbackError = '';
let requiresExtension = false;
let pollFailStreak = 0;
let selfCheckReport: Awaited<ReturnType<typeof checkLectureEnvironment>> | null = null;
let selfCheckBusy = false;
let aiDownloadProgress: {percent: number; label: string} | null = null;
let aiState: AiRuntimeState = {
  mode: 'auto',
  hasGeminiKey: false,
  engine: 'none',
  chromeSupported: false,
  chromeReady: false,
  needsDownload: false,
  capabilities: {
    languageModel: 'unavailable',
    languageModelVision: 'unavailable',
    summarizer: 'unavailable',
    writer: 'unavailable',
    rewriter: 'unavailable',
    proofreader: 'unavailable',
    translator: false,
    languageDetector: 'unavailable',
  },
};
let view = createView();

function hasReadyAi() {
  return aiState.engine === 'gemini' ? Boolean(key) : aiState.engine === 'chrome' && aiState.chromeReady;
}

async function refreshAiState() {
  aiState = await getAiRuntimeState(key ?? '');
  publish();
  void summarizeReady();
}

export function getSnapshot() {
  return view;
}

export function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function publish() {
  view = createView();
  for (const listener of listeners) listener();
}

function newLanguageState(): LanguageState {
  return {
    summaries: new Map(),
    edits: new Map(),
    undo: new Map(),
    regenErrors: new Map(),
    practice: {interview: {}, quiz: {}},
    archive: {},
    revision: {cards: {}, weakTopics: {}},
    notesClearedUntil: -1,
  };
}

async function restoreHistory(target: PanelSession) {
  try {
    const records = await readHistory(target.videoId);
    const captions: CaptionRow[] = [];
    for (const {part, value} of records) {
      const [kind, language, id] = part.split(':');
      const data = asRecord(value);
      if (kind === 'progress' && data) {
        target.watchedThrough = typeof data.watchedThrough === 'number' ? data.watchedThrough : 0;
        target.chapters = readStoredChapters(data.chapters);
        target.fullTranscript = Boolean(data.fullTranscript);
        target.lecture = {
          id: target.videoId,
          title: typeof data.title === 'string' ? data.title : target.videoId,
          duration: typeof data.duration === 'number' ? data.duration : 0,
          time: 0,
          paused: true,
        };
      } else if (kind === 'view' && data) {
        target.scope = data.scope === 'all' ? 'all' : 'follow';
        target.language = isSupportedLanguage(data.language) ? data.language : DEFAULT_LANGUAGE;
        target.selectedChapter = typeof data.selectedChapter === 'number' ? data.selectedChapter : undefined;
        target.autoFrames = typeof data.autoFrames === 'boolean' ? data.autoFrames : true;
        const practice = asRecord(data.practice);
        for (const name of LANGUAGE_IDS) {
          if (practice?.[name] !== undefined) target.languages[name].practice.active = practice[name];
        }
      } else if (kind === 'rows') {
        captions.push(
          ...asList(value)
            .map(readCaption)
            .filter(row => row !== undefined),
        );
        target.savedRows.set(part, JSON.stringify(value));
      } else if (kind === 'frame') {
        const frame = restoreFrame(value);
        if (frame) target.frames.set(Number(language), frame);
      } else if (isSupportedLanguage(language)) {
        const state = target.languages[language];
        if (kind === 'notes') {
          const summary = readStoredSummary(value, Number(id));
          if (summary) state.summaries.set(Number(id), summary);
        } else if (kind === 'edits') {
          state.edits.set(Number(id), readStoredEdits(value));
        } else if (kind === 'cleared' && typeof value === 'number' && Number.isFinite(value)) {
          state.notesClearedUntil = value;
        } else {
          restoreStudyRecord(state, kind, id, value);
        }
      }
    }
    target.archivedRows = target.rows = cleanRows(captions);
  } catch (error) {
    target.historyStatus = 'Could not load saved lecture history.';
    console.warn(error);
  }
}

async function syncStudyData(target: PanelSession) {
  try {
    const records = await readHistory(target.videoId);
    const nextFrames = new Map<number, SavedFrame>();
    for (const {part, value} of records) {
      const [kind, language, id] = part.split(':');
      if (kind === 'frame') {
        const frame = restoreFrame(value);
        if (frame) nextFrames.set(Number(language), frame);
      } else if (isSupportedLanguage(language)) {
        restoreStudyRecord(target.languages[language], kind, id, value);
      }
    }
    target.frames = nextFrames;
  } catch (error) {
    console.warn(error);
  }
}

/**
 * Picks up notes another open page (Study Studio, another panel) saved for this lecture, e.g. after a language
 * switch there. Only sections this panel has nothing for are filled, so in-flight or newer local notes win.
 */
async function mergeSavedNotes(target: PanelSession) {
  let changed = false;
  try {
    for (const {part, value} of await readHistory(target.videoId)) {
      const [kind, language, id] = part.split(':');
      if (kind !== 'notes' || !isSupportedLanguage(language)) continue;
      const summaries = target.languages[language].summaries;
      const sectionId = Number(id);
      if (summaries.has(sectionId)) continue;
      const summary = readStoredSummary(value, sectionId);
      if (!summary) continue;
      summaries.set(sectionId, summary);
      changed = true;
    }
  } catch (error) {
    console.warn(error);
  }
  return changed;
}

async function remember(target: PanelSession, parts: readonly HistoryPart[]) {
  try {
    await writeHistory(target.videoId, parts);
    if (parts.some(([part]) => part.startsWith('notes:') || part.startsWith('edits:'))) {
      notifyHistoryChange('notes-updated', target.videoId);
    }
    return true;
  } catch (error) {
    target.historyStatus = 'Could not save lecture history. You can still export these notes.';
    if (target === session) publish();
    console.warn(error);
    return false;
  }
}

function rememberView(target: PanelSession) {
  const {language, scope, selectedChapter, autoFrames, languages} = target;
  const practice = Object.fromEntries(LANGUAGE_IDS.map(id => [id, languages[id].practice.active]));
  void remember(target, [['view', {language, scope, selectedChapter, autoFrames, practice}]]);
}

async function checkpoint(target: PanelSession) {
  if (target.savingHistory || !target.lecture) return;
  const {title, duration} = target.lecture;
  const progress = {
    title,
    duration,
    chapters: target.chapters,
    fullTranscript: target.fullTranscript,
    watchedThrough: Math.ceil(target.watchedThrough),
  };
  const signature = JSON.stringify(progress);
  const changes = new Map<string, string>();
  const parts: HistoryPart[] = [];
  if (signature !== target.savedProgress) parts.push(['progress', progress]);
  for (const {start, rows} of makeSections(target.rows)) {
    const part = 'rows:' + start;
    const serialized = JSON.stringify(rows);
    if (target.savedRows.get(part) === serialized) continue;
    parts.push([part, rows]);
    changes.set(part, serialized);
  }
  if (!parts.length) return;
  target.savingHistory = true;
  if (await remember(target, parts)) {
    target.savedProgress = signature;
    for (const [part, serialized] of changes) target.savedRows.set(part, serialized);
  }
  target.savingHistory = false;
}

function selectSession(active: chrome.tabs.Tab | undefined, id: string | null | false) {
  const sessionId = id && active?.id !== undefined ? active.id + ':' + id : undefined;
  if (session?.id === sessionId) {
    tab = active;
    return;
  }
  cancelAiJobs();
  regenJob?.controller.abort();
  tab = active;
  session = undefined;
  feedback = '';
  if (!sessionId || active?.id === undefined || !id) return;

  session = sessions.get(sessionId) ?? {
    id: sessionId,
    tabId: active.id,
    videoId: id,
    lecture: undefined,
    watchedThrough: 0,
    pausedAt: 0,
    captionAttemptAt: 0,
    attempted: false,
    fullTrack: false,
    fullTranscript: false,
    chapters: [],
    chapterSource: '',
    nextChapterCheck: 0,
    chapterChecks: 0,
    transcript: [],
    cues: [],
    captions: [],
    rows: [],
    archivedRows: [],
    savedRows: new Map(),
    language: DEFAULT_LANGUAGE,
    languages: createLanguageMap(newLanguageState),
    frames: new Map(),
    autoFrames: true,
    scope: 'follow',
    frameAttemptAt: 0,
    frameBusy: false,
    frameStatus: '',
  };
  sessions.delete(sessionId);
  sessions.set(sessionId, session);
  if (sessions.size > 6) {
    const oldest = sessions.keys().next().value;
    if (oldest !== undefined) sessions.delete(oldest);
  }
  session.historyReady ??= restoreHistory(session);
  feedback = session.languages[session.language].failure?.message || '';
  publish();
}

function mergeCaptions(previous: CaptionRow[], current: CaptionRow[]) {
  const latest = new Map<number, string[]>();
  for (const row of current) {
    const texts = latest.get(row.start);
    if (texts) texts.push(row.text);
    else latest.set(row.start, [row.text]);
  }
  const kept = previous.filter(
    row => !latest.get(row.start)?.some(text => text === row.text || text.startsWith(row.text + ' ')),
  );
  return cleanRows([...kept, ...current]);
}

function missingCaptions(fallback: CaptionRow[], preferred: CaptionRow[], lookback = 3) {
  if (!preferred.length) return fallback;
  let index = 0;
  return fallback.filter(row => {
    while ((preferred[index]?.start ?? Infinity) < row.start - lookback) index++;
    return !((preferred[index]?.start ?? Infinity) <= row.start + 3);
  });
}

function updateSources(target: PanelSession, snapshot: NonNullable<Awaited<ReturnType<typeof readLecture>>>) {
  if (snapshot.transcript.length) target.transcript = mergeCaptions(target.transcript, snapshot.transcript);
  if (snapshot.cues.length) target.cues = cleanRows([...target.cues, ...snapshot.cues]);
  if (snapshot.captions.length) target.captions = mergeCaptions(target.captions, snapshot.captions);
  target.fullTrack ||= snapshot.fullTrack && snapshot.cues.length > 0;
  target.fullTranscript ||= Boolean(target.transcript.length || target.fullTrack);

  const cues = missingCaptions(target.cues, target.transcript, 8);
  const captions = missingCaptions(target.captions, target.transcript, 8);
  const live = missingCaptions(captions, target.cues, target.fullTrack ? 8 : 3);
  const current = cleanRows([...target.transcript, ...cues, ...live]);
  target.rows = cleanRows([...current, ...missingCaptions(target.archivedRows, current)]);
  if (!target.detectChecked && target.rows.length >= 2) {
    target.detectChecked = true;
    const sample = target.rows
      .slice(0, 6)
      .map(row => row.text)
      .join(' ');
    void detectLanguageWithChrome(sample)
      .then(detected => {
        if (detected && target === session) {
          target.detectedLanguage = detected.language;
          publish();
        }
      })
      .catch(() => {});
  }
}

export async function update(retry = false) {
  retryRequested ||= retry;
  if (reading) {
    refreshRequested = true;
    return;
  }
  reading = true;
  const revision = tabRevision;
  const manual = retryRequested;
  retryRequested = false;
  try {
    let [active] = await chrome.tabs.query({active: true, currentWindow: true});
    if (revision !== tabRevision) return;
    playbackError = '';
    const url = active?.url ? new URL(active.url) : null;
    let id = lectureId(url) ?? webLectureId(url);
    if (!id && session && (!active || active.url?.startsWith('chrome-extension://'))) {
      const lectureTab = await chrome.tabs.get(session.tabId).catch(() => null);
      if (revision !== tabRevision) return;
      const lectureUrl = lectureTab?.url ? new URL(lectureTab.url) : null;
      const previousId = lectureId(lectureUrl) ?? webLectureId(lectureUrl);
      if (lectureTab && previousId === session.videoId) {
        active = lectureTab;
        id = previousId;
      }
    }
    // Any web page could be a lecture, so one without a loaded video is not treated as one.
    const web = id ? webLectureUrl(id) : null;
    if (web && id && session?.videoId !== id) {
      const found = active?.id === undefined ? null : await readWebLecture(active.id, id, web).catch(() => null);
      if (revision !== tabRevision) return;
      if (!found) id = null;
    }
    selectSession(active, id);
    if (!session) {
      pollFailStreak = 0;
      publish();
      return;
    }
    const target = session;
    await target.historyReady;
    if (revision !== tabRevision) return;
    const first = !target.attempted;
    if (first) target.captionAttemptAt = Date.now();
    const udemyPath = udemyLecturePath(target.videoId);
    const localId = localLectureId(target.videoId);
    const webUrl = webLectureUrl(target.videoId);
    const checkChapters =
      !udemyPath &&
      !localId &&
      !webUrl &&
      (manual || (target.chapterSource !== 'native' && Date.now() >= target.nextChapterCheck));
    const [snapshot, metadata] = await Promise.all([
      udemyPath
        ? readUdemyLecture(target.tabId, target.videoId, udemyPath)
        : localId
          ? readLocalLecture(target.tabId, target.videoId)
          : webUrl
            ? readWebLecture(target.tabId, target.videoId, webUrl)
            : readLecture(target.tabId, first || manual, manual || Date.now() - target.captionAttemptAt >= 3500),
      checkChapters ? readChapters(target.tabId, target.videoId).catch(() => null) : null,
    ]);
    if (revision !== tabRevision) return;
    if (checkChapters) {
      target.chapterChecks++;
      target.nextChapterCheck = Date.now() + (target.chapterChecks < 5 ? 2500 : 15000);
    }
    const canUpdateChapters = target.chapterSource !== 'native' || metadata?.source === 'native';
    const nativeUpgrade = target.chapterSource !== 'native' && metadata?.source === 'native';
    if (metadata && canUpdateChapters && (nativeUpgrade || metadata.chapters.length >= target.chapters.length)) {
      target.chapterSource = metadata.source;
      if (JSON.stringify(target.chapters) !== JSON.stringify(metadata.chapters)) target.chapters = metadata.chapters;
    }
    if (!snapshot || snapshot.id !== target.videoId) {
      publish();
      return;
    }
    if (
      localId &&
      'chapters' in snapshot &&
      Array.isArray(snapshot.chapters) &&
      snapshot.chapters.length &&
      JSON.stringify(target.chapters) !== JSON.stringify(snapshot.chapters)
    ) {
      target.chapterSource = 'native';
      target.chapters = snapshot.chapters;
    }
    target.attempted = true;
    pollFailStreak = 0;
    updateSources(target, snapshot);
    const previous = target.lecture;
    if (snapshot.ad) {
      target.lecture = {...snapshot, time: previous?.time ?? 0, duration: previous?.duration ?? 0};
    } else {
      target.lecture = snapshot;
      if (!snapshot.seeking) target.watchedThrough = Math.max(target.watchedThrough, snapshot.time);
    }
    if (snapshot.paused && !snapshot.ad && !snapshot.seeking) {
      if (!target.pausedAt || snapshot.time !== previous?.time) target.pausedAt = Date.now();
      // Stop live note generation for the section being watched; backfill of already-watched
      // sections (e.g. after switching note language) keeps running.
      if (!snapshot.ended) cancelAiJobs(job => job.live);
    } else {
      target.pausedAt = 0;
    }
    publish();
    void checkpoint(target);
    void summarizeReady();
    void takeFrame();
  } catch (error) {
    if (revision !== tabRevision) return;
    console.warn(error);
    pollFailStreak += 1;
    const failedProvider = session
      ? udemyLecturePath(session.videoId)
        ? 'Udemy'
        : localLectureId(session.videoId)
          ? 'local video'
          : webLectureUrl(session.videoId)
            ? 'video'
            : 'YouTube'
      : 'YouTube';
    if (isTransientScriptError(error)) {
      if (pollFailStreak >= 5) {
        playbackError = 'Could not read this ' + failedProvider + ' tab.';
        publish();
      } else if (pollFailStreak >= 3) {
        publish();
      }
      return;
    }
    if (pollFailStreak < 5) {
      if (pollFailStreak >= 3) publish();
      return;
    }
    playbackError = 'Could not read this ' + failedProvider + ' tab.';
    publish();
  } finally {
    reading = false;
    if (refreshRequested) {
      refreshRequested = false;
      void update();
    }
  }
}

function sectionEntries(target = session, includeSaved = false): NoteSection[] {
  if (!target?.lecture) return [];
  const {language} = target;
  const {summaries, edits, undo, regenErrors} = target.languages[language];
  let until = target.scope === 'all' && target.fullTranscript ? Infinity : target.watchedThrough;
  if (includeSaved) {
    for (const summary of summaries.values()) until = Math.max(until, summary.last ?? summary.previous?.last ?? 0);
  }
  const languageState = target.languages[language];
  const clearedUntil = languageState?.notesClearedUntil ?? -1;
  const active = sectionAt(target.chapters, target.lecture.time).start;
  const entries = new Map<number, NoteSection>();
  for (const {start: id, limit, chapter, rows} of makeSections(target.rows, until, target.chapters)) {
    const signature = JSON.stringify(rows);
    const summary = summaries.get(id);
    const edit = edits.get(id);
    const topics = summary?.topics ?? summary?.previous?.topics;
    const skippedSection = Boolean(
      summary && summary.status !== 'pending' && !summary.topics?.length && !edit?.userLines?.length,
    );
    const clearedOut = !summary && !edit?.userLines?.length && clearedUntil >= rows[0].start;
    const current = target.scope === 'follow' && id === active && !clearedOut && !skippedSection;
    const state =
      summary?.status === 'pending'
        ? 'pending'
        : topics
          ? topics.length
            ? 'ready'
            : 'skipped'
          : clearedOut
            ? 'skipped'
            : hasReadyAi()
              ? 'waiting'
              : 'captions';
    entries.set(id, {
      id,
      limit,
      chapter,
      start: rows[0].start,
      end: rows.at(-1)?.start ?? rows[0].start,
      rows,
      frames: [],
      signature,
      state,
      topics,
      current,
      language,
      edits: edit,
      canUndo: undo.has(id),
      regenerating: regenJob?.sectionId === id && regenJob?.language === language && regenJob?.target === target,
      regenError: regenErrors.get(id) || '',
    });
  }
  for (const [id, saved] of summaries) {
    const summary = saved.status === 'pending' ? saved.previous : saved;
    if (entries.has(id) || !summary?.topics?.length || summary.first > until) continue;
    const range = sectionAt(target.chapters, summary.first);
    if (entries.get(range.start)?.topics?.length) continue;
    entries.set(id, {
      id,
      chapter: range.chapter,
      start: summary.first,
      end: summary.last,
      rows: [],
      frames: [],
      topics: summary.topics,
      state: 'ready',
      language,
      edits: edits.get(id),
      canUndo: undo.has(id),
      regenerating: regenJob?.sectionId === id && regenJob?.language === language && regenJob?.target === target,
      regenError: regenErrors.get(id) || '',
    });
  }
  const entryList = [...entries.values()].sort((a, b) => a.id - b.id);
  for (const frame of [...target.frames.values()].sort((a, b) => a.start - b.start)) {
    const {start: id, chapter} = sectionAt(target.chapters, frame.start);
    let entry = entries.get(id);
    if (!entry && entryList.length) {
      const sameChapter = entryList.filter(item => item.chapter?.start === chapter?.start);
      const pool = sameChapter.length ? sameChapter : entryList;
      entry = pool.reduce((best, item) =>
        Math.abs(item.start - frame.start) < Math.abs(best.start - frame.start) ? item : best,
      );
    }
    if (!entry) {
      entry = {id, chapter, start: frame.start, end: frame.start, rows: [], frames: []};
      entries.set(id, entry);
      entryList.push(entry);
    }
    entry.frames.push(frame);
    entry.start = Math.min(entry.start, frame.start);
    entry.end = Math.max(entry.end, frame.start);
  }
  return [...entries.values()].sort((a, b) => a.id - b.id);
}

function readingChapter(target?: PanelSession) {
  return (
    target?.chapters.find(chapter => chapter.start === target.selectedChapter) ??
    (target?.lecture && chapterAt(target.chapters, target.lecture.time))
  );
}

function hasNotes(entry: NoteSection) {
  return (
    Boolean(entry.topics?.length) ||
    entry.state === 'captions' ||
    entry.frames.length > 0 ||
    Boolean(entry.edits?.userLines?.length)
  );
}

export function selectLanguage(language: unknown) {
  if (!session || !isSupportedLanguage(language) || session.language === language) return;
  cancelAiJobs();
  regenJob?.controller.abort();
  session.language = language;
  rememberView(session);
  feedback = session.languages[language].failure?.message || '';
  publish();
  void summarizeReady();
}

function createView() {
  const lecture = session?.lecture;
  const ready = Boolean(session?.rows.length);
  const chapter = readingChapter(session);
  const allEntries = sectionEntries();
  const chapterEntries = chapter ? allEntries.filter(entry => entry.chapter?.start === chapter.start) : allEntries;
  const entries = chapterEntries.filter(
    entry =>
      hasNotes(entry) ||
      entry.state === 'pending' ||
      (entry.current && entry.state !== 'skipped' && entry.rows.length > 0),
  );
  const language = session?.language ?? DEFAULT_LANGUAGE;
  const failure = session?.languages[language].failure;
  const resumeAt = session?.watchedThrough ?? 0;
  const finished = lecture?.duration && resumeAt >= lecture.duration - 1;
  const waiting = chapterEntries.some(entry => entry.state === 'waiting');
  const hasSavedLanguageNotes =
    [...(session?.languages[language].summaries.values() ?? [])].some(
      summary => summary.topics?.length || summary.previous?.topics?.length,
    ) || [...(session?.languages[language].edits.values() ?? [])].some(edit => edit.userLines?.length);
  const canExport = allEntries.some(hasNotes) || hasSavedLanguageNotes;
  const hasVisibleContent = entries.length > 0 || allEntries.some(hasNotes) || Boolean(session?.frames.size);
  const canClearNotes = Boolean(session && (canExport || hasVisibleContent));
  const clearedFlag = (session?.languages[language]?.notesClearedUntil ?? -1) >= 0;
  const notesCleared = Boolean(session && clearedFlag && !entries.length && !hasSavedLanguageNotes);
  const hasClearedNotesToResume = Boolean(session && clearedFlag && !hasSavedLanguageNotes);
  const revisionEntries = session ? sectionEntries(session, true) : [];
  const state = session?.languages[language];
  const flashcardsList = session
    ? buildFlashcards({
        videoId: session.videoId,
        entries: revisionEntries,
        archive: state?.archive,
        quizResult: state?.practice.quiz.result,
        revision: state?.revision,
        language,
      })
    : [];
  const languageCounts = createLanguageMap(id =>
    [...(session?.languages[id].summaries.values() ?? [])].reduce(
      (count, summary) => count + ((summary.topics ?? summary.previous?.topics)?.length || 0),
      0,
    ),
  );
  return {
    sessionId: session?.id,
    videoId: session?.videoId,
    source: session ? lectureSource(session.videoId) : undefined,
    udemy: Boolean(session && udemyLecturePath(session.videoId)),
    local: Boolean(session && localLectureId(session.videoId)),
    web: Boolean(session && webLectureUrl(session.videoId)),
    lecture,
    ready,
    resumeAt,
    language,
    languageCounts,
    languageNote:
      session && !hasSavedLanguageNotes
        ? 'Notes for ' + languageLabel(language) + ' generate separately for this language.'
        : '',
    entries,
    chapter,
    chapters: session?.chapters ?? [],
    selectedChapter: session?.selectedChapter,
    scope: session?.scope ?? 'follow',
    fullTranscript: Boolean(session?.fullTranscript),
    autoFrames: session?.autoFrames ?? true,
    capturing: Boolean(session?.manualCapture || session?.captureQueued),
    connected: Boolean(key),
    connecting,
    connectedPulse,
    aiMode: aiState.mode,
    aiEngine: aiState.engine,
    aiReady: hasReadyAi(),
    chromeAiSupported: aiState.chromeSupported,
    chromeAiReady: aiState.chromeReady,
    chromeAiNeedsDownload: aiState.needsDownload,
    chromeAiCapabilities: aiState.capabilities,
    aiDownloadProgress,
    detectedLanguage: session?.detectedLanguage,
    feedback,
    playbackError,
    requiresExtension,
    canExport,
    canClearNotes,
    notesCleared,
    pollFailStreak,
    showSelfCheckHint: Boolean(
      pollFailStreak >= 3 ||
      (session?.attempted &&
        !ready &&
        !session?.lecture?.ad &&
        session.captionAttemptAt > 0 &&
        Date.now() - session.captionAttemptAt >= 15000),
    ),
    selfCheck: selfCheckReport,
    selfCheckBusy,
    frameStatus: session?.frameStatus ?? '',
    historyStatus: session?.historyStatus ?? '',
    canRetry: Boolean(hasReadyAi() && failure && !failure.until),
    canResumeNotes: Boolean(hasReadyAi() && ready && hasClearedNotesToResume),
    canResume: Boolean(lecture && !lecture.ad && !lecture.ended && !finished && resumeAt - lecture.time >= 5),
    emptyMessage: notesCleared
      ? 'Notes cleared'
      : waiting && lecture?.paused && !lecture.ended
        ? 'Paused — press Play to generate ' + languageLabel(language) + ' notes'
        : waiting
          ? 'Waiting for ' + languageLabel(language) + ' notes'
          : chapter
            ? 'No notes for this chapter yet'
            : ready
              ? 'No notes yet'
              : 'Waiting for captions',
    flashcards: {dueCount: dailyDeck(flashcardsList, reviewedToday(state?.revision.cards)).length},
  };
}

export type PanelView = ReturnType<typeof createView>;

function cancelAiJobs(which: (job: NotesJob) => boolean = () => true) {
  for (const job of aiJobs) {
    if (!which(job)) continue;
    job.controller.abort();
    aiJobs.delete(job);
    const summaries = job.target?.languages[job.language]?.summaries;
    if (summaries?.get(job.entryId)?.status === 'pending') {
      if (job.previous) summaries.set(job.entryId, job.previous);
      else summaries.delete(job.entryId);
    }
  }
}

export function isSectionEligible(
  item: NoteSection,
  {
    scope,
    ended,
    paused: isPaused = false,
    watchedThrough,
    pausedAt,
    activeBucket,
    now = Date.now(),
  }: {
    scope: Scope;
    ended?: boolean;
    paused?: boolean;
    watchedThrough: number;
    pausedAt: number;
    activeBucket: number;
    now?: number;
  },
) {
  const watched = watchedThrough >= (item.limit ?? Infinity) + 2;
  // While paused, no new live notes are generated; sections already watched can still be filled in,
  // which is what makes switching the note language while paused work.
  if (isPaused && !ended) return watched;
  const paused = Boolean(pausedAt && now - pausedAt >= 6000);
  return (
    scope === 'all' ||
    Boolean(ended) ||
    watched ||
    (paused && item.id === activeBucket) ||
    (item.id === activeBucket && item.rows.length >= 2 && item.end - item.start >= 5)
  );
}

function summarizeReady() {
  const target = session;
  const lecture = target?.lecture;
  if (!hasReadyAi() || !target || !lecture || lecture.ad || lecture.seeking) return;
  const {language} = target;
  const state = target.languages[language];
  const {failure, summaries} = state;
  if (failure && (!failure.until || Date.now() < failure.until)) return;

  const limit = failure || aiState.engine === 'chrome' ? 1 : MAX_AI_JOBS;
  let started = false;
  while (aiJobs.size < limit) {
    const queue = sectionEntries(target);
    const activeBucket = sectionAt(target.chapters, lecture.time).start;
    const now = Date.now();
    const candidates = queue.filter(item => {
      if (!item.rows.length) return false;
      if (state.notesClearedUntil >= item.start) return false;
      const saved = summaries.get(item.id);
      if (saved?.status === 'pending') return false;
      if (!needsNotes(item, saved, state.edits.get(item.id))) return false;
      return isSectionEligible(item, {
        scope: target.scope,
        ended: lecture.ended,
        paused: lecture.paused,
        watchedThrough: target.watchedThrough,
        pausedAt: target.pausedAt,
        activeBucket,
        now,
      });
    });
    const entry = candidates.find(item => item.id === activeBucket) ?? candidates[0];
    if (!entry) break;

    const previousHeadings = queue
      .filter(item => item.id < entry.id && item.chapter?.start === entry.chapter?.start)
      .flatMap(item => item.topics?.map(topic => topic.heading) ?? [])
      .slice(-5);
    const controller = new AbortController();
    const current = summaries.get(entry.id);
    const previous = current?.status === 'pending' ? current.previous : current;
    const live = !lecture.ended && target.watchedThrough < (entry.limit ?? Infinity) + 2;
    const job = {target, language, entryId: entry.id, previous, controller, apiKey: key, live};
    aiJobs.add(job);
    summaries.set(entry.id, {status: 'pending', previous});
    started = true;
    void runAiJob(job, entry, previousHeadings);
  }
  if (started) publish();
}

async function runAiJob(job: NotesJob, entry: NoteSection, previousHeadings: string[]) {
  const {target, language, previous, controller} = job;
  const state = target.languages[language];
  const {summaries} = state;
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, 35000);
  try {
    const topics = await generateSectionNotes({
      geminiKey: job.apiKey,
      rows: entry.rows,
      previousHeadings,
      signal: controller.signal,
      chapterTitle: entry.chapter?.title,
      language,
    });
    if (!controller.signal.aborted) {
      const summary = {
        topics,
        signature: entry.signature,
        first: entry.rows[0].start,
        last: entry.rows.at(-1)?.start ?? entry.start,
      };
      summaries.set(entry.id, summary);
      void remember(target, [['notes:' + language + ':' + entry.id, summary]]);
      if (topics.length) void recordStudy({type: 'notes', videoId: target.videoId, language, sectionId: entry.id});
      state.failure = undefined;
      if (target === session && target.language === language) feedback = '';
    }
  } catch (error) {
    if (!controller.signal.aborted || timedOut) {
      const attempts = (state.failure?.attempts ?? 0) + 1;
      const temporary =
        timedOut ||
        error instanceof TypeError ||
        error instanceof SyntaxError ||
        ['parse', 'network', 'empty'].includes(String(asRecord(error)?.code ?? ''));
      const delay = asRecord(error)?.retryAfter;
      const retryAfter = typeof delay === 'number' ? delay : temporary ? 3500 : undefined;
      const autoRetry = retryAfter !== undefined && attempts < 3;
      const silentRetry = autoRetry && attempts === 1;
      const message = timedOut
        ? 'Gemini is responding slowly.'
        : error instanceof TypeError
          ? 'Could not reach Gemini.'
          : error instanceof SyntaxError
            ? 'Gemini returned an incomplete response.'
            : error instanceof Error
              ? error.message
              : 'Could not generate notes.';
      const visibleMessage = silentRetry ? '' : autoRetry ? message + ' Retrying automatically.' : message;
      state.failure = {
        attempts,
        until: autoRetry ? Date.now() + (retryAfter ?? 0) * attempts : 0,
        message: visibleMessage,
      };
      if (target === session && target.language === language) feedback = visibleMessage;
    }
  } finally {
    clearTimeout(timer);
    if (summaries.get(entry.id)?.status === 'pending') {
      if (previous) summaries.set(entry.id, previous);
      else summaries.delete(entry.id);
    }
    if (aiJobs.delete(job)) {
      publish();
      void summarizeReady();
    }
  }
}

function needsNotes(entry: NoteSection, saved?: Summary, edits?: NoteEdits) {
  if (edits?.locked) return false;
  if (!saved) return true;
  if (saved.status === 'pending') return false;
  if (saved.signature === entry.signature) return false;
  if (entry.rows[0].start < saved.first - 1) return true;
  return (entry.rows.at(-1)?.start ?? entry.start) > saved.last + (entry.current ? 10 : 1);
}

async function saveSessionKey(newKey: string) {
  try {
    const storage = globalThis.chrome?.storage?.session;
    if (!storage) return false;
    await storage.set({geminiKey: newKey});
    return true;
  } catch {
    return false;
  }
}

export async function takeFrame(manual = false) {
  if (!hasProductAccess('screenshots')) return;
  const target = session;
  const lecture = target?.lecture;
  if (!target || !tab || !lecture || lecture.ad || lecture.seeking) return;
  if (target.frameBusy) {
    if (manual) {
      target.captureQueued = true;
      publish();
    }
    return;
  }
  const saved = [...target.frames.values()];
  const activeSection = sectionAt(target.chapters, lecture.time);
  const sectionHasFrame = saved.some(frame => sectionAt(target.chapters, frame.start).start === activeSection.start);
  const minTimeGap = sectionHasFrame ? 20 : 5;
  if (
    !manual &&
    (!target.autoFrames ||
      lecture.ended ||
      Date.now() - target.frameAttemptAt < 7000 ||
      saved.length >= 120 ||
      saved.some(frame => Math.abs(frame.start - lecture.time) < minTimeGap))
  )
    return;
  if (!manual && lecture.paused && target.lastFrameSample === lecture.time) return;

  target.frameBusy = true;
  target.manualCapture = manual;
  target.frameAttemptAt = Date.now();
  if (manual) {
    target.frameStatus = '';
    publish();
  }
  try {
    const captured = await captureFrame(target.tabId, tab.windowId, lecture.id);
    if (target !== session || (!manual && !target.autoFrames)) return;
    if (captured) {
      target.lastFrameSample = lecture.time;
      const visualCue = target.rows.some(
        row => row.start <= captured.start + 1 && row.start >= captured.start - 12 && VISUAL_CUE.test(row.text),
      );
      const chapter = chapterAt(target.chapters, captured.start);
      const capturedSection = sectionAt(target.chapters, captured.start);
      const capturedSectionHasFrame = saved.some(
        frame => sectionAt(target.chapters, frame.start).start === capturedSection.start,
      );
      const overview = !capturedSectionHasFrame && (captured.start - capturedSection.start >= 2 || captured.start >= 2);
      if (!manual && !usefulFrame(captured, saved, visualCue, overview)) return;
      const id = Math.floor(captured.start);
      target.frames.set(id, captured);
      void remember(target, [['frame:' + id, captured]]);
      if (manual && readingChapter(target) !== chapter) {
        target.selectedChapter = undefined;
        rememberView(target);
      }
      target.frameStatus = manual ? 'Screenshot saved at ' + timestamp(captured.start) + '.' : '';
    } else if (manual) {
      target.frameStatus = 'Keep most of the lecture video visible and try again.';
    }
  } catch (error) {
    if (isTransientScriptError(error)) {
      console.warn(error);
    } else if (/activeTab|all_urls|permission/i.test(error instanceof Error ? error.message : String(error))) {
      target.frameStatus = 'For screenshots, open NoteStream from Chrome’s toolbar on the video tab.';
    } else if (manual && error instanceof Error && error.message.startsWith('The video capture is blank.')) {
      target.frameStatus = error.message;
    } else if (manual) {
      target.frameStatus = 'Could not capture this video frame. Try again when the video is ready.';
    }
  } finally {
    target.frameBusy = false;
    target.manualCapture = false;
    const queued = target.captureQueued;
    target.captureQueued = false;
    if (target === session) {
      if (queued) void takeFrame(true);
      else publish();
    }
  }
}

export async function connect(value: string) {
  const newKey = value.trim();
  if (!newKey || connecting) return false;
  connecting = true;
  publish();
  try {
    if (!(await chrome.permissions.request({origins: [GEMINI_ORIGIN]}))) {
      feedback = 'Allow access to Gemini to connect.';
      return false;
    }
    const saved = await saveSessionKey(newKey);
    key = newKey;
    connectedPulse += 1;
    clearNoteFailures();
    aiState = await getAiRuntimeState(key);
    feedback = saved ? 'Gemini connected.' : 'Gemini connected for this panel. Reconnect when you reopen it.';
    void summarizeReady();
    return true;
  } catch {
    feedback = 'Could not connect Gemini. Try again.';
    return false;
  } finally {
    connecting = false;
    publish();
  }
}

function clearNoteFailures() {
  for (const target of sessions.values()) {
    for (const state of Object.values(target.languages)) state.failure = undefined;
  }
}

export async function disconnect() {
  cancelAiJobs();
  regenJob?.controller.abort();
  key = undefined;
  connectedPulse = 0;
  clearNoteFailures();
  try {
    await globalThis.chrome?.storage?.session?.remove?.('geminiKey');
  } catch {
    feedback = 'Restart Chrome to clear the saved Gemini session key.';
    publish();
    return;
  }
  aiState = await getAiRuntimeState('');
  feedback =
    aiState.engine === 'chrome' && aiState.chromeReady
      ? 'Gemini disconnected. Using Chrome Built-in AI.'
      : 'Gemini disconnected.';
  publish();
  void summarizeReady();
}

export async function switchAiMode(mode: AiMode) {
  cancelAiJobs();
  regenJob?.controller.abort();
  clearNoteFailures();
  await setAiMode(mode);
  aiState = await getAiRuntimeState(key ?? '');
  feedback =
    aiState.engine === 'chrome'
      ? aiState.chromeReady
        ? 'Switched to Chrome Built-in AI (on-device).'
        : 'Chrome Built-in AI needs one-time model setup.'
      : aiState.engine === 'gemini'
        ? 'Switched to Gemini Cloud API.'
        : mode === 'gemini'
          ? 'Paste a Gemini API key to use Gemini Cloud.'
          : 'Chrome Built-in AI is unavailable on this device. Connect Gemini instead.';
  publish();
  void summarizeReady();
}

export async function enableBuiltInAi() {
  if (aiDownloadProgress) return false;
  aiDownloadProgress = {percent: 0, label: 'Preparing Chrome AI…'};
  feedback = '';
  publish();
  try {
    await activateChromeAi((percent, label) => {
      aiDownloadProgress = {percent, label};
      publish();
    });
    aiState = await getAiRuntimeState(key ?? '');
    feedback = aiState.chromeReady
      ? 'Chrome Built-in AI is ready.'
      : 'Chrome Built-in AI could not be initialized on this device.';
    return aiState.chromeReady;
  } catch (error) {
    feedback = error instanceof Error ? error.message : 'Could not initialize Chrome Built-in AI.';
    return false;
  } finally {
    aiDownloadProgress = null;
    publish();
    void summarizeReady();
  }
}

export function retryNotes() {
  if (!session) return;
  session.languages[session.language].failure = undefined;
  feedback = '';
  publish();
  void summarizeReady();
}

export function selectChapter(start?: number) {
  if (!session) return;
  session.selectedChapter = start;
  rememberView(session);
  publish();
}

export async function jumpTo(start: number, followPlayback = false) {
  const target = session;
  if (!target?.lecture || !tab) return;
  const path = udemyLecturePath(target.videoId);
  const localId = localLectureId(target.videoId);
  const webUrl = webLectureUrl(target.videoId);
  const moved = await (
    path
      ? seekUdemyLecture(target.tabId, path, start)
      : localId
        ? seekLocalLecture(target.tabId, localId, start)
        : webUrl
          ? seekWebLecture(target.tabId, webUrl, start)
          : seekLecture(target.tabId, target.videoId, start)
  ).catch(() => false);
  if (!moved) {
    if (localId) await openLocalPlayerTab(localId, start);
    else await chrome.tabs.create({url: videoLink(target.videoId, start)});
    return;
  }
  if (session !== target) return;
  if (followPlayback) selectChapter(undefined);
  void update();
}

export async function openLocalVideo() {
  if (!hasProductAccess('player')) return;
  await openLocalPlayerTab();
}

export async function transformUserNote(
  text: string,
  action: TextTransformAction,
  sectionId?: number,
): Promise<string> {
  const target = session;
  if (!target || !hasReadyAi()) return text;
  const entry = sectionId !== undefined ? sectionEntries(target, true).find(item => item.id === sectionId) : undefined;
  const context =
    entry?.rows?.map(row => row.text).join(' ') ||
    entry?.topics?.map(t => `${t.heading}: ${t.explanation}`).join(' ') ||
    '';
  return transformStudyText({
    geminiKey: key,
    text,
    action,
    language: target.language,
    context,
  });
}

async function transformSectionTopics(
  sectionId: number,
  fallbackError: string,
  mapTopic: (topic: NoteTopic, context: string, language: Language, signal: AbortSignal) => Promise<NoteTopic>,
) {
  const target = session;
  if (!target || !hasReadyAi() || regenJob) return;
  const language = target.language;
  const state = target.languages[language];
  if (!state) return;
  const current = state.summaries.get(sectionId);
  const previousSummary = current?.status === 'pending' ? current.previous : current;
  if (!previousSummary?.topics?.length) return;

  const controller = new AbortController();
  const job = {target, language, sectionId, controller};
  regenJob = job;
  state.regenErrors.delete(sectionId);
  publish();
  try {
    const entry = sectionEntries(target, true).find(item => item.id === sectionId);
    const context = entry?.rows?.map(row => row.text).join(' ') ?? '';
    const updatedTopics = await Promise.all(
      previousSummary.topics.map(topic => mapTopic(topic, context, language, controller.signal)),
    );
    if (!controller.signal.aborted) {
      state.undo.set(sectionId, previousSummary);
      const summary = {...previousSummary, topics: updatedTopics};
      state.summaries.set(sectionId, summary);
      void remember(target, [['notes:' + language + ':' + sectionId, summary]]);
    }
  } catch (error) {
    if (!controller.signal.aborted) {
      state.regenErrors.set(
        sectionId,
        (error instanceof Error ? error.message : fallbackError) + ' Kept previous notes.',
      );
    }
  } finally {
    if (regenJob === job) regenJob = undefined;
    publish();
  }
}

export async function rewriteSectionNotes(sectionId: number, style: 'shorter' | 'longer' | 'simpler' | 'formal') {
  await transformSectionTopics(sectionId, 'Could not rewrite notes.', async (topic, context, language, signal) => ({
    ...topic,
    explanation: await transformStudyText({
      geminiKey: key,
      text: topic.explanation,
      action: style,
      language,
      context,
      signal,
    }),
  }));
}

export async function translateSectionNotes(sectionId: number, targetLanguage: TranslationTargetCode) {
  const sourceLanguage = session?.detectedLanguage;
  await transformSectionTopics(sectionId, 'Could not translate notes.', async (topic, _context, _language, signal) => ({
    ...topic,
    heading: await translateStudyText({geminiKey: key, text: topic.heading, targetLanguage, sourceLanguage, signal}),
    explanation: await translateStudyText({
      geminiKey: key,
      text: topic.explanation,
      targetLanguage,
      sourceLanguage,
      signal,
    }),
    points: await Promise.all(
      topic.points.map(async point => ({
        ...point,
        text: await translateStudyText({geminiKey: key, text: point.text, targetLanguage, sourceLanguage, signal}),
      })),
    ),
  }));
}

export async function explainFrame(start: number) {
  if (!hasProductAccess('screenshots')) return;
  const target = session;
  if (!target || !hasReadyAi()) return '';
  const id = Math.floor(start);
  const existing = target.frames.get(id) ?? [...target.frames.values()].find(item => item.start === start);
  if (!existing) return '';
  const frameKey = Math.floor(existing.start);
  const context = target.rows
    .filter(row => Math.abs(row.start - existing.start) <= 20)
    .map(row => row.text)
    .join(' ');
  try {
    const explanation = await explainCapturedSlide({
      geminiKey: key,
      image: existing.image,
      language: target.language,
      context,
    });
    if (!explanation) return '';
    const updated: SavedFrame = {...existing, explanation};
    target.frames.set(frameKey, updated);
    const {visual: _visual, ...persisted} = updated;
    void remember(target, [['frame:' + frameKey, persisted]]);
    if (target === session) {
      target.frameStatus = 'Slide explanation saved at ' + timestamp(existing.start) + '.';
      publish();
    }
    return explanation;
  } catch (error) {
    if (target === session) {
      target.frameStatus = error instanceof Error ? error.message : 'Could not explain this slide.';
      publish();
    }
    return '';
  }
}

export function selectScope(scope: Scope) {
  if (!session) return;
  session.scope = scope;
  rememberView(session);
  publish();
  void summarizeReady();
}

export function setAutoFrames(enabled: boolean) {
  if (!session) return;
  session.autoFrames = enabled;
  session.frameStatus = '';
  session.frameAttemptAt = 0;
  rememberView(session);
  publish();
  if (enabled) void takeFrame();
}

export function getExportRequest(format: ExportRequest['format']): ExportRequest | null {
  if (!session?.lecture) return null;
  const all = sectionEntries(session, true).filter(hasNotes);
  if (!all.length) return null;
  const chapter = readingChapter(session);
  const current = chapter ? all.filter(entry => entry.chapter?.start === chapter.start) : [];
  const state = session.languages[session.language];
  return {
    format,
    all,
    current,
    chapter,
    language: session.language,
    lecture: session.lecture,
    quizResult: state.practice.quiz.result,
    interviewResult: state.practice.interview.result,
    revision: state.revision,
  };
}

function getOrCreateEdits(state: LanguageState, sectionId: number): Required<NoteEdits> {
  const existing = state.edits.get(sectionId);
  return {
    userLines: existing?.userLines ? [...existing.userLines] : [],
    ratings: existing?.ratings ? {...existing.ratings} : {},
    locked: Boolean(existing?.locked),
  };
}

export function saveUserNote(sectionId: number, afterTopic: number, text: string, noteId?: string) {
  const target = session;
  if (!target) return;
  const language = target.language;
  const state = target.languages[language];
  const clean = typeof text === 'string' ? text.trim() : '';
  if (!state || !clean) return;
  const edits = getOrCreateEdits(state, sectionId);
  if (noteId) {
    edits.userLines = edits.userLines.map(line => (line.id === noteId ? {...line, text: clean} : line));
  } else {
    edits.userLines.push({id: crypto.randomUUID(), text: clean, afterTopic, createdAt: Date.now()});
  }
  edits.locked = true;
  state.edits.set(sectionId, edits);
  void remember(target, [['edits:' + language + ':' + sectionId, edits]]);
  publish();
}

export function deleteUserNote(sectionId: number, noteId: string) {
  const target = session;
  if (!target) return;
  const language = target.language;
  const state = target.languages[language];
  if (!state) return;
  const edits = getOrCreateEdits(state, sectionId);
  edits.userLines = edits.userLines.filter(line => line.id !== noteId);
  state.edits.set(sectionId, edits);
  void remember(target, [['edits:' + language + ':' + sectionId, edits]]);
  publish();
}

export async function runSelfCheck({timeoutMs = 3000} = {}) {
  if (selfCheckBusy) return selfCheckReport;
  selfCheckBusy = true;
  publish();
  try {
    selfCheckReport = await checkLectureEnvironment({target: session, tab, hasGeminiKey: Boolean(key), timeoutMs});
    return selfCheckReport;
  } finally {
    selfCheckBusy = false;
    publish();
  }
}

export function rateTopic(sectionId: number, topicIndex: number, rating: 'good' | 'bad', reason = '') {
  const target = session;
  if (!target) return;
  const language = target.language;
  const state = target.languages[language];
  if (!state) return;
  const edits = getOrCreateEdits(state, sectionId);
  const keyName = String(topicIndex);
  const current = edits.ratings[keyName];
  if (current?.rating === rating && (rating !== 'bad' || (current.reason || '') === reason)) {
    delete edits.ratings[keyName];
  } else {
    edits.ratings[keyName] = rating === 'bad' && reason ? {rating, reason} : {rating};
    if (rating === 'good') edits.locked = true;
  }
  state.edits.set(sectionId, edits);
  void remember(target, [['edits:' + language + ':' + sectionId, edits]]);
  publish();
}

export async function regenerateSection(sectionId: number, hint = '') {
  const target = session;
  if (!target) return;
  const language = target.language;
  const state = target.languages[language];
  if (!hasReadyAi() || !target || !state || regenJob) return;
  const queue = sectionEntries(target, true);
  const entry = queue.find(item => item.id === sectionId);
  const sectionRows = entry?.rows?.length
    ? entry.rows
    : (makeSections(target.rows, Infinity, target.chapters).find(sec => sec.start === sectionId)?.rows ?? []);
  if (!sectionRows.length) {
    state.regenErrors.set(sectionId, 'Captions for this section are not loaded.');
    publish();
    return;
  }
  const previousHeadings = queue
    .filter(item => item.id < sectionId && item.chapter?.start === entry?.chapter?.start)
    .flatMap(item => item.topics?.map(topic => topic.heading) ?? [])
    .slice(-5);
  const current = state.summaries.get(sectionId);
  const previousSummary = current?.status === 'pending' ? current.previous : current;
  const controller = new AbortController();
  const job = {target, language, sectionId, controller};
  regenJob = job;
  state.regenErrors.delete(sectionId);
  publish();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, 35000);
  try {
    const topics = await generateSectionNotes({
      geminiKey: key,
      rows: sectionRows,
      previousHeadings,
      signal: controller.signal,
      chapterTitle: entry?.chapter?.title,
      language,
      hint,
    });
    if (!controller.signal.aborted && topics.length) {
      if (previousSummary) state.undo.set(sectionId, previousSummary);
      const summary = {
        topics,
        signature: JSON.stringify(sectionRows),
        first: sectionRows[0].start,
        last: sectionRows.at(-1)?.start ?? sectionRows[0].start,
      };
      state.summaries.set(sectionId, summary);
      const edits = state.edits.get(sectionId);
      const parts: HistoryPart[] = [['notes:' + language + ':' + sectionId, summary]];
      if (edits && Object.keys(edits.ratings ?? {}).length) {
        const nextEdits = {...edits, ratings: {}};
        state.edits.set(sectionId, nextEdits);
        parts.push(['edits:' + language + ':' + sectionId, nextEdits]);
      }
      if (state.practice.quiz.result) state.practice.quiz.stale = true;
      if (state.practice.interview.result) state.practice.interview.stale = true;
      void remember(target, parts);
    } else if (!controller.signal.aborted) {
      state.regenErrors.set(sectionId, 'Could not generate updated notes — kept your previous notes.');
    }
  } catch (error) {
    if (!controller.signal.aborted || timedOut) {
      const message = timedOut
        ? 'Regenerate timed out. Kept previous notes.'
        : error instanceof TypeError
          ? 'Could not reach Gemini. Kept previous notes.'
          : (error instanceof Error ? error.message : 'Could not regenerate notes.') + ' Kept previous notes.';
      state.regenErrors.set(sectionId, message);
    }
  } finally {
    clearTimeout(timer);
    if (regenJob === job) regenJob = undefined;
    publish();
  }
}

export function undoRegenerate(sectionId: number) {
  const target = session;
  if (!target) return;
  const language = target.language;
  const state = target.languages[language];
  if (!state || !state.undo.has(sectionId)) return;
  const previous = state.undo.get(sectionId);
  if (!previous) return;
  state.undo.delete(sectionId);
  state.summaries.set(sectionId, previous);
  state.regenErrors.delete(sectionId);
  void remember(target, [['notes:' + language + ':' + sectionId, previous]]);
  publish();
}

export async function deleteSection(sectionId: number) {
  const target = session;
  if (!target) return;
  const language = target.language;
  const state = target.languages[language];
  if (!target || !state) return;
  for (const job of aiJobs) {
    if (job.target === target && job.language === language && job.entryId === sectionId) {
      job.controller.abort();
      aiJobs.delete(job);
    }
  }
  if (regenJob?.target === target && regenJob?.language === language && regenJob?.sectionId === sectionId) {
    regenJob.controller.abort();
    regenJob = undefined;
  }
  const existing = sectionEntries(target, true).find(item => item.id === sectionId);
  const frameIds = [];
  const startBounds = existing ? existing.frames.map(f => Math.floor(f.start)) : [];
  for (const [id, frame] of target.frames) {
    if (startBounds.includes(id) || sectionAt(target.chapters, frame.start).start === sectionId) {
      frameIds.push(id);
      target.frames.delete(id);
    }
  }
  state.edits.delete(sectionId);
  state.undo.delete(sectionId);
  state.regenErrors.delete(sectionId);
  const signature = existing?.signature || (existing?.rows?.length ? JSON.stringify(existing.rows) : '');
  const first = existing?.rows?.[0]?.start ?? existing?.start ?? sectionId;
  const last = existing?.rows?.at(-1)?.start ?? existing?.end ?? sectionId;
  const skippedSummary = {topics: [], signature, first, last};
  state.summaries.set(sectionId, skippedSummary);
  if (state.practice.quiz.result) state.practice.quiz.stale = true;
  if (state.practice.interview.result) state.practice.interview.stale = true;
  publish();
  await deleteSectionRecords(target.videoId, language, sectionId, frameIds).catch(error => console.warn(error));
  await remember(target, [['notes:' + language + ':' + sectionId, skippedSummary]]);
}

export async function clearAllNotes() {
  const target = session;
  if (!target) return;
  cancelAiJobs();
  regenJob?.controller.abort();
  regenJob = undefined;
  const clearedUntil =
    target.scope === 'all' && target.fullTranscript
      ? Math.max(target.lecture?.duration || 0, target.rows.at(-1)?.start ?? 0, 1e9)
      : Math.max(target.watchedThrough ?? 0, target.lecture?.time ?? 0, 0);
  for (const id of LANGUAGE_IDS) {
    const langState = target.languages[id];
    langState.summaries.clear();
    langState.edits.clear();
    langState.undo.clear();
    langState.regenErrors.clear();
    langState.failure = undefined;
    langState.notesClearedUntil = clearedUntil;
    if (langState.practice.quiz.result) langState.practice.quiz.stale = true;
    if (langState.practice.interview.result) langState.practice.interview.stale = true;
  }
  target.frames.clear();
  target.frameStatus = '';
  feedback = '';
  publish();
  try {
    await deleteLectureNotes(target.videoId);
    await writeHistory(
      target.videoId,
      LANGUAGE_IDS.map(id => ['cleared:' + id, clearedUntil]),
    );
    notifyHistoryChange('notes-updated', target.videoId);
    notifyHistoryChange('frames-cleared', target.videoId);
  } catch (error) {
    console.warn(error);
  }
}

export async function resumeNotes() {
  const target = session;
  if (!target) return;
  const language = target.language;
  const state = target.languages[language];
  if (!target || !state) return;
  state.notesClearedUntil = -1;
  publish();
  await writeHistory(target.videoId, [['cleared:' + language, -1]]).catch(error => console.warn(error));
  void summarizeReady();
}

export async function exportNotes(request: ExportRequest, chapterOnly: boolean, options: ExportOptions = {}) {
  let message;
  try {
    message = await exportLectureNotes(request, chapterOnly, options);
  } catch {
    message = 'Could not export notes. Try again.';
  }
  if (message) {
    feedback = message;
    publish();
  }
}

export async function openStudy(studyTab = 'notes') {
  if (!hasProductAccess('studio')) return;
  const api = globalThis.chrome;
  if (!api?.runtime?.getURL || !api?.tabs?.create) return;
  const baseUrl = api.runtime.getURL('extension/pages/study.html');
  const params = new URLSearchParams();
  if (session?.videoId) params.set('video', session.videoId);
  if (session?.language) params.set('lang', session.language);
  if (studyTab) params.set('tab', studyTab);
  const url = baseUrl + '?' + params.toString();
  try {
    const existing = await api.tabs.query?.({url: baseUrl + '*'});
    if (existing?.[0]?.id !== undefined) {
      await api.tabs.update(existing[0].id, {url, active: true});
      if (existing[0].windowId != null) await api.windows?.update?.(existing[0].windowId, {focused: true});
      return;
    }
  } catch {
    // Fallback to creating a new Study tab.
  }
  await api.tabs.create({url});
}

export function startPanel() {
  const api = globalThis.chrome;
  let stopped = false;
  let interval: ReturnType<typeof setInterval> | undefined;
  let removeListeners: (() => void) | undefined;
  function onNavigation() {
    tabRevision++;
    void update();
  }
  async function start() {
    try {
      const stored = await api?.storage?.session?.get?.('geminiKey');
      if (!stopped && typeof stored?.geminiKey === 'string') key = stored.geminiKey;
    } catch {
      // Captions and a new Gemini connection work without a saved key.
    }
    if (stopped) return;
    await refreshAiState();
    if (stopped) return;
    const onStorageChange = (changes: Record<string, unknown>, area: string) => {
      if (stopped) return;
      if (
        (area === 'local' && Object.hasOwn(changes, 'aiMode')) ||
        (area === 'session' && Object.hasOwn(changes, 'geminiKey'))
      ) {
        if (area === 'session') {
          const nextKey = (changes.geminiKey as {newValue?: unknown} | undefined)?.newValue;
          key = typeof nextKey === 'string' ? nextKey : undefined;
        }
        void refreshAiState();
      }
    };
    api?.storage?.onChanged?.addListener?.(onStorageChange);
    const tabs = api?.tabs;
    if (!tabs?.query || !api.scripting?.executeScript) {
      requiresExtension = true;
      publish();
      return;
    }
    const onUpdated = (tabId: number, change: chrome.tabs.TabChangeInfo) => {
      if (tabId === tab?.id && (change.url || change.status === 'loading')) onNavigation();
    };
    const onRemoved = (tabId: number) => {
      for (const [id, target] of sessions) {
        if (target.tabId === tabId) sessions.delete(id);
      }
      if (tabId === tab?.id) onNavigation();
    };
    tabs.onActivated?.addListener(onNavigation);
    tabs.onUpdated?.addListener(onUpdated);
    tabs.onRemoved?.addListener(onRemoved);
    removeListeners = () => {
      api?.storage?.onChanged?.removeListener?.(onStorageChange);
      tabs.onActivated?.removeListener(onNavigation);
      tabs.onUpdated?.removeListener(onUpdated);
      tabs.onRemoved?.removeListener(onRemoved);
    };
    void update();
    interval = setInterval(() => void update(), 1000);
  }
  const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(HISTORY_CHANNEL) : null;
  if (channel) {
    channel.onmessage = ({data}) => {
      const id = data?.videoId;
      if (!id) return;
      if (data.type === 'notes-updated') {
        if (isOwnHistoryChange(data)) return;
        // Cached sessions count too: while the learner is in Study Studio the panel shows another tab, and it
        // must not bring back stale notes when they return to the video.
        for (const target of new Set([...sessions.values(), ...(session ? [session] : [])])) {
          if (target.videoId !== id) continue;
          void mergeSavedNotes(target).then(changed => {
            if (changed && session === target) publish();
          });
        }
        return;
      }
      if (data.type === 'study-updated' || data.type === 'revision-updated' || data.type === 'frames-cleared') {
        if (session && session.videoId === id) {
          void syncStudyData(session).then(() => {
            if (session?.videoId === id) publish();
          });
        }
        return;
      }
      if (data.type !== 'deleted') return;
      for (const [sessionId, item] of sessions) {
        if (item.videoId === id) sessions.delete(sessionId);
      }
      if (session?.videoId === id) {
        cancelAiJobs();
        regenJob?.controller.abort();
        session = undefined;
        tabRevision++;
        void update();
      }
    };
  }
  void start();
  return () => {
    stopped = true;
    tabRevision++;
    clearInterval(interval);
    removeListeners?.();
    channel?.close();
    cancelAiJobs();
    regenJob?.controller.abort();
  };
}
