/**
 * Puts AI-written questions on review cards. Note cards (terms, concepts, diagram steps) get their template
 * question replaced; quiz cards keep theirs. Card ids and review state never change, only the text shown.
 * Questions are cached, so only cards never seen before cost a model call; on any failure the template stays.
 */
import {contentSignature} from '../../../backend/domain/recall-grade.ts';
import type {QuestionSource} from '../../../backend/domain/recall-grade.ts';
import {hasStudyAi, writeReviewQuestions} from '../../../backend/platform/ai/client.ts';
import {cardQuestionKey, loadCardQuestions, saveCardQuestions} from '../../../backend/database/card-questions.ts';
import type {CachedQuestion} from '../../../backend/database/card-questions.ts';
import type {Flashcard} from '../../../backend/study/revision.ts';

/** Cards per model request. */
const BATCH = 12;
/** Requests at the same time. */
const PARALLEL = 3;
/** The whole rewrite gives up after this long and keeps the templates it has not replaced. */
export const QUESTION_TIMEOUT_MS = 15000;

const REWRITABLE = new Set(['term', 'concept', 'diagram']);

/** The question shown is AI-written: keeps the template for the answer check and for tests. */
export type AiQuestionCard<C extends Flashcard> = C & {templateFront?: string; aiQuestion?: boolean};

function signature(card: Flashcard) {
  return contentSignature(card.front, card.back, card.topic);
}

function apply<C extends Flashcard>(card: C, cached: CachedQuestion | undefined): AiQuestionCard<C> {
  if (!cached || cached.sig !== signature(card)) return card;
  return {...card, front: cached.question, templateFront: card.front, aiQuestion: true};
}

/**
 * The cards with AI-written questions: cached ones at once, the rest written now (by language, in parallel
 * batches) within `QUESTION_TIMEOUT_MS`. `onProgress` reports cards written so far out of those needing it.
 */
export async function withAiQuestions<C extends Flashcard>(
  cards: readonly C[],
  fallbackLanguage = 'english',
  {signal, onProgress}: {signal?: AbortSignal; onProgress?: (done: number, total: number) => void} = {},
): Promise<AiQuestionCard<C>[]> {
  const cache = await loadCardQuestions();
  const keyOf = (card: C) => cardQuestionKey(card.videoId ?? '', card.language ?? fallbackLanguage, card.id);
  const missing = cards.filter(card => REWRITABLE.has(card.sourceType) && cache[keyOf(card)]?.sig !== signature(card));
  if (missing.length && (await hasStudyAi().catch(() => false))) {
    const controller = new AbortController();
    const abort = () => controller.abort();
    signal?.addEventListener('abort', abort);
    const timer = setTimeout(abort, QUESTION_TIMEOUT_MS);
    const written: Record<string, CachedQuestion> = {};
    let done = 0;
    onProgress?.(0, missing.length);
    const byLanguage = new Map<string, C[]>();
    for (const card of missing) {
      const language = card.language ?? fallbackLanguage;
      byLanguage.set(language, [...(byLanguage.get(language) ?? []), card]);
    }
    const jobs: {language: string; batch: C[]}[] = [];
    for (const [language, list] of byLanguage) {
      for (let i = 0; i < list.length; i += BATCH) jobs.push({language, batch: list.slice(i, i + BATCH)});
    }
    let next = 0;
    const worker = async () => {
      while (next < jobs.length && !controller.signal.aborted) {
        const {language, batch} = jobs[next++];
        const sources: QuestionSource[] = batch.map((card, id) => ({
          id,
          kind: card.sourceType,
          topic: card.topic,
          chapter: card.chapter,
          current: card.front,
          answer: card.back,
        }));
        try {
          const questions = await writeReviewQuestions(language, sources, controller.signal);
          for (const [id, question] of questions) {
            const card = batch[id];
            const entry = {sig: signature(card), question, at: Date.now()};
            written[keyOf(card)] = entry;
            cache[keyOf(card)] = entry;
          }
        } catch {
          // This batch keeps its template questions.
        }
        done += batch.length;
        onProgress?.(Math.min(done, missing.length), missing.length);
      }
    };
    try {
      await Promise.race([
        Promise.all(Array.from({length: Math.min(PARALLEL, jobs.length)}, worker)),
        new Promise(resolve => controller.signal.addEventListener('abort', resolve, {once: true})),
      ]);
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      void saveCardQuestions(written);
    }
  }
  return cards.map(card => (REWRITABLE.has(card.sourceType) ? apply(card, cache[keyOf(card)]) : card));
}
