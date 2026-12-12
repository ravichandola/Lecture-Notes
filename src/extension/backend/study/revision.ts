import {timestamp, videoLink} from '../domain/transcript.ts';
import {canRateCard, defaultCardState, reviewedToday, scheduleCard, wasRecalled} from '../domain/review-schedule.ts';
import {capDueForExam} from '../domain/exam-plan.ts';
import type {Rating, CardSchedule} from '../domain/review-schedule.ts';
import type {InterviewQuestion, NoteSection, QuizResult, Revision, Screenshot} from '../domain/lecture.ts';

type NoteCardType = 'term' | 'concept' | 'diagram';

interface CardContent {
  sourceType: NoteCardType | 'quiz-miss' | 'quiz' | 'interview';
  front: string;
  back: string;
  topic: string;
  topicKey: string;
  chapter: string;
  start: number;
  explanation?: string;
  hint?: string;
  options?: string[];
  correctIndex?: number;
  yourAnswer?: string;
  frame?: Screenshot;
  missedAt?: number;
}

interface QuizMiss extends CardContent {
  key: string;
  sourceType: 'quiz-miss';
}

interface PendingCard extends CardContent {
  key?: string;
  identity: string;
}

interface TopicMember {
  id: string;
  quizMiss: boolean;
  missedAt: number;
}

export interface Flashcard extends CardContent {
  id: string;
  videoId?: string;
  language?: string;
  state: CardSchedule;
  weak: boolean;
  topicLastMissedAt?: number;
  topicMembers?: TopicMember[];
  identity?: string;
}

export type QuizArchive = Record<string, QuizMiss>;

interface DeckOptions {
  videoId?: string;
  entries?: readonly NoteSection[];
  quizResult?: QuizResult;
  revision?: Revision;
  language?: string;
  archive?: QuizArchive;
}

interface AnkiOptions extends DeckOptions {
  lectureTitle?: string;
  interviewResult?: {questions: InterviewQuestion[]};
  quizStyle?: 'basic' | 'cloze';
  includeQuiz?: boolean;
  includeInterview?: boolean;
}

export type AnkiCard = Flashcard & {lectureTitle?: string};

export {
  DAILY_LIMIT,
  canRateCard,
  dailyDeck,
  defaultCardState,
  formatIntervalLabel,
  isCardDue,
  isRetryDue,
  localMidnight,
  reviewedToday,
  scheduleCard,
  sortReviewDeck,
  wasReviewedToday,
} from '../domain/review-schedule.ts';

/**
 * Saves a rating. With `examDay` (the nearest exam whose syllabus has this lecture), the next due date is pulled in
 * to the exam eve when it would land on or after the exam, so the card comes back once before it. Only `dueAt`
 * changes: the Leitner box follows `intervalDays`, which stays as scheduled.
 */
export function rateRevision(revision: Revision, card: Flashcard, rating: Rating, now = Date.now(), examDay?: string) {
  const previous = revision.cards[card.id];
  if (card.state && (previous?.lastReviewedAt ?? 0) !== card.state.lastReviewedAt) return revision;
  if (!canRateCard({...card, state: previous}, reviewedToday(revision.cards, now), now)) return revision;
  const scheduled = scheduleCard(previous, rating, now);
  if (examDay) scheduled.dueAt = capDueForExam(scheduled.dueAt, examDay, now);
  const cards: Record<string, CardSchedule> = {...revision.cards, [card.id]: scheduled};
  const weakTopics = updateWeakTopicOnReview(revision.weakTopics, card, rating, now);
  const topic = weakTopics[card.topicKey];
  if (
    ['good', 'easy'].includes(rating) &&
    topic &&
    topic.lastMissedAt === card.topicLastMissedAt &&
    card.topicMembers?.length
  ) {
    const hasMiss = card.topicMembers.some(({id, quizMiss}) => quizMiss || cards[id]?.lapses > 0);
    const outstanding = card.topicMembers.some(({id, quizMiss, missedAt}) => {
      const state = cards[id];
      if (!quizMiss && !state?.lapses) return false;
      return !wasRecalled(state, missedAt);
    });
    if (hasMiss && !outstanding) weakTopics[card.topicKey] = {...topic, resolved: true};
  }
  return {cards, weakTopics};
}

