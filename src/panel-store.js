import {chapterAt, cleanRows, isTransientScriptError, makeSections, sectionAt, timestamp, videoLink} from '../transcript.js';
import {readChapters, probeChaptersDom} from '../chapters.js';
import {probeLectureDom, readLecture, seekLecture} from '../youtube.js';
import {askLecture, generateNotes, generatePractice, GEMINI_ORIGIN} from '../gemini.js';
import {captureFrame, usefulFrame} from '../frames.js';
import {filterExportEntries, markdownNotes} from '../notes-export.js';
import {deleteLectureNotes, deleteSectionRecords, changeRevision, preparePrint, readHistory, writeHistory} from '../history.js';
import {
  DEFAULT_LANGUAGE, LANGUAGE_IDS, createLanguageMap, isSupportedLanguage, languageLabel,
} from '../languages.js';
import {
  buildAnkiCards, buildFlashcards, exportAnkiTsv, dailyDeck, reviewedToday, listWeakTopics, quizMissParts, recordQuizWeakTopics, rateRevision,
  sortReviewDeck, resolveTopic,
} from './revision.js';
import {buildNotionZipBlob} from './export-packages.js';
import {buildSuggestedQuestions, retrieveLectureContext} from './ask-retrieval.js';

const VISUAL_CUE = /\b(?:slide|diagram|figure|whiteboard|chart|graph|equation|formula|code snippet|on (?:the )?(?:screen|board)|screen (?:par|pe)|board (?:par|pe))\b/i;
const LIBRARY_CHANNEL = 'lecture-notes-library';
const MAX_CHAT_TURNS = 50;
const MAX_AI_JOBS = 2;
const sessions = new Map();
const listeners = new Set();
const aiJobs = new Set();
let tab;
let session;
let key;
let regenJob;
let practiceJob;
let askJob;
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
let selfCheckReport = null;
let selfCheckBusy = false;
let view = createView();

export function getSnapshot() {
  return view;
}

export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function publish() {
  view = createView();
  for (const listener of listeners) listener();
}

function newLanguageState() {
  return {
    summaries: new Map(),
    edits: new Map(),
    undo: new Map(),
    regenErrors: new Map(),
    practice: {interview: {}, quiz: {}},
    archive: {},
    revision: {cards: {}, weakTopics: {}},
    chat: [],
    chatError: '',
    notesClearedUntil: -1,
  };
}

async function restoreHistory(target) {
  try {
    const records = await readHistory(target.videoId);
    const captions = [];
    for (const {part, value} of records) {
      const [kind, language, id] = part.split(':');
      switch (kind) {
        case 'progress':
          target.watchedThrough = value.watchedThrough;
          target.chapters = value.chapters;
          target.fullTranscript = value.fullTranscript;
          target.lecture = {id: target.videoId, title: value.title, duration: value.duration, time: 0, paused: true};
          break;
        case 'view':
          target.scope = value.scope;
          target.language = isSupportedLanguage(value.language) ? value.language : DEFAULT_LANGUAGE;
          target.selectedChapter = value.selectedChapter;
          target.autoFrames = value.autoFrames;
          for (const name of LANGUAGE_IDS) {
            if (value.practice?.[name] !== undefined) target.languages[name].practice.active = value.practice[name];
          }
          break;
        case 'rows':
          captions.push(...value);
          target.savedRows.set(part, JSON.stringify(value));
          break;
        case 'notes':
          if (target.languages[language]) target.languages[language].summaries.set(Number(id), value);
          break;
        case 'edits':
          if (target.languages[language] && value) {
            target.languages[language].edits.set(Number(id), {
              userLines: Array.isArray(value.userLines) ? value.userLines : [],
              ratings: value.ratings ?? {},
              locked: Boolean(value.locked),
            });
          }
          break;
        case 'miss':
          if (target.languages[language]) target.languages[language].archive[value.key] = value;
          break;
        case 'practice':
          if (target.languages[language]?.practice[id]) target.languages[language].practice[id].result = value;
          break;
        case 'revision':
          if (target.languages[language] && value) {
            target.languages[language].revision = {
              cards: value.cards ?? {},
              weakTopics: value.weakTopics ?? {},
            };
          }
          break;
        case 'chat':
          if (target.languages[language] && Array.isArray(value)) {
            target.languages[language].chat = value.slice(-MAX_CHAT_TURNS);
          }
          break;
        case 'frame':
          target.frames.set(Number(language), value);
          break;
        case 'cleared':
          if (target.languages[language] && typeof value === 'number' && Number.isFinite(value)) {
            target.languages[language].notesClearedUntil = value;
          }
          break;
      }
    }
    target.archivedRows = target.rows = cleanRows(captions);
  } catch (error) {
    target.historyStatus = 'Could not load saved lecture history.';
    console.warn(error);
  }
}

async function syncStudyData(target) {
  try {
    const records = await readHistory(target.videoId);
    const nextFrames = new Map();
    for (const {part, value} of records) {
      const [kind, language, id] = part.split(':');
      if (kind === 'practice' && target.languages[language]?.practice[id]) {
        target.languages[language].practice[id].result = value;
      } else if (kind === 'miss' && target.languages[language]) {
        target.languages[language].archive[value.key] = value;
      } else if (kind === 'revision' && target.languages[language] && value) {
        target.languages[language].revision = {
          cards: value.cards ?? {},
          weakTopics: value.weakTopics ?? {},
        };
      } else if (kind === 'chat' && target.languages[language] && Array.isArray(value)) {
        target.languages[language].chat = value.slice(-MAX_CHAT_TURNS);
      } else if (kind === 'frame') {
        nextFrames.set(Number(language), value);
      }
    }
    target.frames = nextFrames;
  } catch (error) {
    console.warn(error);
  }
}

async function remember(target, parts) {
  try {
    await writeHistory(target.videoId, parts);
    if (parts.some(([part]) => part.startsWith('notes:') || part.startsWith('edits:'))) {
      try {
        const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(LIBRARY_CHANNEL) : null;
        channel?.postMessage({type: 'notes-updated', videoId: target.videoId});
        channel?.close();
      } catch {
        // Ignore BroadcastChannel errors outside extension contexts.
      }
    }
    return true;
  } catch (error) {
    target.historyStatus = 'Could not save lecture history. You can still export these notes.';
    if (target === session) publish();
    console.warn(error);
    return false;
  }
}

function rememberView(target) {
  const {language, scope, selectedChapter, autoFrames, languages} = target;
  const practice = Object.fromEntries(LANGUAGE_IDS.map(id => [id, languages[id].practice.active]));
  void remember(target, [['view', {language, scope, selectedChapter, autoFrames, practice}]]);
}

