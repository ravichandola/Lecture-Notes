import {DEFAULT_LANGUAGE, LANGUAGE_IDS, createLanguageMap, isSupportedLanguage} from '../domain/languages.ts';
import {cleanRows, makeSections, sectionAt} from '../domain/transcript.ts';
import type {Language} from '../domain/languages.ts';
import type {
  Chapter,
  InterviewQuestion,
  NoteEdits,
  NoteSection,
  NoteTopic,
  QuizResult,
  Revision,
  Screenshot,
} from '../domain/lecture.ts';
import type {CaptionRow} from '../domain/timeline.ts';
import {asList, asRecord} from '../domain/validation.ts';
import {readRevision} from '../database/history.ts';
import type {HistoryRecord, LectureSummary} from '../database/history.ts';
import {
  readCaption,
  readChapters,
  readScreenshot,
  readStoredEdits,
  readStoredSummary,
} from '../database/record-values.ts';
import type {QuizArchive} from './revision.ts';

type SearchMatch =
  | {kind: 'chapter'; title: string; start: number}
  | {kind: 'term'; language: Language; term: string; meaning: string; start: number}
  | {kind: 'note'; language: Language; heading: string; snippet: string; start: number};

export function formatBytes(bytes: number) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const index = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / 1024 ** index;
  return (index === 0 ? Math.round(value) : value.toFixed(value >= 10 ? 1 : 2)) + ' ' + units[index];
}

function snippetAround(text: string, query: string, radius = 70) {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const lower = clean.toLowerCase();
  const at = lower.indexOf(query);
  if (at === -1) return clean.slice(0, radius * 2) + (clean.length > radius * 2 ? '…' : '');
  const start = Math.max(0, at - radius);
  const end = Math.min(clean.length, at + query.length + radius);
  return (start > 0 ? '…' : '') + clean.slice(start, end) + (end < clean.length ? '…' : '');
}

export function totalTopics(lecture: LectureSummary) {
  return LANGUAGE_IDS.reduce((sum, id) => sum + (lecture.languages[id]?.topics ?? 0), 0);
}

export function totalTerms(lecture: LectureSummary) {
  return LANGUAGE_IDS.reduce((sum, id) => sum + (lecture.languages[id]?.terms ?? 0), 0);
}

export function matchLecture(lecture: LectureSummary, rawQuery: string) {
  const query = rawQuery.trim().toLowerCase();
  if (!query) return {lecture, matches: [], totalMatches: 0};

  const terms = query.split(/\s+/).filter(Boolean);
  const matches: SearchMatch[] = [];
  const seenKeys = new Set();

  const titleHit =
    (lecture.title || '').toLowerCase().includes(query) ||
    terms.every(word => (lecture.title || '').toLowerCase().includes(word));

  for (const chapter of lecture.chapters ?? []) {
    const title = chapter?.title || '';
    if (title.toLowerCase().includes(query)) {
      const key = 'chapter:' + chapter.start;
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        matches.push({kind: 'chapter', title, start: chapter.start});
      }
    }
  }

  for (const item of lecture.searchItems ?? []) {
    for (const entry of item.terms ?? []) {
      const combined = (entry.term + ' ' + entry.meaning).toLowerCase();
      if (terms.every(word => combined.includes(word))) {
        const key = 'term:' + item.language + ':' + entry.term.toLowerCase();
        if (!seenKeys.has(key)) {
          seenKeys.add(key);
          matches.push({
            kind: 'term',
            language: item.language,
            term: entry.term,
            meaning: entry.meaning,
            start: item.start,
          });
        }
      }
    }
    const haystack = item.text.toLowerCase();
    if (terms.every(word => haystack.includes(word))) {
      const key = 'note:' + item.language + ':' + item.start + ':' + item.heading;
      if (!seenKeys.has(key)) {
        seenKeys.add(key);
        matches.push({
          kind: 'note',
          language: item.language,
          heading: item.heading,
          snippet: snippetAround(item.text, terms[0]),
          start: item.start,
        });
      }
    }
  }

  if (!titleHit && !matches.length) return null;
  return {lecture, matches: matches.slice(0, 5), totalMatches: matches.length};
}

/**
 * `sortBy` 'recent' orders by `openedAt` (videoId → when it was last opened), newest first; lectures never opened
 * follow in title order.
 */
export function filterAndSortLectures(
  lectures: readonly LectureSummary[],
  query: string,
  sortBy = 'notes',
  openedAt: Readonly<Record<string, number>> = {},
) {
  const results = [];
  for (const lecture of lectures) {
    const hit = matchLecture(lecture, query);
    if (hit) results.push(hit);
  }
  results.sort((a, b) => {
    const x = a.lecture;
    const y = b.lecture;
    if (query.trim() && b.totalMatches !== a.totalMatches) return b.totalMatches - a.totalMatches;
    if (sortBy === 'recent') {
      return (
        (openedAt[y.videoId] ?? 0) - (openedAt[x.videoId] ?? 0) ||
        (x.title || x.videoId).localeCompare(y.title || y.videoId)
      );
    }
    if (sortBy === 'size') return y.bytes - x.bytes || (x.title || '').localeCompare(y.title || '');
    if (sortBy === 'title') return (x.title || x.videoId).localeCompare(y.title || y.videoId);
    if (sortBy === 'watched') return y.watchedThrough - x.watchedThrough || y.bytes - x.bytes;
    return totalTopics(y) - totalTopics(x) || y.watchedThrough - x.watchedThrough || y.bytes - x.bytes;
  });
  return results;
}