/**
 * The card with its review state, weak flag and topic miss time re-read from a newer revision, the same way
 * `buildFlashcards` derives them, so a later rating of it in the same session is accepted and can resolve its topic.
 */
export function refreshCard<C extends Flashcard>(card: C, revision: Revision): C {
  const stored = revision.cards[card.id];
  const topic = revision.weakTopics[card.topicKey];
  return {
    ...card,
    state: {...defaultCardState(), ...stored},
    topicLastMissedAt: topic?.lastMissedAt,
    weak: topic ? !topic.resolved : card.sourceType === 'quiz-miss' && !wasRecalled(stored, card.missedAt ?? 0),
  };
}

/** Weak topics that went from open to resolved between two revisions, with the miss they closed. */
export function newlyResolvedTopics(
  before: Revision['weakTopics'] | undefined,
  after: Revision['weakTopics'] | undefined,
) {
  return Object.entries(after ?? {})
    .filter(([key, topic]) => topic?.resolved && before?.[key] && !before[key].resolved)
    .map(([key, topic]) => ({topicKey: key, missedAt: topic.lastMissedAt ?? 0}));
}

export function resolveTopic(revision: Revision, key: string) {
  const topic = revision.weakTopics[key];
  if (!topic) return revision;
  return {...revision, weakTopics: {...revision.weakTopics, [key]: {...topic, resolved: true}}};
}

function normalizeKey(text: unknown) {
  return (
    String(text || '')
      .toLowerCase()
      // The range is the Devanagari block; combining marks inside it are meant to match.
      // eslint-disable-next-line no-misleading-character-class
      .replace(/[^a-z0-9\u0900-\u097f]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48)
  );
}

export function topicKey(heading: string, start = 0) {
  return normalizeKey(heading || 'topic') + ':' + Math.floor(start || 0);
}

export function findTopicForTimestamp(entries: readonly NoteSection[] | undefined, targetStart: number) {
  let best = null;
  let bestDistance = Infinity;
  for (const entry of entries ?? []) {
    for (const topic of entry.topics ?? []) {
      const start = topic.caption?.start ?? entry.start ?? 0;
      const evidence = [
        start,
        ...(topic.points ?? []).map(point => point.evidence?.start),
        ...(topic.diagram?.steps ?? []).map(step => step.evidence?.start),
      ];
      const distance = Math.min(...evidence.filter(Number.isFinite).map(time => Math.abs(time - (targetStart ?? 0))));
      if (distance < bestDistance) {
        bestDistance = distance;
        best = {
          key: topicKey(topic.heading, start),
          heading: topic.heading,
          chapter: entry.chapter?.title || '',
          start,
        };
      }
    }
  }
  return best;
}

function nearestFrame(entry: NoteSection | undefined, start: number) {
  let best: Screenshot | undefined;
  for (const frame of entry?.frames ?? []) {
    if (
      frame.image &&
      Math.abs(frame.start - start) <= 12 &&
      (!best || Math.abs(frame.start - start) < Math.abs(best.start - start))
    )
      best = frame;
  }
  return best;
}

