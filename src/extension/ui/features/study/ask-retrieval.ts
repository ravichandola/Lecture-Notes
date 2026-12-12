import type {Chapter, NoteReference, NoteSection} from '../../../backend/domain/lecture.ts';
import type {Language} from '../../../backend/domain/languages.ts';
import type {CaptionRow} from '../../../backend/domain/timeline.ts';

interface RetrievalOptions {
  question: string;
  rows?: readonly CaptionRow[];
  entries?: readonly NoteSection[];
  chapters?: readonly Chapter[];
  scope?: 'follow' | 'all';
  watchedThrough?: number;
  currentChapter?: Chapter | null;
}

interface RetrievedNote extends NoteReference {
  chapterStart?: number;
  topicIndex: number;
  text: string;
}

const STOP_WORDS = new Set([
  'a',
  'an',
  'the',
  'is',
  'are',
  'was',
  'were',
  'in',
  'on',
  'at',
  'to',
  'for',
  'of',
  'and',
  'or',
  'what',
  'why',
  'how',
  'when',
  'where',
  'which',
  'who',
  'this',
  'that',
  'it',
  'be',
  'do',
  'does',
  'did',
  'can',
  'could',
  'would',
  'kya',
  'hai',
  'hain',
  'ka',
  'ki',
  'ke',
  'ko',
  'se',
  'mein',
  'me',
  'par',
  'aur',
  'ya',
  'kaise',
  'kyun',
  'kab',
  'kahan',
  'kaun',
  'ye',
  'wo',
  'is',
  'iss',
  'us',
  'tha',
  'thi',
  'the',
  'ho',
  'hota',
  'hoti',
  'explain',
  'batao',
]);

