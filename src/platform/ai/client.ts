import {DEFAULT_LANGUAGE} from '../../domain/languages.ts';
import type {AnswerSegment, AskTurn, InterviewQuestion, NoteReference, NoteTopic, QuizQuestion} from '../../domain/lecture.ts';
import type {CaptionRow} from '../../domain/timeline.ts';
import {askLecture, explainSlideWithGemini, generateNotes, generatePractice, transformTextWithGemini, translateTextWithGemini} from '../gemini.ts';
import {askLectureWithNano, generateNotesWithNano, generatePracticeWithNano} from '../chrome-ai/prompt.ts';
import {explainSlideWithNano} from '../chrome-ai/vision.ts';
import {expandNoteWithChrome, proofreadTextWithChrome, rewriteTextWithChrome} from '../chrome-ai/writing-tools.ts';
import {TRANSLATION_TARGETS, translateTextWithChrome} from '../chrome-ai/language.ts';
import type {TextTransformAction} from '../chrome-ai/writing-tools.ts';
import type {TranslationTargetCode} from '../chrome-ai/language.ts';
import {getAiRuntimeState} from './router.ts';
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
  if (engine === 'gemini' && key) {
    return generateNotes(key, rows, previousHeadings, signal, chapterTitle, language, hint);
  }
  if (engine === 'chrome') {
    return generateNotesWithNano(rows, previousHeadings, signal, chapterTitle, language, hint);
  }
  throw new Error('Connect a Gemini API key or enable Chrome Built-in AI in Settings.');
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

export type {TextTransformAction, TranslationTargetCode};