export function quizMissParts(
  language: string | undefined,
  entries: readonly NoteSection[],
  result: QuizResult | undefined,
  archive: QuizArchive = {},
  now = Date.now(),
  backfill = false,
): [string, QuizMiss][] {
  if (!result?.graded || !Array.isArray(result.questions)) return [];
  const parts: [string, QuizMiss][] = [];
  for (const [i, question] of result.questions.entries()) {
    const chosen = result.answers?.[i];
    if (chosen === question.correctIndex) continue;
    const start = question.start ?? 0;
    const key = JSON.stringify([start, question.question]);
    if (backfill && archive[key]) continue;
    const matched = findTopicForTimestamp(entries, start);
    parts.push([
      'miss:' + language + ':' + key,
      {
        key,
        sourceType: 'quiz-miss',
        front: question.question,
        back: question.options?.[question.correctIndex] ?? '',
        options: question.options ?? [],
        correctIndex: question.correctIndex,
        explanation: question.explanation ?? '',
        yourAnswer: typeof chosen === 'number' ? (question.options?.[chosen] ?? '') : '',
        topic: matched?.heading || 'Quiz review',
        topicKey: matched?.key ?? topicKey(question.question, start),
        chapter: matched?.chapter || '',
        start,
        missedAt: backfill ? 0 : now,
      },
    ]);
  }
  return parts;
}

const SECTION_LABEL =
  /^(?:(?:course|lecture|chapter|section|topic|module|video)\s+)?(?:intro(?:duction)?|overview|agenda|outline|recap|summary|wrap[- ]?up|conclusion|welcome)(?:\s+\d+)?$/i;
const DIAGRAM_LABEL = /^(?:(?:step|stage|phase|option|case)\s*[a-z0-9]+|\d+)$/i;

function promptText(value: unknown) {
  return String(value ?? '')
    .replace(/\s+/g, ' ')
    .trim();
}

function conceptPrompt(heading: string, hinglish: boolean) {
  if (!heading || SECTION_LABEL.test(heading)) return '';
  if (heading.endsWith('?')) return heading;
  return hinglish
    ? heading + ' ka main idea kya hai? Apne shabdon mein samjhao.'
    : 'What is the main idea behind ' + heading + '?';
}

function diagramPrompt(heading: string, label: string, kind: 'flow' | 'comparison', hinglish: boolean) {
  if (!label || DIAGRAM_LABEL.test(label)) return '';
  const topic = heading && !heading.endsWith('?') && !SECTION_LABEL.test(heading) ? heading : '';
  const namedStep = '“' + label + '”';
  if (kind === 'comparison') {
    const subject = topic ? namedStep + ' in ' + topic : namedStep;
    if (!hinglish) return 'What distinguishes ' + subject + '?';
    return (topic ? topic + ' ki comparison mein ' : '') + namedStep + ' ki khaas baat kya hai?';
  }
  if (!hinglish) return 'What happens during ' + namedStep + (topic ? ' in ' + topic : '') + '?';
  return (topic ? topic + ' mein ' : '') + namedStep + ' wale step par kya hota hai?';
}