export function tokenizeQuery(text: string) {
  return String(text ?? '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(token => token.length > 1 && !STOP_WORDS.has(token));
}

function scoreDocument(tokens: readonly string[], text: string, k1 = 1.5, b = 0.75, avgLen = 14) {
  if (!tokens.length || !text) return 0;
  const docTokens = String(text)
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
  if (!docTokens.length) return 0;
  const tfMap = new Map<string, number>();
  for (const word of docTokens) tfMap.set(word, (tfMap.get(word) ?? 0) + 1);
  let score = 0;
  const lenNorm = 1 - b + b * (docTokens.length / avgLen);
  for (const token of tokens) {
    const tf = tfMap.get(token) ?? 0;
    if (tf > 0) {
      score += (tf * (k1 + 1)) / (tf + k1 * lenNorm);
    } else {
      // Partial prefix/substring fallback for inflected Hindi/Hinglish/English words
      for (const [docWord, count] of tfMap) {
        if (docWord.length >= 4 && (docWord.includes(token) || token.includes(docWord))) {
          score += 0.5 * ((count * (k1 + 1)) / (count + k1 * lenNorm));
          break;
        }
      }
    }
  }
  return score;
}

export function retrieveLectureContext({
  question,
  rows = [],
  entries = [],
  chapters = [],
  scope = 'follow',
  watchedThrough = Infinity,
  currentChapter = null,
}: RetrievalOptions) {
  const tokens = tokenizeQuery(question);
  const limitTime = scope === 'follow' ? Math.max(0, watchedThrough) : Infinity;

  const allowedRows = rows.filter(row => row.start <= limitTime);
  const futureRows = scope === 'follow' ? rows.filter(row => row.start > limitTime) : [];

  const allowedNotes: RetrievedNote[] = [];
  for (const entry of entries) {
    if (scope === 'follow' && entry.start > limitTime) continue;
    (entry.topics ?? []).forEach((topic, topicIndex) => {
      const start = topic.caption?.start ?? entry.start ?? 0;
      if (scope === 'follow' && start > limitTime) return;
      const text = [
        entry.chapter?.title,
        topic.heading,
        topic.takeaway,
        topic.explanation,
        ...(topic.points ?? []).map(point => point.text),
        ...(topic.terms ?? []).map(term => term.term + ' ' + term.meaning),
        topic.example,
      ]
        .filter(Boolean)
        .join(' ');
      allowedNotes.push({
        sectionId: entry.id,
        chapterStart: entry.chapter?.start,
        topicIndex,
        heading: topic.heading,
        start,
        text,
      });
    });
  }

  // Score allowed caption rows
  const scoredRows = allowedRows.map((row, index) => ({
    index,
    row,
    score: scoreDocument(tokens, row.text),
  }));

  const matchedRowCount = scoredRows.filter(item => item.score > 0).length;

  // Score allowed notes
  const scoredNotes = allowedNotes
    .map(note => ({note, score: scoreDocument(tokens, note.text, 1.5, 0.75, 40)}))
    .sort((a, b) => b.score - a.score);

  const matchedNoteCount = scoredNotes.filter(item => item.score > 0).length;

  // Check spoiler rule: in follow mode, detect when the question targets unwatched material
  if (scope === 'follow' && tokens.length > 0) {
    const allowedText = [...allowedRows.map(row => row.text), ...allowedNotes.map(note => note.text)]
      .join(' ')
      .toLowerCase();
    const bestAllowedScore = Math.max(0, ...scoredRows.map(item => item.score), ...scoredNotes.map(item => item.score));
    const futureTextScores = [
      ...futureRows.map(row => scoreDocument(tokens, row.text)),
      ...chapters.filter(chapter => chapter.start > limitTime).map(chapter => scoreDocument(tokens, chapter.title)),
    ];
    const bestFutureScore = Math.max(0, ...futureTextScores);
    const hasUnwatchedToken = tokens.some(token => {
      if (allowedText.includes(token)) return false;
      return (
        futureRows.some(row => row.text.toLowerCase().includes(token)) ||
        chapters.some(chapter => chapter.start > limitTime && chapter.title.toLowerCase().includes(token))
      );
    });
    if (
      (matchedRowCount === 0 && matchedNoteCount === 0 && bestFutureScore > 0) ||
      (hasUnwatchedToken && bestFutureScore > bestAllowedScore)
    ) {
      return {spoilerBlocked: true, rows: [], notes: []};
    }
  }

  // Select top relevant caption rows plus +/- 1 neighboring row for continuity (max 24 rows)
  const selectedIndexes = new Set<number>();
  const topMatches = [...scoredRows].sort((a, b) => b.score - a.score).slice(0, 12);

  for (const item of topMatches) {
    if (item.score <= 0 && tokens.length > 0) continue;
    for (const neighbor of [item.index - 1, item.index, item.index + 1]) {
      if (neighbor >= 0 && neighbor < allowedRows.length) selectedIndexes.add(neighbor);
    }
  }

  // Fallback for broad questions like "Is chapter ka main idea?" or "Summarize"
  if (selectedIndexes.size === 0 && allowedRows.length > 0) {
    const chapterRows = currentChapter
      ? allowedRows.filter(row => row.start >= currentChapter.start && row.start < (currentChapter.end ?? Infinity))
      : allowedRows;
    const pool = chapterRows.length ? chapterRows : allowedRows;
    const step = Math.max(1, Math.floor(pool.length / 16));
    for (let i = 0; i < pool.length && selectedIndexes.size < 16; i += step) {
      const idx = allowedRows.indexOf(pool[i]);
      if (idx !== -1) selectedIndexes.add(idx);
    }
  }

  const finalRows = [...selectedIndexes]
    .sort((a, b) => a - b)
    .slice(0, 24)
    .map(index => allowedRows[index]);

  const finalNotes = (
    matchedNoteCount > 0
      ? scoredNotes.filter(item => item.score > 0).slice(0, 6)
      : scoredNotes.filter(item => !currentChapter || item.note.chapterStart === currentChapter.start).slice(0, 4)
  ).map(item => item.note);

  return {spoilerBlocked: false, rows: finalRows, notes: finalNotes};
}

export function buildSuggestedQuestions({
  chapter,
  entries = [],
}: {
  chapter?: Chapter;
  entries?: readonly NoteSection[];
  language?: Language;
}) {
  const suggestions = [];
  if (chapter?.title) {
    suggestions.push(`What is the main idea of "${chapter.title}"?`);
  } else {
    suggestions.push('What is the main idea covered so far?');
  }

  const latestTopic = [...entries].reverse().flatMap(entry => entry.topics ?? [])[0];
  if (latestTopic?.heading) {
    suggestions.push(`Explain "${latestTopic.heading}" with an example.`);
  }

  const firstTerm = entries.flatMap(entry => entry.topics ?? []).flatMap(topic => topic.terms ?? [])[0];
  if (firstTerm?.term) {
    suggestions.push(`Why is ${firstTerm.term} important here?`);
  } else {
    suggestions.push('What key takeaways should I remember?');
  }

  return suggestions.slice(0, 4);
}