async function checkpoint(target) {
  if (target.savingHistory) return;
  const {title, duration} = target.lecture;
  const progress = {title, duration, chapters: target.chapters, fullTranscript: target.fullTranscript,
    watchedThrough: Math.ceil(target.watchedThrough)};
  const signature = JSON.stringify(progress);
  const changes = new Map();
  const parts = [];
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

function selectSession(active, id) {
  const sessionId = id ? active.id + ':' + id : undefined;
  if (session?.id === sessionId) {
    tab = active;
    return;
  }
  cancelAiJobs();
  regenJob?.controller.abort();
  cancelAsk();
  cancelPractice();
  tab = active;
  session = undefined;
  feedback = '';
  if (!sessionId) return;

  session = sessions.get(sessionId) ?? {
    id: sessionId, tabId: active.id, videoId: id, lecture: undefined, watchedThrough: 0,
    pausedAt: 0, captionAttemptAt: 0, attempted: false, fullTrack: false, fullTranscript: false,
    chapters: [], chapterSource: '', nextChapterCheck: 0, chapterChecks: 0,
    transcript: [], cues: [], captions: [], rows: [], archivedRows: [], savedRows: new Map(),
    language: DEFAULT_LANGUAGE, languages: createLanguageMap(newLanguageState),
    frames: new Map(), autoFrames: true,
    scope: 'follow', frameAttemptAt: 0, frameBusy: false, frameStatus: '',
  };
  sessions.delete(sessionId);
  sessions.set(sessionId, session);
  if (sessions.size > 6) sessions.delete(sessions.keys().next().value);
  session.historyReady ??= restoreHistory(session);
  feedback = session.languages[session.language].failure?.message || '';
  publish();
}

function mergeCaptions(previous, current) {
  const latest = new Map();
  for (const row of current) {
    if (!latest.has(row.start)) latest.set(row.start, []);
    latest.get(row.start).push(row.text);
  }
  const kept = previous.filter(row => !latest.get(row.start)?.some(text =>
    text === row.text || text.startsWith(row.text + ' ')));
  return cleanRows([...kept, ...current]);
}

function missingCaptions(fallback, preferred, lookback = 3) {
  if (!preferred.length) return fallback;
  let index = 0;
  return fallback.filter(row => {
    while (preferred[index]?.start < row.start - lookback) index++;
    return !(preferred[index]?.start <= row.start + 3);
  });
}

function updateSources(target, snapshot) {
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
    let id = url?.hostname === 'www.youtube.com' && url.pathname === '/watch' && url.searchParams.get('v');
    if (!id && session && (!active || active.url?.startsWith('chrome-extension://'))) {
      const ytTab = await chrome.tabs.get(session.tabId).catch(() => null);
      if (revision !== tabRevision) return;
      const ytUrl = ytTab?.url ? new URL(ytTab.url) : null;
      const ytId = ytUrl?.hostname === 'www.youtube.com' && ytUrl.pathname === '/watch' && ytUrl.searchParams.get('v');
      if (ytTab && ytId === session.videoId) {
        active = ytTab;
        id = ytId;
      }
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
    const checkChapters = manual || (target.chapterSource !== 'native' && Date.now() >= target.nextChapterCheck);
    const [snapshot, metadata] = await Promise.all([
      readLecture(tab.id, first || manual, manual || Date.now() - target.captionAttemptAt >= 3500),
      checkChapters ? readChapters(tab.id, id).catch(() => null) : null,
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
    if (!snapshot || snapshot.id !== id) {
      publish();
      return;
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
    if (isTransientScriptError(error)) {
      if (pollFailStreak >= 5) {
        playbackError = 'Could not read this YouTube tab.';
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
    playbackError = 'Could not read this YouTube tab.';
    publish();
  } finally {
    reading = false;
    if (refreshRequested) {
      refreshRequested = false;
      void update();
    }
  }
}

function sectionEntries(target = session, includeSaved = false) {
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
  const entries = new Map();
  for (const {start: id, limit, chapter, rows} of makeSections(target.rows, until, target.chapters)) {
    const signature = JSON.stringify(rows);
    const summary = summaries.get(id);
    const edit = edits.get(id);
    const topics = summary?.topics ?? summary?.previous?.topics;
    const skippedSection = Boolean(summary && summary.status !== 'pending' && !summary.topics?.length && !edit?.userLines?.length);
    const clearedOut = !summary && !edit?.userLines?.length && clearedUntil >= rows[0].start;
    const current = target.scope === 'follow' && id === active && !clearedOut && !skippedSection;
    const state = summary?.status === 'pending' ? 'pending' :
      topics ? (topics.length ? 'ready' : 'skipped') :
      clearedOut ? 'skipped' :
      key ? 'waiting' : 'captions';
    entries.set(id, {
      id, limit, chapter, start: rows[0].start, end: rows.at(-1).start,
      rows, frames: [], signature, state, topics, current, language,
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
      id, chapter: range.chapter, start: summary.first, end: summary.last,
      rows: [], frames: [], topics: summary.topics, state: 'ready', language,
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
        Math.abs(item.start - frame.start) < Math.abs(best.start - frame.start) ? item : best);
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

function readingChapter(target) {
  return target?.chapters.find(chapter => chapter.start === target.selectedChapter) ??
    (target?.lecture && chapterAt(target.chapters, target.lecture.time));
}

function hasNotes(entry) {
  return Boolean(entry.topics?.length) || entry.state === 'captions' || entry.frames.length > 0 ||
    Boolean(entry.edits?.userLines?.length);
}

export function selectLanguage(language) {
  if (!session || !isSupportedLanguage(language) || session.language === language) return;
  cancelAiJobs();
  regenJob?.controller.abort();
  cancelAsk();
  cancelPractice();
  session.language = language;
  rememberView(session);
  feedback = session.languages[language].failure?.message || '';
  publish();
  void summarizeReady();
}

function practiceScope(entries) {
  return {
    ready: entries.filter(entry => entry.state === 'ready'),
    finishing: session?.scope === 'all' && entries.some(entry => entry.state === 'pending' || entry.state === 'waiting'),
  };
}

function createPracticeView(entries) {
  const practice = session?.languages[session.language].practice;
  const kind = practice?.active;
  if (kind === 'flashcards') return {kind: 'flashcards'};
  if (kind === 'ask') return {kind: 'ask'};
  const activity = practice?.[kind];
  if (!activity) return null;
  const {ready, finishing} = practiceScope(entries);
  const pending = practiceJob?.activity === activity;
  const result = activity.result;
  const label = kind === 'quiz' ? 'quiz' : 'interview questions';
  const count = result?.sectionCount ?? ready.length;
  const coverage = count + (count === 1 ? ' section' : ' sections');
  const basedOn = result ? 'Based on ' + coverage + ' of notes.' : '';
  const status = pending ? 'Gemini is preparing your ' + label + '…' :
    activity.error ? activity.error :
    key && finishing ? (basedOn ? basedOn + ' ' : '') + 'Full-lecture notes are still being generated.' :
    result ? basedOn :
    !key ? 'Connect Gemini in Note settings to generate practice.' :
    !ready.length ? 'Practice becomes available after your first notes are ready.' :
    'Uses notes from ' + coverage + (session.scope === 'follow' ? ' so far.' : '.');
  return {kind, result, pending, status, stale: Boolean(activity.stale), canGenerate: Boolean(key && !pending && !finishing && ready.length),
    generateLabel: activity.error ? 'Try again' : result ? 'Generate new ' + label : 'Generate ' + label};
}

function createView() {
  const lecture = session?.lecture;
  const ready = Boolean(session?.rows.length);
  const chapter = readingChapter(session);
  const allEntries = sectionEntries();
  const chapterEntries = chapter ? allEntries.filter(entry => entry.chapter?.start === chapter.start) : allEntries;
  const entries = chapterEntries.filter(entry =>
    hasNotes(entry) || entry.state === 'pending' || (entry.current && entry.state !== 'skipped' && entry.rows.length > 0));
  const language = session?.language ?? DEFAULT_LANGUAGE;
  const failure = session?.languages[language].failure;
  const resumeAt = session?.watchedThrough ?? 0;
  const finished = lecture?.duration && resumeAt >= lecture.duration - 1;
  const waiting = chapterEntries.some(entry => entry.state === 'waiting');
  const hasSavedLanguageNotes = [...(session?.languages[language].summaries.values() ?? [])]
    .some(summary => summary.topics?.length || summary.previous?.topics?.length) ||
    [...(session?.languages[language].edits.values() ?? [])].some(edit => edit.userLines?.length);
  const canExport = allEntries.some(hasNotes) || hasSavedLanguageNotes;
  const hasVisibleContent = entries.length > 0 || allEntries.some(hasNotes) || Boolean(session?.frames.size);
  const canClearNotes = Boolean(session && (canExport || hasVisibleContent));
  const notesCleared = Boolean(session && (session.languages[language]?.notesClearedUntil ?? -1) >= 0 && !entries.length && !hasSavedLanguageNotes);
  const revisionEntries = session ? sectionEntries(session, true) : [];
  const state = session?.languages[language];
  const flashcardsList = session ? sortReviewDeck(buildFlashcards({
    videoId: session.videoId,
    entries: revisionEntries,
    archive: state?.archive,
    quizResult: state?.practice.quiz.result,
    revision: state?.revision,
    language,
  })) : [];
  const weakTopics = state ? listWeakTopics(state.revision) : [];
  const languageCounts = Object.fromEntries(LANGUAGE_IDS.map(id => [
    id,
    [...(session?.languages[id].summaries.values() ?? [])]
      .reduce((count, summary) => count + ((summary.topics ?? summary.previous?.topics)?.length || 0), 0),
  ]));
  return {
    sessionId: session?.id, videoId: session?.videoId, lecture, ready, resumeAt, language, languageCounts,
    languageNote: session && !hasSavedLanguageNotes ? 'Notes for ' + languageLabel(language) + ' generate separately for this language.' : '',
    entries, chapter, chapters: session?.chapters ?? [], selectedChapter: session?.selectedChapter,
    scope: session?.scope ?? 'follow', fullTranscript: Boolean(session?.fullTranscript),
    autoFrames: session?.autoFrames ?? true, capturing: Boolean(session?.manualCapture || session?.captureQueued),
    connected: Boolean(key), connecting, connectedPulse, feedback, playbackError, requiresExtension, canExport, canClearNotes, notesCleared,
    pollFailStreak,
    showSelfCheckHint: Boolean(pollFailStreak >= 3 || (session?.attempted && !ready && !session?.lecture?.ad &&
      session.captionAttemptAt > 0 && Date.now() - session.captionAttemptAt >= 15000)),
    selfCheck: selfCheckReport,
    selfCheckBusy,
    frameStatus: session?.frameStatus ?? '', historyStatus: session?.historyStatus ?? '',
    canRetry: Boolean(key && failure && !failure.until),
    canResumeNotes: Boolean(key && ready && notesCleared),
    canResume: Boolean(lecture && !lecture.ad && !lecture.ended && !finished && resumeAt - lecture.time >= 5),
    emptyMessage: notesCleared ? 'Notes cleared' :
      waiting ? 'Waiting for ' + languageLabel(language) + ' notes' :
      chapter ? 'No notes for this chapter yet' : ready ? 'No notes yet' : 'Waiting for captions',
    practice: createPracticeView(allEntries),
    flashcards: {
      cards: flashcardsList,
      states: state?.revision.cards,
      dueCount: dailyDeck(flashcardsList, reviewedToday(state?.revision.cards)).length,
      weakTopics,
    },
    ask: {
      turns: state?.chat ?? [],
      pending: askJob?.target === session && askJob?.language === language,
      error: state?.chatError || '',
      suggestions: session ? buildSuggestedQuestions({chapter, entries: allEntries, language}) : [],
    },
  };
}

function cancelAsk() {
  askJob?.controller.abort();
  askJob = undefined;
}

function cancelPractice() {
  practiceJob?.controller.abort();
  practiceJob = undefined;
}

export async function startPractice() {
  const target = session;
  const language = target?.language;
  const practice = target?.languages[language].practice;
  const kind = practice?.active;
  const activity = practice?.[kind];
  if (!key || !activity || practiceJob) return;
  const {ready, finishing} = practiceScope(sectionEntries());
  if (!ready.length || finishing) return;

  const topics = ready.flatMap(entry => {
    const ratings = entry.edits?.ratings ?? {};
    return entry.topics.flatMap((topic, index) => {
      if (ratings[String(index)]?.rating === 'bad') return [];
      return [{...topic, chapter: entry.chapter?.title}];
    });
  });
  if (!topics.length) {
    activity.error = 'All available notes are marked “Needs work”. Add or unmark a topic to generate practice.';
    publish();
    return;
  }
  const controller = new AbortController();
  const job = {activity, controller};
  practiceJob = job;
  activity.error = undefined;
  publish();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, 45000);
  try {
    const questions = await generatePractice(key, kind, language, topics, controller.signal);
    if (practiceJob === job && !controller.signal.aborted) {
      const parts = kind === 'quiz' ? archiveQuiz(target, language, sectionEntries(target, true), activity.result, true) : [];
      activity.result = {kind, questions, sectionCount: ready.length, answers: Array(questions.length).fill(undefined), graded: false};
      activity.stale = false;
      void remember(target, [...parts, ['practice:' + language + ':' + kind, activity.result]]);
    }
  } catch (error) {
    if (practiceJob === job) {
      activity.error = timedOut ? 'Gemini took too long to respond. Please try again.' :
        error instanceof TypeError ? 'Could not reach Gemini. Check your connection and try again.' : error.message;
    }
  } finally {
    clearTimeout(timer);
    if (practiceJob === job) {
      practiceJob = undefined;
      publish();
      void summarizeReady();
    }
  }
}

function cancelAiJobs() {
  for (const job of aiJobs) {
    job.controller.abort();
    const summaries = job.target?.languages[job.language]?.summaries;
    if (summaries?.get(job.entryId)?.status === 'pending') {
      if (job.previous) summaries.set(job.entryId, job.previous);
      else summaries.delete(job.entryId);
    }
  }
  aiJobs.clear();
}

export function isSectionEligible(item, {scope, ended, watchedThrough, pausedAt, activeBucket, now = Date.now()}) {
  const paused = Boolean(pausedAt && now - pausedAt >= 6000);
  return scope === 'all' ||
    Boolean(ended) ||
    watchedThrough >= item.limit + 2 ||
    (paused && item.id === activeBucket) ||
    (item.id === activeBucket && item.rows.length >= 2 && (item.end - item.start) >= 15);
}

function summarizeReady() {
  const target = session;
  const lecture = target?.lecture;
  if (!key || practiceJob || !lecture || lecture.ad || lecture.seeking) return;
  const {language} = target;
  const state = target.languages[language];
  const {failure, summaries} = state;
  if (failure && (!failure.until || Date.now() < failure.until)) return;

  const limit = failure ? 1 : MAX_AI_JOBS;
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
      .flatMap(item => item.topics?.map(topic => topic.heading) ?? []).slice(-5);
    const controller = new AbortController();
    const previous = summaries.get(entry.id);
    const job = {target, language, entryId: entry.id, previous, controller};
    aiJobs.add(job);
    summaries.set(entry.id, {status: 'pending', previous});
    started = true;
    void runAiJob(job, entry, previousHeadings);
  }
  if (started) publish();
}

async function runAiJob(job, entry, previousHeadings) {
  const {target, language, previous, controller} = job;
  const state = target.languages[language];
  const {summaries} = state;
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, 35000);
  try {
    const topics = await generateNotes(key, entry.rows, previousHeadings, controller.signal, entry.chapter?.title, language);
    if (!controller.signal.aborted) {
      const summary = {topics, signature: entry.signature, first: entry.rows[0].start, last: entry.rows.at(-1).start};
      summaries.set(entry.id, summary);
      void remember(target, [['notes:' + language + ':' + entry.id, summary]]);
      state.failure = undefined;
      if (target === session && target.language === language) feedback = '';
    }
  } catch (error) {
    if (!controller.signal.aborted || timedOut) {
      const attempts = (state.failure?.attempts ?? 0) + 1;
      const temporary = timedOut || error instanceof TypeError || error instanceof SyntaxError ||
        ['parse', 'network', 'empty'].includes(error?.code);
      const retryAfter = error.retryAfter ?? (temporary ? 3500 : undefined);
      const autoRetry = retryAfter !== undefined && attempts < 3;
      const silentRetry = autoRetry && attempts === 1;
      const message = timedOut ? 'Gemini is responding slowly.' :
        error instanceof TypeError ? 'Could not reach Gemini.' :
        error instanceof SyntaxError ? 'Gemini returned an incomplete response.' : error.message;
      const visibleMessage = silentRetry ? '' : autoRetry ? message + ' Retrying automatically.' : message;
      state.failure = {
        attempts,
        until: autoRetry ? Date.now() + retryAfter * attempts : 0,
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

function needsNotes(entry, saved, edits) {
  if (edits?.locked) return false;
  if (!saved) return true;
  if (saved.status === 'pending') return false;
  if (saved.signature === entry.signature) return false;
  if (entry.rows[0].start < saved.first - 1) return true;
  return entry.rows.at(-1).start > saved.last + (entry.current ? 10 : 1);
}

async function saveSessionKey(newKey) {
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
  const target = session;
  const lecture = target?.lecture;
  if (!lecture || lecture.ad || lecture.seeking) return;
  if (target.frameBusy) {
    if (manual) {
      target.captureQueued = true;
      publish();
    }
    return;
  }
  const saved = [...target.frames.values()];
  if (!manual && (!target.autoFrames || lecture.ended || Date.now() - target.frameAttemptAt < 14000 ||
      saved.length >= 40 || saved.some(frame => Math.abs(frame.start - lecture.time) < 45))) return;
  if (!manual && lecture.paused && target.lastFrameSample === lecture.time) return;

  target.frameBusy = true;
  target.manualCapture = manual;
  target.frameAttemptAt = Date.now();
  if (manual) {
    target.frameStatus = '';
    publish();
  }
  try {
    const captured = await captureFrame(tab.id, tab.windowId, lecture.id);
    if (target !== session || (!manual && !target.autoFrames)) return;
    if (captured) {
      target.lastFrameSample = lecture.time;
      const visualCue = target.rows.some(row => row.start <= captured.start + 1 &&
        row.start >= captured.start - 12 && VISUAL_CUE.test(row.text));
      const chapter = chapterAt(target.chapters, captured.start);
      const overview = captured.start - (chapter?.start ?? 0) >= 12 && !saved.some(frame =>
        Math.abs(frame.start - captured.start) < 120 && chapterAt(target.chapters, frame.start) === chapter);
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
    } else if (/activeTab|all_urls|permission/i.test(error?.message)) {
      target.frameStatus = 'For screenshots, open Lecture Notes from Chrome’s toolbar on the video tab.';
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

function download(content, type, extension, filename) {
  const blob = content instanceof Blob ? content : new Blob([content], {type});
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename + '.' + extension;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export async function connect(value) {
  const newKey = value.trim();
  if (!newKey || connecting) return false;
  connecting = true;
  publish();
  try {
    if (!await chrome.permissions.request({origins: [GEMINI_ORIGIN]})) {
      feedback = 'Allow access to Gemini to connect.';
      return false;
    }
    const saved = await saveSessionKey(newKey);
    key = newKey;
    connectedPulse += 1;
    clearNoteFailures();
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
  cancelAsk();
  cancelPractice();
  key = undefined;
  connectedPulse = 0;
  clearNoteFailures();
  feedback = 'Gemini disconnected.';
  publish();
  try {
    await globalThis.chrome?.storage?.session?.remove?.('geminiKey');
  } catch {
    feedback = 'Restart Chrome to clear the saved Gemini session key.';
    publish();
  }
}

export function retryNotes() {
  if (!session) return;
  session.languages[session.language].failure = undefined;
  feedback = '';
  publish();
  void summarizeReady();
}

export async function askQuestion(rawQuestion) {
  const target = session;
  const language = target?.language;
  const state = target?.languages[language];
  const question = typeof rawQuestion === 'string' ? rawQuestion.trim() : '';
  if (!target || !state || !question || askJob) return;

  state.chatError = '';
  const allEntries = sectionEntries(target, true);
  const retrieved = retrieveLectureContext({
    question,
    rows: target.rows,
    entries: allEntries,
    chapters: target.chapters,
    scope: target.scope,
    watchedThrough: target.watchedThrough,
    currentChapter: readingChapter(target),
  });

  if (retrieved.spoilerBlocked) {
    const turn = {
      id: crypto.randomUUID(),
      question,
      found: false,
      refusal: 'This has not appeared in the lecture yet.',
      segments: [],
      createdAt: Date.now(),
    };
    state.chat = [...state.chat, turn].slice(-MAX_CHAT_TURNS);
    void remember(target, [['chat:' + language, state.chat]]);
    publish();
    return;
  }

  if (!retrieved.rows.length) {
    const turn = {
      id: crypto.randomUUID(),
      question,
      found: false,
      refusal: 'Not found in this lecture.',
      segments: [],
      createdAt: Date.now(),
    };
    state.chat = [...state.chat, turn].slice(-MAX_CHAT_TURNS);
    void remember(target, [['chat:' + language, state.chat]]);
    publish();
    return;
  }

  if (!key) {
    state.chatError = 'Connect Gemini in Note settings to ask questions.';
    publish();
    return;
  }

  const controller = new AbortController();
  const job = {target, language, controller};
  askJob = job;
  publish();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, 45000);

  try {
    const result = await askLecture(
      key,
      question,
      {
        language,
        history: state.chat.slice(-4),
        captions: retrieved.rows,
        notes: retrieved.notes,
        chapterTitle: readingChapter(target)?.title,
      },
      controller.signal,
    );
    if (askJob === job && !controller.signal.aborted) {
      const turn = {
        id: crypto.randomUUID(),
        question,
        found: result.found,
        refusal: result.found ? '' : 'Not found in this lecture.',
        segments: result.segments,
        createdAt: Date.now(),
      };
      state.chat = [...state.chat, turn].slice(-MAX_CHAT_TURNS);
      void remember(target, [['chat:' + language, state.chat]]);
    }
  } catch (error) {
    if (askJob === job && (!controller.signal.aborted || timedOut)) {
      state.chatError = timedOut ? 'Gemini timed out. Please try again.' :
        error instanceof TypeError ? 'Could not reach Gemini. Check your connection and try again.' : error.message;
    }
  } finally {
    clearTimeout(timer);
    if (askJob === job) {
      askJob = undefined;
      publish();
    }
  }
}

export function clearChat() {
  const target = session;
  const language = target?.language;
  const state = target?.languages[language];
  if (!state) return;
  if (askJob?.target === target && askJob?.language === language) cancelAsk();
  state.chat = [];
  state.chatError = '';
  void remember(target, [['chat:' + language, []]]);
  publish();
}

export function jumpToNoteSection(sectionId, start = 0) {
  const target = session;
  if (!target) return;
  if (target.selectedChapter !== undefined && target.chapters.length) {
    const chapter = chapterAt(target.chapters, start);
    if (chapter && chapter.start !== target.selectedChapter) {
      selectChapter(chapter.start);
    }
  }
  const scroll = () => {
    const el = document.querySelector('[data-section-id="' + sectionId + '"]');
    if (!el) return;
    const reduced = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({behavior: reduced ? 'auto' : 'smooth', block: 'center'});
  };
  setTimeout(scroll, 180);
}

export function selectChapter(start) {
  if (!session) return;
  session.selectedChapter = start;
  rememberView(session);
  publish();
}

export async function jumpTo(start, followPlayback = false) {
  const target = session;
  if (!target?.lecture || !tab) return;
  const moved = await seekLecture(tab.id, target.videoId, start).catch(() => false);
  if (!moved) {
    await chrome.tabs.create({url: videoLink(target.videoId, start)});
    return;
  }
  if (session !== target) return;
  if (followPlayback) selectChapter(undefined);
  void update();
}

export function selectScope(scope) {
  if (!session) return;
  session.scope = scope;
  rememberView(session);
  publish();
  void summarizeReady();
}

export function setAutoFrames(enabled) {
  if (!session) return;
  session.autoFrames = enabled;
  session.frameStatus = '';
  session.frameAttemptAt = 0;
  rememberView(session);
  publish();
  if (enabled) void takeFrame();
}

export function togglePractice(kind) {
  if (!session) return;
  const {practice} = session.languages[session.language];
  practice.active = practice.active === kind ? undefined : kind;
  rememberView(session);
  if (practice.active && practiceJob && practiceJob.activity !== practice[kind]) cancelPractice();
  publish();
  if (practice.active && practice[kind] && !practice[kind].result) void startPractice();
}

function archiveQuiz(target, language, entries, quiz, backfill) {
  const archive = target.languages[language].archive;
  const parts = quizMissParts(language, entries, quiz, archive, Date.now(), backfill);
  for (const [, miss] of parts) archive[miss.key] = miss;
  return parts;
}

export function saveQuiz(answers, graded, questions) {
  const target = session;
  const language = target?.language;
  const state = target?.languages[language];
  const activity = state?.practice.quiz;
  if (!activity?.result || activity.result.questions !== questions || (graded && activity.result.graded)) return;
  const result = {...activity.result, answers, graded};
  const entries = sectionEntries(target, true);
  const misses = archiveQuiz(target, language, entries, graded ? result : activity.result, !graded);
  activity.result = result;
  const parts = [...misses, ['practice:' + language + ':quiz', result]];
  if (graded) {
    void saveRevision(target, language, revision => ({...revision,
      weakTopics: recordQuizWeakTopics(revision.weakTopics, entries, result)}), parts);
  } else {
    void remember(target, parts);
  }
  publish();
}

async function saveRevision(target, language, update, parts, reportFailure = false) {
  let changed = false;
  try {
    target.languages[language].revision = await changeRevision(target.videoId, language, current => {
      const value = update(current);
      changed = value !== current;
      return value;
    }, parts);
  } catch (error) {
    target.historyStatus = 'Could not save revision progress.';
    if (reportFailure) throw error;
  } finally {
    if (target === session) publish();
  }
  return changed;
}

export function reviewFlashcard(card, rating) {
  if (session?.videoId === card.videoId && session.language === card.language) {
    return saveRevision(session, card.language, revision => rateRevision(revision, card, rating), [], true);
  }
  return false;
}

export function resolveWeakTopic(key) {
  if (session) return saveRevision(session, session.language, revision => resolveTopic(revision, key));
}

export function exportAnkiDeck(cardsOverride) {
  const target = session;
  if (!target?.lecture) return;
  const language = target.language;
  const state = target.languages[language];
  const cards = cardsOverride ?? sortReviewDeck(buildFlashcards({
    videoId: target.videoId,
    entries: sectionEntries(target, true),
    archive: state.archive,
    quizResult: state.practice.quiz.result,
    revision: state.revision,
    language,
  }));
  if (!cards.length) return;
  const filename = 'lecture-notes-' + target.lecture.id.replace(/[^\w-]/g, '') + '-' + language + '-anki';
  download(exportAnkiTsv(cards, target.lecture.title), 'text/tab-separated-values;charset=utf-8', 'tsv', filename);
}

export function getExportRequest(format) {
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

function getOrCreateEdits(state, sectionId) {
  const existing = state.edits.get(sectionId);
  return {
    userLines: existing?.userLines ? [...existing.userLines] : [],
    ratings: existing?.ratings ? {...existing.ratings} : {},
    locked: Boolean(existing?.locked),
  };
}

export function saveUserNote(sectionId, afterTopic, text, noteId) {
  const target = session;
  const language = target?.language;
  const state = target?.languages[language];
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

export function deleteUserNote(sectionId, noteId) {
  const target = session;
  const language = target?.language;
  const state = target?.languages[language];
  if (!state) return;
  const edits = getOrCreateEdits(state, sectionId);
  edits.userLines = edits.userLines.filter(line => line.id !== noteId);
  state.edits.set(sectionId, edits);
  void remember(target, [['edits:' + language + ':' + sectionId, edits]]);
  publish();
}

function withCheckTimeout(promise, ms = 3000) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(Object.assign(new Error('Check timed out after ' + ms + ' ms.'), {code: 'TIMEOUT'})), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

export function formatSelfCheckReport(report, {includeVideoId = false} = {}) {
  if (!report) return '';
  const manifestVersion = globalThis.chrome?.runtime?.getManifest?.()?.version || '2.0.2';
  const ua = String(globalThis.navigator?.userAgent || 'Node');
  const chromeMatch = ua.match(/Chrome\/([0-9.]+)/);
  const chromeVersion = chromeMatch ? chromeMatch[1] : ua;
  const lines = [
    'Lecture Notes Self-Check Report',
    'Extension version: ' + manifestVersion,
    'Chrome version: ' + chromeVersion,
    'Overall: ' + String(report.overall || 'unknown').toUpperCase(),
  ];
  if (includeVideoId && report.videoId) lines.push('Video ID: ' + report.videoId);
  if (report.meta) {
    lines.push('Chapter source: ' + (report.meta.chapterSource || 'none') + ' (' + (report.meta.chapterCount ?? 0) + ')');
    lines.push(
      'Caption counts: transcript=' + (report.meta.transcriptCount ?? 0) +
      ', track=' + (report.meta.trackCount ?? 0) +
      ', rolling=' + (report.meta.rollingCount ?? 0) +
      ', merged=' + (report.meta.mergedCount ?? 0),
    );
  }
  lines.push('Checks:');
  for (const item of report.items ?? []) {
    const code = item.errorCode ? ' [' + item.errorCode + ']' : '';
    lines.push('- ' + item.label + ': ' + String(item.status).toUpperCase() + code + ' — ' + item.message);
  }
  return lines.join('\n');
}

export async function runSelfCheck({timeoutMs = 3000} = {}) {
  if (selfCheckBusy) return selfCheckReport;
  selfCheckBusy = true;
  publish();
  const target = session;
  const videoId = target?.videoId || '';
  const meta = {
    chapterSource: target?.chapterSource || 'none',
    chapterCount: target?.chapters?.length ?? 0,
    transcriptCount: 0,
    trackCount: 0,
    rollingCount: 0,
    mergedCount: target?.rows?.length ?? 0,
  };
  try {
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
      tabTimedOut = error?.code === 'TIMEOUT';
      tabErr = String(error?.message ?? error ?? '');
    }

    const activeUrl = (() => {
      try {
        return activeTab?.url ? new URL(activeTab.url) : null;
      } catch {
        return null;
      }
    })();
    const urlVid = activeUrl?.hostname === 'www.youtube.com' && activeUrl.pathname === '/watch' && activeUrl.searchParams.get('v');
    const isWatch = Boolean(urlVid || (target && activeTab?.id === target.tabId));
    const watchTabId = activeTab?.id ?? target?.tabId;
    const watchVideoId = urlVid || videoId;

    const tabItem = tabTimedOut ? {
      id: 'tab', label: 'Tab', status: 'fail',
      message: 'Timed out', nextStep: 'Re-run Self-check or reload Chrome.',
      technical: tabErr, errorCode: 'TIMEOUT',
    } : isWatch ? {
      id: 'tab', label: 'Tab', status: 'ok',
      message: 'On a YouTube lecture page.', nextStep: '',
    } : {
      id: 'tab', label: 'Tab', status: 'fail',
      message: "This isn't a YouTube lecture page. Open a video.",
      nextStep: 'Switch to or open a www.youtube.com/watch video tab.',
      technical: tabErr || 'Active URL is not a YouTube /watch page.', errorCode: 'NO_WATCH_TAB',
    };

    const probeDomPromise = isWatch && watchTabId
      ? withCheckTimeout(probeLectureDom(watchTabId), timeoutMs)
          .then(data => ({ok: true, data}))
          .catch(error => ({ok: false, error}))
      : Promise.resolve({na: true});

    const probeChapPromise = isWatch && watchTabId
      ? withCheckTimeout(probeChaptersDom(watchTabId, watchVideoId), timeoutMs)
          .then(data => ({ok: true, data}))
          .catch(error => ({ok: false, error}))
      : Promise.resolve({na: true});

    const geminiPromise = withCheckTimeout((async () => {
      const originGranted = await globalThis.chrome?.permissions?.contains?.({origins: [GEMINI_ORIGIN]});
      return {originGranted};
    })(), timeoutMs)
      .then(data => ({ok: true, data}))
      .catch(error => ({ok: false, error}));

    const storagePromise = withCheckTimeout((async () => {
      let idbOk = true;
      let idbErr = '';
      try {
        await readHistory(watchVideoId || '__self_check__');
      } catch (error) {
        idbOk = false;
        idbErr = String(error?.message ?? error ?? '');
      }
      const hasSession = Boolean(globalThis.chrome?.storage?.session?.get);
      return {idbOk, idbErr, hasSession};
    })(), timeoutMs)
      .then(data => ({ok: true, data}))
      .catch(error => ({ok: false, error}));

    const screenshotPermPromise = withCheckTimeout((async () => {
      const hasActiveTab = await globalThis.chrome?.permissions?.contains?.({permissions: ['activeTab']});
      return {hasActiveTab};
    })(), timeoutMs)
      .then(data => ({ok: true, data}))
      .catch(() => ({ok: true, data: {hasActiveTab: undefined}}));

    const [domRes, chapRes, geminiRes, storageRes, permRes] = await Promise.all([
      probeDomPromise, probeChapPromise, geminiPromise, storagePromise, screenshotPermPromise,
    ]);

    const items = [tabItem];
    const dom = domRes.ok ? domRes.data : null;
    if (dom) {
      meta.transcriptCount = dom.transcriptSegmentsVisible ?? 0;
      meta.trackCount = dom.activeTrackCues ?? 0;
      meta.rollingCount = dom.capturedLines ?? 0;
    }

    // 2. Player
    if (domRes.na) {
      items.push({id: 'player', label: 'Player', status: 'na', message: 'Not applicable (no YouTube video open).', nextStep: ''});
    } else if (!domRes.ok) {
      const timedOut = domRes.error?.code === 'TIMEOUT';
      items.push({
        id: 'player', label: 'Player', status: 'fail',
        message: timedOut ? 'Timed out' : 'Player not found. Reload the page.',
        nextStep: 'Reload the YouTube tab and run Self-check again.',
        technical: String(domRes.error?.message ?? domRes.error ?? ''),
        errorCode: timedOut ? 'TIMEOUT' : 'PLAYER_PROBE_ERR',
      });
    } else if (!dom?.playerFound || !dom?.videoFound || dom.readyState < 1) {
      items.push({
        id: 'player', label: 'Player', status: 'fail',
        message: 'Player not found. Reload the page.',
        nextStep: 'Refresh the YouTube page or wait for the video to start loading.',
        technical: `playerFound=${Boolean(dom?.playerFound)}, videoFound=${Boolean(dom?.videoFound)}, readyState=${dom?.readyState ?? 0}`,
        errorCode: 'PLAYER_MISSING',
      });
    } else if (dom.ad) {
      items.push({
        id: 'player', label: 'Player', status: 'warn',
        message: 'An ad is currently playing.',
        nextStep: 'Notes resume automatically once the video starts.',
        technical: 'movie_player has ad-showing/ad-interrupting class.',
        errorCode: 'AD_PLAYING',
      });
    } else {
      items.push({
        id: 'player', label: 'Player', status: 'ok',
        message: `Player ready (${dom.duration}s video).`, nextStep: '',
      });
    }

    // 3. Captions: transcript rows
    if (domRes.na) {
      items.push({id: 'captions_transcript', label: 'Captions: transcript rows', status: 'na', message: 'Not applicable.', nextStep: ''});
    } else if (!domRes.ok) {
      const timedOut = domRes.error?.code === 'TIMEOUT';
      items.push({
        id: 'captions_transcript', label: 'Captions: transcript rows', status: timedOut ? 'fail' : 'warn',
        message: timedOut ? 'Timed out' : 'No rows found in the transcript panel.',
        nextStep: 'Open "Show transcript" below the video if available.',
        technical: String(domRes.error?.message ?? domRes.error ?? ''),
        errorCode: timedOut ? 'TIMEOUT' : 'TRANSCRIPT_PROBE_ERR',
      });
    } else if (dom.transcriptSegmentsVisible > 0) {
      items.push({
        id: 'captions_transcript', label: 'Captions: transcript rows', status: 'ok',
        message: `${dom.transcriptSegmentsVisible} transcript rows visible.`, nextStep: '',
      });
    } else {
      items.push({
        id: 'captions_transcript', label: 'Captions: transcript rows',
        status: (dom.activeTrackCues > 0 || dom.capturedLines > 0) ? 'warn' : 'fail',
        message: 'No rows found in the transcript panel.',
        nextStep: dom.showTranscriptButtonFound ? 'Expand the video description and click "Show transcript" for full-lecture notes.' : 'Use CC subtitles instead if this video has no transcript panel.',
        technical: `transcriptSegmentsVisible=0, showTranscriptButtonFound=${Boolean(dom.showTranscriptButtonFound)}`,
        errorCode: 'NO_TRANSCRIPT_ROWS',
      });
    }

    // 4. Captions: text track
    if (domRes.na) {
      items.push({id: 'captions_track', label: 'Captions: text track', status: 'na', message: 'Not applicable.', nextStep: ''});
    } else if (!domRes.ok) {
      const timedOut = domRes.error?.code === 'TIMEOUT';
      items.push({
        id: 'captions_track', label: 'Captions: text track', status: 'fail',
        message: timedOut ? 'Timed out' : 'Turn on CC, or this video has no captions.',
        nextStep: 'Click CC on the YouTube player.',
        technical: String(domRes.error?.message ?? domRes.error ?? ''),
        errorCode: timedOut ? 'TIMEOUT' : 'TRACK_PROBE_ERR',
      });
    } else if (dom.activeTrackCues > 0) {
      items.push({
        id: 'captions_track', label: 'Captions: text track', status: 'ok',
        message: `${dom.activeTrackCues} track cues available.`, nextStep: '',
      });
    } else {
      items.push({
        id: 'captions_track', label: 'Captions: text track',
        status: (dom.transcriptSegmentsVisible > 0 || dom.capturedLines > 0) ? 'warn' : 'fail',
        message: 'Turn on CC, or this video has no captions.',
        nextStep: dom.ccButtonFound && !dom.ccButtonDisabled ? 'Click the CC button on YouTube to enable subtitles.' : 'This video appears to have no YouTube captions.',
        technical: `textTracksCount=${dom.textTracksCount}, activeTrackCues=0, ccEnabled=${dom.ccEnabled}`,
        errorCode: 'NO_TEXT_TRACK',
      });
    }

    // 5. Captions: rolling
    if (domRes.na) {
      items.push({id: 'captions_rolling', label: 'Captions: rolling', status: 'na', message: 'Not applicable.', nextStep: ''});
    } else if (!domRes.ok) {
      const timedOut = domRes.error?.code === 'TIMEOUT';
      items.push({
        id: 'captions_rolling', label: 'Captions: rolling', status: 'fail',
        message: timedOut ? 'Timed out' : "Couldn't capture live captions.",
        nextStep: 'Turn on CC and let the video play briefly.',
        technical: String(domRes.error?.message ?? domRes.error ?? ''),
        errorCode: timedOut ? 'TIMEOUT' : 'ROLLING_PROBE_ERR',
      });
    } else if (dom.rollingActive && (dom.capturedLines > 0 || dom.ccEnabled)) {
      items.push({
        id: 'captions_rolling', label: 'Captions: rolling', status: 'ok',
        message: dom.capturedLines > 0 ? `Capturing live captions (${dom.capturedLines} lines).` : 'Collector active — waiting for spoken captions.',
        nextStep: '',
      });
    } else {
      items.push({
        id: 'captions_rolling', label: 'Captions: rolling',
        status: (dom.transcriptSegmentsVisible > 0 || dom.activeTrackCues > 0) ? 'warn' : 'fail',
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
      const timedOut = chapRes.error?.code === 'TIMEOUT';
      items.push({
        id: 'chapters', label: 'Chapters', status: timedOut ? 'fail' : 'warn',
        message: timedOut ? 'Timed out' : 'No chapters found. Using timed sections.',
        nextStep: 'Notes still work in timed 30-second sections.',
        technical: String(chapRes.error?.message ?? chapRes.error ?? ''),
        errorCode: timedOut ? 'TIMEOUT' : 'CHAPTER_PROBE_ERR',
      });
    } else {
      const ch = chapRes.data;
      const count = Math.max(target?.chapters?.length ?? 0, ch?.chapterCount ?? 0);
      meta.chapterSource = ch?.detectedSource || target?.chapterSource || 'none';
      meta.chapterCount = count;
      if (count >= 2) {
        items.push({
          id: 'chapters', label: 'Chapters', status: 'ok',
          message: `${count} chapters found (${meta.chapterSource}).`, nextStep: '',
        });
      } else {
        items.push({
          id: 'chapters', label: 'Chapters', status: 'warn',
          message: 'No chapters found. Using timed sections.',
          nextStep: 'This video has fewer than 2 chapters; automatic 30s sections are used.',
          technical: `native=${ch?.nativeMarkers ?? 0}, panel=${ch?.panelCount ?? 0}, descLen=${ch?.descriptionLength ?? 0}`,
          errorCode: 'NO_CHAPTERS',
        });
      }
    }

    // 7. Gemini
    if (!geminiRes.ok) {
      items.push({
        id: 'gemini', label: 'Gemini', status: 'fail',
        message: 'Timed out', nextStep: 'Re-run Self-check.',
        technical: String(geminiRes.error?.message ?? geminiRes.error ?? ''),
        errorCode: 'TIMEOUT',
      });
    } else if (!key) {
      items.push({
        id: 'gemini', label: 'Gemini', status: 'warn',
        message: 'Gemini is not connected.',
        nextStep: 'Paste your Gemini API key in Settings or the 3-step setup guide.',
        technical: 'No API key stored in memory or session storage.',
        errorCode: 'GEMINI_NO_KEY',
      });
    } else if (geminiRes.data.originGranted === false) {
      items.push({
        id: 'gemini', label: 'Gemini', status: 'fail',
        message: 'Gemini is not connected.',
        nextStep: 'Click Connect in Settings and allow Chrome permission for generativelanguage.googleapis.com.',
        technical: 'Host permission denied or revoked.',
        errorCode: 'GEMINI_NO_PERMISSION',
      });
    } else {
      items.push({
        id: 'gemini', label: 'Gemini', status: 'ok',
        message: 'Gemini key and origin permission are active.', nextStep: '',
      });
    }

    // 8. Storage
    if (!storageRes.ok) {
      items.push({
        id: 'storage', label: 'Storage', status: 'fail',
        message: 'Timed out', nextStep: 'Restart Chrome or reload the extension.',
        technical: String(storageRes.error?.message ?? storageRes.error ?? ''),
        errorCode: 'TIMEOUT',
      });
    } else if (!storageRes.data.idbOk) {
      items.push({
        id: 'storage', label: 'Storage', status: 'fail',
        message: "History can't be saved.",
        nextStep: 'Check Chrome site/extension storage settings. You can still export current notes.',
        technical: storageRes.data.idbErr || 'IndexedDB open failed.',
        errorCode: 'IDB_FAIL',
      });
    } else if (!storageRes.data.hasSession) {
      items.push({
        id: 'storage', label: 'Storage', status: 'warn',
        message: 'The key will only be remembered for this panel.',
        nextStep: 'chrome.storage.session is unavailable in this environment; reconnect if you close the panel.',
        technical: 'chrome.storage.session API missing.',
        errorCode: 'NO_SESSION_STORAGE',
      });
    } else {
      items.push({
        id: 'storage', label: 'Storage', status: 'ok',
        message: 'IndexedDB history and session storage are available.', nextStep: '',
      });
    }

    // 9. Screenshot
    if (domRes.na) {
      items.push({id: 'screenshot', label: 'Screenshot', status: 'na', message: 'Not applicable.', nextStep: ''});
    } else if (!domRes.ok) {
      items.push({
        id: 'screenshot', label: 'Screenshot', status: 'warn',
        message: 'Open Lecture Notes from the toolbar.',
        nextStep: 'Click the Lecture Notes extension icon on the YouTube tab to grant screenshot access.',
        technical: String(domRes.error?.message ?? domRes.error ?? ''),
        errorCode: 'SCREENSHOT_PROBE_ERR',
      });
    } else if (dom?.canCanvasRead || permRes.data?.hasActiveTab) {
      items.push({
        id: 'screenshot', label: 'Screenshot', status: 'ok',
        message: dom?.canCanvasRead ? 'Canvas frame capture is ready.' : 'Toolbar capture fallback is ready.',
        nextStep: '',
      });
    } else {
      items.push({
        id: 'screenshot', label: 'Screenshot', status: 'fail',
        message: 'Open Lecture Notes from the toolbar.',
        nextStep: 'Launch the panel from the toolbar button on this YouTube tab.',
        technical: `canCanvasRead=${Boolean(dom?.canCanvasRead)}, activeTabPerm=${Boolean(permRes.data?.hasActiveTab)}`,
        errorCode: 'NO_CAPTURE_PATH',
      });
    }

    const overall = items.some(i => i.status === 'fail') ? 'fail' : items.some(i => i.status === 'warn') ? 'warn' : 'ok';
    selfCheckReport = {checkedAt: Date.now(), videoId, overall, meta, items};
    return selfCheckReport;
  } finally {
    selfCheckBusy = false;
    publish();
  }
}

export function rateTopic(sectionId, topicIndex, rating, reason = '') {
  const target = session;
  const language = target?.language;
  const state = target?.languages[language];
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

export async function regenerateSection(sectionId, hint = '') {
  const target = session;
  const language = target?.language;
  const state = target?.languages[language];
  if (!key || !target || !state || regenJob) return;
  const queue = sectionEntries(target, true);
  const entry = queue.find(item => item.id === sectionId);
  const sectionRows = entry?.rows?.length
    ? entry.rows
    : makeSections(target.rows, Infinity, target.chapters).find(sec => sec.start === sectionId)?.rows ?? [];
  if (!sectionRows.length) {
    state.regenErrors.set(sectionId, 'Captions for this section are not loaded.');
    publish();
    return;
  }
  const previousHeadings = queue
    .filter(item => item.id < sectionId && item.chapter?.start === entry?.chapter?.start)
    .flatMap(item => item.topics?.map(topic => topic.heading) ?? []).slice(-5);
  const previousSummary = state.summaries.get(sectionId);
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
    const topics = await generateNotes(
      key, sectionRows, previousHeadings, controller.signal, entry?.chapter?.title, language, hint,
    );
    if (!controller.signal.aborted && topics.length) {
      if (previousSummary) state.undo.set(sectionId, previousSummary);
      const summary = {
        topics,
        signature: JSON.stringify(sectionRows),
        first: sectionRows[0].start,
        last: sectionRows.at(-1).start,
      };
      state.summaries.set(sectionId, summary);
      const edits = state.edits.get(sectionId);
      const parts = [['notes:' + language + ':' + sectionId, summary]];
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
      const message = timedOut ? 'Regenerate timed out. Kept previous notes.' :
        error instanceof TypeError ? 'Could not reach Gemini. Kept previous notes.' :
        error.message + ' Kept previous notes.';
      state.regenErrors.set(sectionId, message);
    }
  } finally {
    clearTimeout(timer);
    if (regenJob === job) regenJob = undefined;
    publish();
  }
}

export function undoRegenerate(sectionId) {
  const target = session;
  const language = target?.language;
  const state = target?.languages[language];
  if (!state || !state.undo.has(sectionId)) return;
  const previous = state.undo.get(sectionId);
  state.undo.delete(sectionId);
  state.summaries.set(sectionId, previous);
  state.regenErrors.delete(sectionId);
  void remember(target, [['notes:' + language + ':' + sectionId, previous]]);
  publish();
}

export async function deleteSection(sectionId) {
  const target = session;
  const language = target?.language;
  const state = target?.languages[language];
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
  const clearedUntil = target.scope === 'all' && target.fullTranscript
    ? Math.max(target.lecture?.duration || 0, target.rows.at(-1)?.start ?? 0, 1e9)
    : Math.max(target.watchedThrough ?? 0, target.lecture?.time ?? 0, target.rows.at(-1)?.start ?? 0, 0);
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
    await writeHistory(target.videoId, LANGUAGE_IDS.map(id => ['cleared:' + id, clearedUntil]));
    const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(LIBRARY_CHANNEL) : null;
    channel?.postMessage({type: 'notes-updated', videoId: target.videoId});
    channel?.postMessage({type: 'frames-cleared', videoId: target.videoId});
    channel?.close();
  } catch (error) {
    console.warn(error);
  }
}

export async function resumeNotes() {
  const target = session;
  const language = target?.language;
  const state = target?.languages[language];
  if (!target || !state) return;
  state.notesClearedUntil = -1;
  publish();
  await writeHistory(target.videoId, [['cleared:' + language, -1]]).catch(error => console.warn(error));
  void summarizeReady();
}

export async function exportNotes(request, chapterOnly, options = {}) {
  const {lecture, language, chapter, format, quizResult, interviewResult, revision} = request;
  const rawEntries = (chapterOnly ? request.current : request.all).map(entry => ({
    ...entry,
    state: entry.state === 'pending' ? (entry.topics?.length ? 'ready' : 'waiting') : entry.state,
    frames: entry.frames.map(({start, image}) => ({start, image})),
  }));
  const entries = filterExportEntries(rawEntries, options);
  if (!entries.length) {
    feedback = 'No notes matched your export filter.';
    publish();
    return;
  }
  const suffix = chapterOnly ? '-chapter-' + Math.floor(chapter.start) : '';
  const filename = 'lecture-notes-' + lecture.id.replace(/[^\w-]/g, '') + '-' + language + suffix;
  try {
    if (format === 'md') {
      download(markdownNotes(lecture, entries), 'text/markdown;charset=utf-8', 'md', filename);
    } else if (format === 'notion') {
      const zipBlob = buildNotionZipBlob(lecture, entries, filename);
      download(zipBlob, 'application/zip', 'zip', filename + '-notion');
    } else if (format === 'anki') {
      const inChapter = start => !chapterOnly || !chapter || (start >= chapter.start && start < (chapter.end ?? Infinity));
      let scopedQuiz = quizResult;
      if (quizResult?.questions && chapterOnly && chapter) {
        const paired = quizResult.questions.map((question, index) => ({question, answer: quizResult.answers?.[index]}))
          .filter(item => inChapter(item.question.start ?? 0));
        scopedQuiz = {
          ...quizResult,
          questions: paired.map(item => item.question),
          answers: paired.map(item => item.answer),
        };
      }
      const scopedInterview = interviewResult?.questions && chapterOnly && chapter
        ? {...interviewResult, questions: interviewResult.questions.filter(item => inChapter(item.start ?? 0))}
        : interviewResult;
      const cards = buildAnkiCards({
        videoId: lecture.id,
        lectureTitle: lecture.title,
        entries,
        quizResult: scopedQuiz,
        interviewResult: scopedInterview,
        revision,
        language,
        quizStyle: options.quizStyle || 'basic',
      });
      if (!cards.length) {
        feedback = 'No terms or practice cards available to export for this selection.';
        publish();
        return;
      }
      download(exportAnkiTsv(cards, lecture.title), 'text/tab-separated-values;charset=utf-8', 'tsv', filename + '-anki');
    } else if (format === 'html') {
      const {renderHtmlExport} = await import('./html-export.jsx');
      const css = await (await fetch(chrome.runtime.getURL('panel.css'))).text();
      download(renderHtmlExport(lecture, entries, css), 'text/html;charset=utf-8', 'html', filename);
    } else {
      const job = await preparePrint({lecture, entries, filename});
      await chrome.tabs.create({url: chrome.runtime.getURL('pdf-preview.html') + '?job=' + job});
    }
  } catch {
    feedback = 'Could not export notes. Try again.';
    publish();
  }
}

export async function openLibrary() {
  const api = globalThis.chrome;
  if (!api?.runtime?.getURL || !api?.tabs?.create) return;
  const url = api.runtime.getURL('library.html');
  try {
    const existing = await api.tabs.query?.({url});
    if (existing?.length) {
      await api.tabs.update(existing[0].id, {active: true});
      if (existing[0].windowId != null) await api.windows?.update?.(existing[0].windowId, {focused: true});
      return;
    }
  } catch {
    // Fallback to creating a new tab when query is unavailable.
  }
  await api.tabs.create({url});
}

export async function openStudy(studyTab = 'ask') {
  const api = globalThis.chrome;
  if (!api?.runtime?.getURL || !api?.tabs?.create) return;
  const baseUrl = api.runtime.getURL('study.html');
  const params = new URLSearchParams();
  if (session?.videoId) params.set('video', session.videoId);
  if (session?.language) params.set('lang', session.language);
  if (studyTab) params.set('tab', studyTab);
  const url = baseUrl + '?' + params.toString();
  try {
    const existing = await api.tabs.query?.({url: baseUrl + '*'});
    if (existing?.length) {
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
  let interval;
  let events = [];
  function onNavigation() {
    tabRevision++;
    void update();
  }
  async function start() {
    try {
      const stored = await api?.storage?.session?.get?.('geminiKey');
      if (!stopped) key = stored?.geminiKey;
    } catch {
      // Captions and a new Gemini connection work without a saved key.
    }
    if (stopped) return;
    const tabs = api?.tabs;
    if (!tabs?.query || !api.scripting?.executeScript) {
      requiresExtension = true;
      publish();
      return;
    }
    events = [
      [tabs.onActivated, onNavigation],
      [tabs.onUpdated, (tabId, change) => {
        if (tabId === tab?.id && (change.url || change.status === 'loading')) onNavigation();
      }],
      [tabs.onRemoved, tabId => {
        for (const [id, target] of sessions) {
          if (target.tabId === tabId) sessions.delete(id);
        }
        if (tabId === tab?.id) onNavigation();
      }],
    ];
    for (const [event, listener] of events) event?.addListener(listener);
    void update();
    interval = setInterval(() => void update(), 1000);
  }
  const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(LIBRARY_CHANNEL) : null;
  if (channel) {
    channel.onmessage = ({data}) => {
      const id = data?.videoId;
      if (!id) return;
      if (data.type === 'study-updated' || data.type === 'revision-updated' || data.type === 'frames-cleared') {
        if (session?.videoId === id) {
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
        cancelAsk();
        cancelPractice();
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
    for (const [event, listener] of events) event?.removeListener?.(listener);
    channel?.close();
    cancelAiJobs();
    regenJob?.controller.abort();
    cancelAsk();
    cancelPractice();
  };
}