export function buildLectureNotes(videoId: string, records: readonly HistoryRecord[], preferredLanguage?: Language) {
  let progress: {title: string; duration: number; watchedThrough: number; chapters: Chapter[]} = {
    title: videoId,
    duration: 0,
    watchedThrough: 0,
    chapters: [],
  };
  let viewLanguage = preferredLanguage;
  const captions: CaptionRow[] = [];
  const frames: Screenshot[] = [];
  const summariesByLanguage = createLanguageMap(
    () => new Map<number, {first: number; last: number; topics: NoteTopic[]}>(),
  );
  const editsByLanguage = createLanguageMap(() => new Map<number, NoteEdits>());
  const quizByLanguage = createLanguageMap<QuizResult | undefined>(() => undefined);
  const interviewByLanguage = createLanguageMap<{questions: InterviewQuestion[]; sectionCount?: number} | undefined>(
    () => undefined,
  );
  const archives = createLanguageMap<QuizArchive>(() => ({}));
  const revisionByLanguage = createLanguageMap<Revision>(() => ({cards: {}, weakTopics: {}}));

  for (const {part, value} of records) {
    const [kind, language, id] = part.split(':');
    const data = asRecord(value);
    if (kind === 'progress' && data) {
      progress = {
        title: typeof data.title === 'string' && data.title ? data.title : videoId,
        duration: typeof data.duration === 'number' ? data.duration : 0,
        watchedThrough: typeof data.watchedThrough === 'number' ? data.watchedThrough : 0,
        chapters: readChapters(data.chapters),
      };
    } else if (kind === 'view' && isSupportedLanguage(data?.language) && !preferredLanguage) {
      viewLanguage = data.language;
    } else if (kind === 'rows') {
      captions.push(
        ...asList(value)
          .map(readCaption)
          .filter(row => row !== undefined),
      );
    } else if (kind === 'frame') {
      const frame = readScreenshot(value);
      if (frame) frames.push(frame);
    } else if (isSupportedLanguage(language) && data) {
      if (kind === 'notes') {
        const summary = readStoredSummary(data, Number(id));
        if (summary) summariesByLanguage[language].set(Number(id), summary);
      } else if (kind === 'edits') {
        editsByLanguage[language].set(Number(id), readStoredEdits(data));
      } else if (kind === 'practice' && Array.isArray(data.questions)) {
        // The practice records were validated at generation time.
        if (id === 'quiz' && !quizByLanguage[language]) quizByLanguage[language] = data as unknown as QuizResult;
        if (id === 'interview' && !interviewByLanguage[language])
          interviewByLanguage[language] = data as {questions: InterviewQuestion[]; sectionCount?: number};
      } else if (kind === 'miss' && typeof data.key === 'string' && typeof data.front === 'string') {
        archives[language][data.key] = data as unknown as QuizArchive[string];
      } else if (kind === 'revision') {
        revisionByLanguage[language] = readRevision(data);
      }
    }
  }

  const hasStudyMaterial = (language: Language) =>
    summariesByLanguage[language]?.size ||
    quizByLanguage[language]?.graded ||
    Object.keys(archives[language] ?? {}).length;
  const activeLanguage =
    viewLanguage && hasStudyMaterial(viewLanguage)
      ? viewLanguage
      : hasStudyMaterial(DEFAULT_LANGUAGE)
        ? DEFAULT_LANGUAGE
        : (LANGUAGE_IDS.find(hasStudyMaterial) ?? (viewLanguage || DEFAULT_LANGUAGE));

  const summaries = summariesByLanguage[activeLanguage];
  const editsMap = editsByLanguage[activeLanguage];
  const cleanedRows = cleanRows(captions);
  const chapters = progress.chapters;
  const entries = new Map<number, NoteSection>();

  for (const {start: id, limit, chapter, rows} of makeSections(cleanedRows, Infinity, chapters)) {
    const summary = summaries.get(id);
    const edits = editsMap.get(id);
    const topics = summary?.topics;
    const state = topics ? (topics.length ? 'ready' : 'skipped') : 'captions';
    if (!topics?.length && state !== 'captions' && !edits?.userLines?.length) continue;
    entries.set(id, {
      id,
      limit,
      chapter,
      start: rows[0].start,
      end: rows.at(-1)?.start ?? rows[0].start,
      rows,
      frames: [],
      state,
      topics,
      edits,
      language: activeLanguage,
    });
  }

  for (const [id, summary] of summaries) {
    if (entries.has(id) || !summary?.topics?.length) continue;
    const range = sectionAt(chapters, summary.first);
    entries.set(id, {
      id,
      chapter: range.chapter,
      start: summary.first,
      end: summary.last,
      rows: [],
      frames: [],
      topics: summary.topics,
      edits: editsMap.get(id),
      state: 'ready',
      language: activeLanguage,
    });
  }

  for (const frame of frames.sort((a, b) => a.start - b.start)) {
    const {start: id, chapter} = sectionAt(chapters, frame.start);
    const entry = entries.get(id) ?? {id, chapter, start: frame.start, end: frame.start, rows: [], frames: []};
    if (!entries.has(id)) entries.set(id, entry);
    entry.frames.push({start: frame.start, image: frame.image});
    entry.start = Math.min(entry.start, frame.start);
    entry.end = Math.max(entry.end, frame.start);
  }

  const ordered = [...entries.values()].sort((a, b) => a.id - b.id);
  return {
    lecture: {id: videoId, title: progress.title, duration: progress.duration, watchedThrough: progress.watchedThrough},
    language: activeLanguage,
    counts: createLanguageMap(id =>
      [...summariesByLanguage[id].values()].reduce((n, item) => n + item.topics.length, 0),
    ),
    quizResult: quizByLanguage[activeLanguage],
    interviewResult: interviewByLanguage[activeLanguage],
    archive: archives[activeLanguage],
    revision: revisionByLanguage[activeLanguage],
    entries: ordered,
  };
}
