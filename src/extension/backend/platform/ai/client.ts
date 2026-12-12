import {DEFAULT_LANGUAGE, matchesNoteLanguage} from '../../domain/languages.ts';
import type {
  AnswerSegment,
  AskTurn,
  InterviewQuestion,
  NoteReference,
  NoteTopic,
  QuizQuestion,
} from '../../domain/lecture.ts';
import type {CaptionRow} from '../../domain/timeline.ts';
import {
  askLecture,
  explainSlideWithGemini,
  generateChaptersWithGemini,
  generateNotes,
  generatePractice,
  gradeRecallBatchWithGemini,
  transformTextWithGemini,
  translateTextWithGemini,
  writeReviewQuestionsWithGemini,
} from '../gemini.ts';
import {
  askLectureWithNano,
  generateNotesWithNano,
  generatePracticeWithNano,
  gradeRecallBatchWithNano,
  promptNanoJson,
  writeReviewQuestionsWithNano,
} from '../chrome-ai/prompt.ts';
import type {GradeItem, QuestionSource, RecallGrade} from '../../domain/recall-grade.ts';
import type {Chapter} from '../../domain/lecture.ts';
import {asList, asRecord} from '../../domain/validation.ts';
import {explainSlideWithNano} from '../chrome-ai/vision.ts';
import {expandNoteWithChrome, proofreadTextWithChrome, rewriteTextWithChrome} from '../chrome-ai/writing-tools.ts';
import {TRANSLATION_TARGETS, translateTextWithChrome} from '../chrome-ai/language.ts';
import type {TextTransformAction} from '../chrome-ai/writing-tools.ts';
import type {TranslationTargetCode} from '../chrome-ai/language.ts';
import {getAiRuntimeState, readGeminiSessionKey} from './router.ts';
import type {ActiveAiEngine} from './capabilities.ts';

interface AskNote extends NoteReference {
  text: string;
}

interface AskContext {
  language?: string;
  history?: readonly AskTurn[];
  captions?: readonly CaptionRow[];
  notes?: readonly AskNote[];
  chapterTitle?: string;
}

type PracticeTopic = NoteTopic & {chapter?: string};

export async function resolveExecutionEngine(geminiKey?: string): Promise<{engine: ActiveAiEngine; geminiKey: string}> {
  const key = (geminiKey ?? '').trim();
  const state = await getAiRuntimeState(key);
  return {engine: state.engine, geminiKey: key};
}

export async function generateSectionNotes({
  geminiKey,
  rows,
  previousHeadings,
  signal,
  chapterTitle,
  language = DEFAULT_LANGUAGE,
  hint = '',
}: {
  geminiKey?: string;
  rows: readonly CaptionRow[];
  previousHeadings?: readonly string[];
  signal?: AbortSignal;
  chapterTitle?: string;
  language?: string;
  hint?: string;
}): Promise<NoteTopic[]> {
  const {engine, geminiKey: key} = await resolveExecutionEngine(geminiKey);
  const run = (languageRetry: boolean) => {
    if (engine === 'gemini' && key)
      return generateNotes(key, rows, previousHeadings, signal, chapterTitle, language, hint, languageRetry);
    if (engine === 'chrome')
      return generateNotesWithNano(rows, previousHeadings, signal, chapterTitle, language, hint, languageRetry);
    throw new Error('Connect a Gemini API key or enable Chrome Built-in AI in Settings.');
  };
  const topics = await run(false);
  // Models occasionally answer in English despite the instruction (most often right after a language
  // switch, when captions are English). Check the prose and retry once with an explicit correction.
  // Only Gemini follows a correction; on Chrome built-in AI a retry just doubles a slow on-device run.
  if (engine === 'gemini' && topics.length && !matchesNoteLanguage(topicsText(topics), language) && !signal?.aborted) {
    const retried = await run(true);
    if (retried.length && matchesNoteLanguage(topicsText(retried), language)) return retried;
  }
  return topics;
}

function topicsText(topics: readonly NoteTopic[]) {
  return topics
    .flatMap(topic => [
      topic.heading,
      topic.explanation,
      topic.takeaway ?? '',
      topic.example ?? '',
      ...topic.points.map(point => point.text),
    ])
    .join(' ');
}