export function buildFlashcards({
  videoId,
  entries = [],
  quizResult,
  revision,
  language,
  archive = {},
}: DeckOptions): Flashcard[] {
  const states = revision?.cards ?? {};
  const weakTopics = revision?.weakTopics ?? {};
  const cards: PendingCard[] = [];
  const languageHi = language === 'hinglish';
  for (const entry of entries) {
    for (const topic of entry.topics ?? []) {
      const start = topic.caption?.start ?? entry.start ?? 0;
      const heading = promptText(topic.heading);
      const base = {
        topic: topic.heading,
        topicKey: topicKey(topic.heading, start),
        chapter: entry.chapter?.title || '',
        start,
      };
      function add(sourceType: NoteCardType, front: string, back: string | undefined, identity: string, time = start) {
        if (!front || !back?.trim()) return;
        cards.push({
          ...base,
          sourceType,
          front,
          back,
          start: time,
          identity,
          frame: nearestFrame(entry, time),
          hint: sourceType === 'term' ? topic.example : '',
        });
      }
      for (const item of topic.terms ?? []) {
        const term = promptText(item?.term);
        const definition = promptText(item?.meaning);
        if (!term || !definition || term.toLowerCase() === definition.toLowerCase()) continue;
        const prompt = languageHi ? term + ' kya hai?' : 'What does “' + term + '” mean?';
        add('term', prompt, item.meaning, item.term);
      }
      const main =
        [topic.explanation, topic.takeaway].find(value => promptText(value)) ||
        topic.points
          ?.map(point => point.text)
          .filter(text => promptText(text))
          .join('\n');
      if (promptText(main).toLowerCase() !== heading.toLowerCase()) {
        add('concept', conceptPrompt(heading, languageHi), main, topic.heading);
      }
      for (const [i, step] of (topic.diagram?.steps ?? []).entries()) {
        const label = promptText(step.label);
        const detail = promptText(step.detail);
        if (!detail || label.toLowerCase() === detail.toLowerCase()) continue;
        const prompt = diagramPrompt(heading, label, topic.diagram?.kind ?? 'flow', languageHi);
        add(
          'diagram',
          prompt,
          step.detail,
          JSON.stringify([topic.heading, i, step.label]),
          step.evidence?.start ?? start,
        );
      }
    }
  }
  const misses = new Map(Object.entries(archive));
  for (const [, miss] of quizMissParts(language, entries, quizResult, archive, 0, true)) misses.set(miss.key, miss);
  for (const miss of misses.values()) {
    const entry = entries.find(item =>
      item.topics?.some(t => topicKey(t.heading, t.caption?.start ?? item.start) === miss.topicKey),
    );
    cards.push({...miss, identity: miss.front, frame: nearestFrame(entry, miss.start)});
  }

  // Keep old IDs for unambiguous cards and deterministic suffixes for collisions.
  const buckets = new Map<string, Map<string, PendingCard>>();
  const unique: PendingCard[] = [];
  for (const card of cards) {
    const type = card.sourceType === 'quiz-miss' ? 'quiz' : card.sourceType;
    const base = type + ':' + normalizeKey(card.identity) + ':' + Math.floor(card.start);
    const key = card.key ?? card.identity.trim();
    const bucket = buckets.get(base) ?? new Map<string, PendingCard>();
    if (!buckets.has(base)) buckets.set(base, bucket);
    if (bucket.has(key)) continue;
    bucket.set(key, card);
    unique.push(card);
  }
  const ids = new Map<PendingCard, string>();
  for (const [base, bucket] of buckets) {
    const keys = [...bucket.keys()].sort();
    // Simple unpunctuated terms win ambiguous legacy IDs, e.g. C before C++.
    const owner = keys.find(key => key.toLowerCase() === normalizeKey(key)) ?? keys[0];
    for (const [key, card] of bucket) {
      const distinctId = base + ':' + encodeURIComponent(key);
      ids.set(card, key === owner && !Object.hasOwn(states, distinctId) ? base : distinctId);
    }
  }
  const result = unique.flatMap(card => {
    const id = ids.get(card);
    if (!id) return [];
    return [
      {
        ...card,
        id,
        videoId,
        language,
        state: {...defaultCardState(), ...states[id]},
        topicLastMissedAt: weakTopics[card.topicKey]?.lastMissedAt,
        weak: weakTopics[card.topicKey]
          ? !weakTopics[card.topicKey].resolved
          : card.sourceType === 'quiz-miss' && !wasRecalled(states[id], card.missedAt ?? 0),
      } satisfies Flashcard,
    ];
  });
  const members = new Map<string, TopicMember[]>();
  for (const card of result) {
    const group = members.get(card.topicKey) ?? [];
    if (!members.has(card.topicKey)) members.set(card.topicKey, group);
    group.push({id: card.id, quizMiss: card.sourceType === 'quiz-miss', missedAt: card.missedAt ?? 0});
  }
  return result.map(card => ({...card, topicMembers: members.get(card.topicKey)}));
}

export function recordQuizWeakTopics(
  existingWeak: Revision['weakTopics'] | undefined,
  entries: readonly NoteSection[],
  quizResult: QuizResult | undefined,
  now = Date.now(),
) {
  const next = {...(existingWeak ?? {})};
  if (!quizResult?.graded || !Array.isArray(quizResult.questions)) return next;
  const answers = quizResult.answers ?? [];
  quizResult.questions.forEach((question, index) => {
    if (answers[index] === question.correctIndex) return;
    const start = question.start ?? 0;
    const matched = findTopicForTimestamp(entries, start);
    const key = matched?.key ?? topicKey(question.question, start);
    const previous = next[key];
    next[key] = {
      key,
      topic: matched?.heading || question.question.slice(0, 70),
      chapter: matched?.chapter || '',
      start: matched?.start ?? start,
      quizMisses: (previous?.quizMisses ?? 0) + 1,
      reviewMisses: previous?.reviewMisses ?? 0,
      lastMissedAt: now,
      resolved: false,
    };
  });
  return next;
}

