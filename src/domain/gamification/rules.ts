/**
 * Every tunable number of the gamification engine. XP rewards effort; mastery rewards only successful recall,
 * so a learner who reviews out-ranks one who only watches.
 */
import type {Rating} from '../review-schedule.ts';

export const XP = {
  milestone: 5,          // 25 / 50 / 75 %
  finish: 20,            // 100 %
  notes: 2,              // one note section
  quizBase: 10,
  quizPerRatio: 30,      // + 30 × correct / total
  card: {again: 1, hard: 3, good: 5, easy: 5} satisfies Record<Rating, number>,
  weakResolved: 20,
} as const;

/** Card XP earned per day is capped so grinding cards cannot dominate. */
export const CARD_XP_PER_DAY = 150;

/** Mastery for a Good/Easy review, by the box the card lands in (index 0 = new, never earned). */
export const MASTERY_BY_BOX = [0, 1, 2, 4, 6, 10] as const;
export const MASTERY_PER_QUIZ_CORRECT = 3;
export const MASTERY_WEAK_RESOLVED = 15;

export const MAX_SEEN = 3000;
export const MAX_DAYS = 60;
