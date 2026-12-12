import {BOX_DAYS, scheduleCard} from '../review-schedule.ts';
import type {Rating} from '../review-schedule.ts';
import {MASTERY_BY_BOX} from './rules.ts';
import type {PreviousCard} from './types.ts';

/** Leitner box 1–5 for a review interval; 0 for a card never reviewed. Same mapping as scheduleCard(). */
export function boxOf(intervalDays: number) {
  return BOX_DAYS.filter(days => days <= intervalDays).length;
}

/** Box before and after a rating. Uses scheduleCard() itself so there is one source of truth for moves. */
export function transition(previous: PreviousCard | null, rating: Rating) {
  const from = previous ? boxOf(previous.intervalDays) : 0;
  const to = boxOf(scheduleCard(previous ?? undefined, rating, 0).intervalDays);
  return {from, to};
}

/** Mastery is earned only by recall: Good or Easy. Holding a card in box 5 keeps earning the box-5 value. */
export function masteryFor(rating: Rating, to: number) {
  return rating === 'good' || rating === 'easy' ? (MASTERY_BY_BOX[to] ?? 0) : 0;
}

export function isNewCard(previous: PreviousCard | null) {
  return !previous || !previous.lastReviewedAt;
}