export function updateWeakTopicOnReview(
  existingWeak: Revision['weakTopics'] | undefined,
  card: Flashcard,
  rating: Rating,
  now = Date.now(),
) {
  const next = {...(existingWeak ?? {})};
  const key = card.topicKey;
  if (!key) return next;
  const previous = next[key];
  if (rating === 'again') {
    next[key] = {
      key,
      topic: card.topic || previous?.topic || 'Review topic',
      chapter: card.chapter || previous?.chapter || '',
      start: card.start ?? previous?.start ?? 0,
      quizMisses: previous?.quizMisses ?? (card.sourceType === 'quiz-miss' ? 1 : 0),
      reviewMisses: (previous?.reviewMisses ?? 0) + 1,
      lastMissedAt: now,
      resolved: false,
    };
  }
  return next;
}

export function listWeakTopics(revision?: Revision) {
  const weakMap = revision?.weakTopics ?? {};
  return Object.values(weakMap)
    .filter(item => item && !item.resolved && (item.quizMisses ?? 0) + (item.reviewMisses ?? 0) > 0)
    .sort((a, b) => {
      const scoreA = (a.quizMisses ?? 0) * 2 + (a.reviewMisses ?? 0);
      const scoreB = (b.quizMisses ?? 0) * 2 + (b.reviewMisses ?? 0);
      return scoreB - scoreA || (b.lastMissedAt ?? 0) - (a.lastMissedAt ?? 0);
    });
}

function escapeAnkiHtml(text: unknown) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/`([^`\n]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*\n]+?)\*\*/g, '<b>$1</b>')
    .replace(/\r\n|[\r\n]/g, '<br>')
    .replace(/\t/g, ' ');
}

