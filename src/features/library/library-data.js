import {DEFAULT_LANGUAGE, LANGUAGE_IDS, createLanguageMap} from '../../domain/languages.js';
import {cleanRows, makeSections, sectionAt} from '../../domain/transcript.js';

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const index = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / (1024 ** index);
  return (index === 0 ? Math.round(value) : value.toFixed(value >= 10 ? 1 : 2)) + ' ' + units[index];
}

function snippetAround(text, query, radius = 70) {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  const lower = clean.toLowerCase();
  const at = lower.indexOf(query);
  if (at === -1) return clean.slice(0, radius * 2) + (clean.length > radius * 2 ? '…' : '');
  const start = Math.max(0, at - radius);
  const end = Math.min(clean.length, at + query.length + radius);
  return (start > 0 ? '…' : '') + clean.slice(start, end) + (end < clean.length ? '…' : '');
}

export function totalTopics(lecture) {
  return LANGUAGE_IDS.reduce((sum, id) => sum + (lecture.languages[id]?.topics ?? 0), 0);
}

export function totalTerms(lecture) {
  return LANGUAGE_IDS.reduce((sum, id) => sum + (lecture.languages[id]?.terms ?? 0), 0);
}

export function matchLecture(lecture, rawQuery) {
  const query = rawQuery.trim().toLowerCase();
  if (!query) return {lecture, matches: [], totalMatches: 0};

  const terms = query.split(/\s+/).filter(Boolean);
  const matches = [];
  const seenKeys = new Set();

  const titleHit = (lecture.title || '').toLowerCase().includes(query) ||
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

export function filterAndSortLectures(lectures, query, sortBy = 'notes') {
  const results = [];
  for (const lecture of lectures) {
    const hit = matchLecture(lecture, query);
    if (hit) results.push(hit);
  }
  results.sort((a, b) => {
    const x = a.lecture;
    const y = b.lecture;
    if (query.trim() && b.totalMatches !== a.totalMatches) return b.totalMatches - a.totalMatches;
    if (sortBy === 'size') return y.bytes - x.bytes || (x.title || '').localeCompare(y.title || '');
    if (sortBy === 'title') return (x.title || x.videoId).localeCompare(y.title || y.videoId);
    if (sortBy === 'watched') return y.watchedThrough - x.watchedThrough || y.bytes - x.bytes;
    return totalTopics(y) - totalTopics(x) || y.watchedThrough - x.watchedThrough || y.bytes - x.bytes;
  });
  return results;
}

export function buildLectureNotes(videoId, records, preferredLanguage) {
  let progress = {title: videoId, duration: 0, watchedThrough: 0, chapters: []};
  let viewLanguage = preferredLanguage;
  const captions = [];
  const frames = [];
  const summariesByLanguage = createLanguageMap(() => new Map());
  const editsByLanguage = createLanguageMap(() => new Map());
  const quizByLanguage = createLanguageMap(() => undefined);
  const interviewByLanguage = createLanguageMap(() => undefined);
  const archives = createLanguageMap(() => ({}));
  const revisionByLanguage = createLanguageMap(() => ({cards: {}, weakTopics: {}}));

  for (const {part, value} of records) {
    const [kind, language, id] = part.split(':');
    if (kind === 'progress' && value) {
      progress = {
        title: value.title || videoId,
        duration: value.duration || 0,
        watchedThrough: value.watchedThrough || 0,
        chapters: Array.isArray(value.chapters) ? value.chapters : [],
      };
    } else if (kind === 'view' && value?.language && !preferredLanguage) {
      viewLanguage = value.language;
    } else if (kind === 'rows' && Array.isArray(value)) {
      captions.push(...value);
    } else if (kind === 'frame' && value) {
      frames.push(value);
    } else if (kind === 'notes' && value && summariesByLanguage[language]) {
      summariesByLanguage[language].set(Number(id), value);
    } else if (kind === 'edits' && value && editsByLanguage[language]) {
      editsByLanguage[language].set(Number(id), value);
    } else if (kind === 'practice' && id === 'quiz' && value && quizByLanguage[language] === undefined) {
      quizByLanguage[language] = value;
    } else if (kind === 'practice' && id === 'interview' && value && interviewByLanguage[language] === undefined) {
      interviewByLanguage[language] = value;
    } else if (kind === 'miss' && archives[language]) {
      archives[language][value.key] = value;
    } else if (kind === 'revision' && value && revisionByLanguage[language]) {
      revisionByLanguage[language] = {cards: value.cards ?? {}, weakTopics: value.weakTopics ?? {}};
    }
  }

  const hasStudyMaterial = language => summariesByLanguage[language]?.size || quizByLanguage[language]?.graded ||
    Object.keys(archives[language] ?? {}).length;
  const activeLanguage = hasStudyMaterial(viewLanguage)
    ? viewLanguage
    : hasStudyMaterial(DEFAULT_LANGUAGE)
      ? DEFAULT_LANGUAGE
      : LANGUAGE_IDS.find(hasStudyMaterial) ?? (viewLanguage || DEFAULT_LANGUAGE);

  const summaries = summariesByLanguage[activeLanguage];
  const editsMap = editsByLanguage[activeLanguage];
  const cleanedRows = cleanRows(captions);
  const chapters = progress.chapters;
  const entries = new Map();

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
      end: rows.at(-1).start,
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
    if (!entries.has(id)) {
      entries.set(id, {id, chapter, start: frame.start, end: frame.start, rows: [], frames: []});
    }
    const entry = entries.get(id);
    entry.frames.push({start: frame.start, image: frame.image});
    entry.start = Math.min(entry.start, frame.start);
    entry.end = Math.max(entry.end, frame.start);
  }

  const ordered = [...entries.values()].sort((a, b) => a.id - b.id);
  return {
    lecture: {id: videoId, title: progress.title, duration: progress.duration, watchedThrough: progress.watchedThrough},
    language: activeLanguage,
    counts: Object.fromEntries(LANGUAGE_IDS.map(id => [
      id,
      [...summariesByLanguage[id].values()].reduce((n, item) => n + (item.topics?.length || 0), 0),
    ])),
    quizResult: quizByLanguage[activeLanguage],
    interviewResult: interviewByLanguage[activeLanguage],
    archive: archives[activeLanguage],
    revision: revisionByLanguage[activeLanguage],
    entries: ordered,
  };
}
