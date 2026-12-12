import {wasReviewedToday} from '../review-schedule.ts';
import {boxOf} from './boxes.ts';
import {MASTERY_BY_BOX} from './rules.ts';
import type {LecturePointer, ReviewLoad, RevisionSource} from './types.ts';

export function emptyReviewLoad(): ReviewLoad {
  return {
    dueCards: 0,
    reviewedCards: 0,
    openWeakTopics: 0,
    lectures: 0,
    boxCounts: [0, 0, 0, 0, 0],
    mostDue: null,
    mostWeak: null,
  };
}

/**
 * The learner's review load across every lecture and language, from stored `revision:{lang}` records.
 * Only cards reviewed at least once have a stored state, so new cards are not counted as due.
 */
export function summarizeRevisions(sources: readonly RevisionSource[], lectures: number, now = Date.now()): ReviewLoad {
  const load = {...emptyReviewLoad(), lectures, boxCounts: [0, 0, 0, 0, 0] as ReviewLoad['boxCounts']};
  for (const {videoId, language, revision} of sources) {
    let due = 0;
    let weak = 0;
    for (const state of Object.values(revision.cards ?? {})) {
      if (!state || !(state.lastReviewedAt > 0)) continue;
      load.reviewedCards++;
      if ((state.dueAt ?? 0) <= now && !wasReviewedToday(state, now)) due++;
      const box = boxOf(state.intervalDays ?? 0);
      if (box > 0) load.boxCounts[box - 1]++;
    }
    for (const topic of Object.values(revision.weakTopics ?? {})) {
      if (topic && !topic.resolved && (topic.quizMisses ?? 0) + (topic.reviewMisses ?? 0) > 0) weak++;
    }
    load.dueCards += due;
    load.openWeakTopics += weak;
    load.mostDue = most(load.mostDue, videoId, language, due);
    load.mostWeak = most(load.mostWeak, videoId, language, weak);
  }
  return load;
}

/** Keeps the larger pointer; the first one found wins a tie, so the result does not depend on luck. */
function most(best: LecturePointer | null, videoId: string, language: string, count: number): LecturePointer | null {
  return count > 0 && count > (best?.count ?? 0) ? {videoId, language, count} : best;
}

/** Mastery a learner already holds in their Leitner boxes, used once to seed v2 progress. */
export function backfillMastery(load: ReviewLoad) {
  return load.boxCounts.reduce((sum, count, i) => sum + count * MASTERY_BY_BOX[i + 1], 0);
}