export async function answerLectureQuestion({
  geminiKey,
  question,
  context,
  signal,
}: {
  geminiKey?: string;
  question: string;
  context: AskContext;
  signal?: AbortSignal;
}): Promise<{found: boolean; segments: AnswerSegment[]}> {
  const {engine, geminiKey: key} = await resolveExecutionEngine(geminiKey);
  if (engine === 'gemini' && key) {
    return askLecture(key, question, context, signal);
  }
  if (engine === 'chrome') {
    return askLectureWithNano(question, context, signal);
  }
  throw new Error('Connect a Gemini API key or enable Chrome Built-in AI in Settings.');
}

export function generateStudyPractice(args: {
  geminiKey?: string;
  kind: 'quiz';
  language: string;
  topics: readonly PracticeTopic[];
  signal?: AbortSignal;
}): Promise<QuizQuestion[]>;
export function generateStudyPractice(args: {
  geminiKey?: string;
  kind: 'interview';
  language: string;
  topics: readonly PracticeTopic[];
  signal?: AbortSignal;
}): Promise<InterviewQuestion[]>;
export function generateStudyPractice(args: {
  geminiKey?: string;
  kind: 'quiz' | 'interview';
  language: string;
  topics: readonly PracticeTopic[];
  signal?: AbortSignal;
}): Promise<(QuizQuestion | InterviewQuestion)[]>;
export async function generateStudyPractice({
  geminiKey,
  kind,
  language,
  topics,
  signal,
}: {
  geminiKey?: string;
  kind: 'quiz' | 'interview';
  language: string;
  topics: readonly PracticeTopic[];
  signal?: AbortSignal;
}): Promise<(QuizQuestion | InterviewQuestion)[]> {
  const {engine, geminiKey: key} = await resolveExecutionEngine(geminiKey);
  if (engine === 'gemini' && key) {
    return generatePractice(key, kind, language, topics, signal);
  }
  if (engine === 'chrome') {
    return generatePracticeWithNano(kind, language, topics, signal);
  }
  throw new Error('Connect a Gemini API key or enable Chrome Built-in AI in Settings.');
}

/**
 * The engine for study helpers that run without the page's key at hand (review checks and questions): the key
 * saved for this browser session, else Chrome built-in AI when it is ready. `none` means: fall back to self-rating.
 */
async function studyEngine() {
  const state = await getAiRuntimeState(await readGeminiSessionKey());
  const key = state.engine === 'gemini' ? await readGeminiSessionKey() : '';
  const engine: ActiveAiEngine = state.engine === 'chrome' && !state.chromeReady ? 'none' : state.engine;
  return {engine, key};
}

/** Whether review answers can be checked and questions written by AI right now. */
export async function hasStudyAi() {
  return (await studyEngine()).engine !== 'none';
}

/**
 * Scores every typed answer of a review session together, at its end. Null when no AI is ready, so the caller
 * keeps the learner's own ratings; ids missing from the map were not scored.
 */
export async function gradeRecallAnswers(
  items: readonly GradeItem[],
  language = DEFAULT_LANGUAGE,
  signal?: AbortSignal,
): Promise<Map<number, RecallGrade> | null> {
  if (!items.length) return new Map();
  const {engine, key} = await studyEngine();
  if (engine === 'gemini' && key) return gradeRecallBatchWithGemini(key, language, items, signal);
  if (engine === 'chrome') return gradeRecallBatchWithNano(items, signal);
  return null;
}

/** Rewrites template review questions. An empty map when no AI is ready. */
export async function writeReviewQuestions(
  language: string,
  cards: readonly QuestionSource[],
  signal?: AbortSignal,
): Promise<Map<number, string>> {
  if (!cards.length) return new Map();
  const {engine, key} = await studyEngine();
  if (engine === 'gemini' && key) return writeReviewQuestionsWithGemini(key, language, cards, signal);
  if (engine === 'chrome') return writeReviewQuestionsWithNano(cards, signal);
  return new Map();
}

export async function explainCapturedSlide({
  geminiKey,
  image,
  language = DEFAULT_LANGUAGE,
  context = '',
  signal,
}: {
  geminiKey?: string;
  image: string;
  language?: string;
  context?: string;
  signal?: AbortSignal;
}): Promise<string> {
  const {engine, geminiKey: key} = await resolveExecutionEngine(geminiKey);
  if (engine === 'gemini' && key) {
    return explainSlideWithGemini(key, image, {language, context, signal});
  }
  if (engine === 'chrome') {
    return explainSlideWithNano(image, {language, context, signal});
  }
  throw new Error('Connect a Gemini API key or enable Chrome Built-in AI in Settings.');
}