function sanitizeTag(value: unknown) {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function buildAnkiCards({
  videoId,
  lectureTitle = '',
  entries = [],
  quizResult,
  interviewResult,
  revision,
  language,
  quizStyle = 'basic',
  includeQuiz = true,
  includeInterview = true,
}: AnkiOptions): AnkiCard[] {
  const cardStates = revision?.cards ?? {};
  const weakTopics = revision?.weakTopics ?? {};
  const noteCards = buildFlashcards({videoId, entries, quizResult: undefined, revision, language}).map(card => ({
    ...card,
    lectureTitle,
  }));

  const cards: AnkiCard[] = [...noteCards];
  const seen = new Set(noteCards.map(card => card.id));

  if (includeQuiz && Array.isArray(quizResult?.questions)) {
    const answers = quizResult.answers ?? [];
    quizResult.questions.forEach((question, index) => {
      const start = question.start ?? 0;
      const matched = findTopicForTimestamp(entries, start);
      const chosen = answers[index];
      const missed = Boolean(quizResult.graded && chosen !== question.correctIndex);
      const id = 'anki-quiz:' + normalizeKey(question.question) + ':' + Math.floor(start);
      if (seen.has(id)) return;
      seen.add(id);
      const tKey = matched?.key ?? topicKey(question.question, start);
      const correctOption = question.options?.[question.correctIndex] ?? '';
      const optionLines = (question.options ?? [])
        .map((option, optionIdx) => String.fromCharCode(65 + optionIdx) + ') ' + option)
        .join('\n');
      const front =
        quizStyle === 'cloze'
          ? question.question + '\n\nAnswer: {{c1::' + correctOption + '}}'
          : question.question + (optionLines ? '\n\n' + optionLines : '');
      const back = quizStyle === 'cloze' ? question.explanation || correctOption : correctOption;
      cards.push({
        id,
        videoId,
        lectureTitle,
        language,
        sourceType: missed ? 'quiz-miss' : 'quiz',
        front,
        back,
        explanation: quizStyle === 'cloze' ? '' : (question.explanation ?? ''),
        topic: matched?.heading || 'Quiz',
        topicKey: tKey,
        chapter: matched?.chapter || '',
        start,
        weak: weakTopics[tKey] ? !weakTopics[tKey].resolved : missed,
        state: cardStates[id] ?? defaultCardState(),
      });
    });
  }

  if (includeInterview && Array.isArray(interviewResult?.questions)) {
    interviewResult.questions.forEach(item => {
      const start = item.start ?? 0;
      const matched = findTopicForTimestamp(entries, start);
      const id = 'anki-interview:' + normalizeKey(item.question) + ':' + Math.floor(start);
      if (seen.has(id)) return;
      seen.add(id);
      const tKey = matched?.key ?? topicKey(item.question, start);
      cards.push({
        id,
        videoId,
        lectureTitle,
        language,
        sourceType: 'interview',
        front: item.question,
        back: item.answer,
        topic: matched?.heading || 'Interview',
        topicKey: tKey,
        chapter: matched?.chapter || '',
        start,
        weak: Boolean(weakTopics[tKey] && !weakTopics[tKey].resolved),
        state: defaultCardState(),
      });
    });
  }

  return cards;
}

export function exportAnkiTsv(cards: readonly AnkiCard[], lectureTitle = '') {
  const lines = ['#separator:tab', '#html:true', '#tags column:4'];
  for (const card of cards) {
    const frontPrefix =
      card.sourceType === 'quiz-miss'
        ? '<small>[Quiz Review]</small><br>'
        : card.sourceType === 'interview'
          ? '<small>[Interview]</small><br>'
          : card.sourceType === 'quiz'
            ? '<small>[Quiz]</small><br>'
            : '';
    const prompt = [
      card.front,
      ...(card.options ?? []).map((option, i) => String.fromCharCode(65 + i) + ') ' + option),
    ].join('\n');
    const front = frontPrefix + escapeAnkiHtml(prompt);
    const backParts = [escapeAnkiHtml(card.back)];
    if (card.explanation) backParts.push('<br><br>' + escapeAnkiHtml(card.explanation));
    if (card.hint) backParts.push('<br><br><i>Example/Context: ' + escapeAnkiHtml(card.hint) + '</i>');
    if (card.videoId) {
      const url = videoLink(card.videoId, card.start ?? 0);
      backParts.push('<br><br><a href="' + url + '">Watch at ' + timestamp(card.start ?? 0) + '</a>');
    }
    const sourceLabel =
      card.sourceType === 'quiz-miss'
        ? 'Quiz miss'
        : card.sourceType === 'quiz'
          ? 'Quiz'
          : card.sourceType === 'interview'
            ? 'Interview'
            : card.sourceType === 'diagram'
              ? 'Diagram'
              : card.sourceType === 'concept'
                ? 'Concept'
                : 'Term';
    const source = [sourceLabel, lectureTitle || card.lectureTitle || '', card.chapter || '', card.topic || '']
      .filter(Boolean)
      .map(value => escapeAnkiHtml(String(value).replace(/[\t\r\n]+/g, ' ')))
      .join(' · ');

    const tags = [
      'lecture-notes',
      card.language,
      card.sourceType,
      card.weak ? 'weak-topic' : '',
      lectureTitle || card.lectureTitle ? 'lecture-' + sanitizeTag(lectureTitle || card.lectureTitle).slice(0, 28) : '',
      card.chapter ? 'chapter-' + sanitizeTag(card.chapter).slice(0, 24) : '',
      card.videoId ? 'yt-' + sanitizeTag(card.videoId) : '',
    ]
      .filter(Boolean)
      .join(' ');

    lines.push([front, backParts.join(''), source, tags].join('\t'));
  }
  return lines.join('\n');
}