export async function transformStudyText({
  geminiKey,
  text,
  action,
  language = DEFAULT_LANGUAGE,
  context = '',
  signal,
}: {
  geminiKey?: string;
  text: string;
  action: TextTransformAction;
  language?: string;
  context?: string;
  signal?: AbortSignal;
}): Promise<string> {
  const {engine, geminiKey: key} = await resolveExecutionEngine(geminiKey);
  if (engine === 'gemini' && key) {
    return transformTextWithGemini(key, text, action, {language, context, signal});
  }
  if (engine === 'chrome') {
    if (action === 'expand') return expandNoteWithChrome(text, {sharedContext: context, language, signal});
    if (action === 'proofread') return proofreadTextWithChrome(text, {signal});
    return rewriteTextWithChrome(text, {style: action, sharedContext: context, language, signal});
  }
  throw new Error('Connect a Gemini API key or enable Chrome Built-in AI in Settings.');
}

export async function translateStudyText({
  geminiKey,
  text,
  targetLanguage,
  sourceLanguage,
  signal,
}: {
  geminiKey?: string;
  text: string;
  targetLanguage: TranslationTargetCode;
  sourceLanguage?: string;
  signal?: AbortSignal;
}): Promise<string> {
  const key = (geminiKey ?? '').trim();
  const state = await getAiRuntimeState(key);
  if (state.engine === 'gemini' && key) {
    const label = TRANSLATION_TARGETS.find(item => item.code === targetLanguage)?.label ?? targetLanguage;
    return translateTextWithGemini(key, text, label, signal);
  }
  if (state.engine === 'chrome' || (state.mode !== 'gemini' && state.capabilities.translator)) {
    return translateTextWithChrome(text, {sourceLanguage, targetLanguage, signal});
  }
  throw new Error('Connect a Gemini API key or enable Chrome Built-in AI in Settings.');
}

export async function generateSmartChapters({
  geminiKey,
  rows,
  duration,
  signal,
}: {
  geminiKey?: string;
  rows: readonly CaptionRow[];
  duration: number;
  signal?: AbortSignal;
}): Promise<Chapter[]> {
  if (rows.length < 3) return [];
  const {engine, geminiKey: key} = await resolveExecutionEngine(geminiKey);
  let rawChapters: {title: string; start: number}[];

  if (engine === 'gemini' && key) {
    rawChapters = await generateChaptersWithGemini(key, rows, duration, signal);
  } else if (engine === 'chrome') {
    const step = Math.max(1, Math.ceil(rows.length / 40));
    const sampled = rows
      .filter((_, index) => index % step === 0)
      .map(row => ({
        start: Math.floor(row.start),
        text: row.text.slice(0, 120),
      }));
    const schema = {
      type: 'object',
      required: ['chapters'],
      properties: {
        chapters: {
          type: 'array',
          maxItems: 10,
          items: {
            type: 'object',
            required: ['title', 'start'],
            properties: {title: {type: 'string'}, start: {type: 'integer', minimum: 0}},
          },
        },
      },
    };
    const parsed = await promptNanoJson(
      'Group this lecture transcript into 3 to 8 sequential chapters with concise 2–5 word titles and integer start seconds.',
      JSON.stringify({duration: Math.floor(duration), transcript: sampled}),
      schema,
      signal,
    );
    rawChapters = asList(asRecord(parsed)?.chapters).flatMap(item => {
      const ch = asRecord(item);
      const title = typeof ch?.title === 'string' ? ch.title.trim().slice(0, 80) : '';
      const start =
        typeof ch?.start === 'number' && Number.isFinite(ch.start) ? Math.max(0, Math.floor(ch.start)) : NaN;
      return title && Number.isFinite(start) ? [{title, start}] : [];
    });
  } else {
    throw new Error('Connect a Gemini API key or enable Chrome Built-in AI to generate chapters.');
  }

  const deduped = new Map<number, Chapter>();
  for (const item of rawChapters) {
    if (!deduped.has(item.start)) deduped.set(item.start, item);
  }
  const sorted = [...deduped.values()].sort((a, b) => a.start - b.start);
  if (sorted.length < 2) return [];
  if (sorted[0].start > 0) sorted.unshift({start: 0, title: 'Intro'});
  return sorted.map((item, idx) => ({...item, end: sorted[idx + 1]?.start ?? Infinity}));
}

export type {TextTransformAction, TranslationTargetCode};
