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

/** Daily goal: any one of these. Watching alone keeps the streak only for a learner with no cards yet. */
export const GOAL_REVIEWS = 10;
export const GOAL_QUIZZES = 1;

/** A freeze is earned every FREEZE_EVERY streak days and covers one missed day. */
export const FREEZE_EVERY = 7;
export const MAX_FREEZES = 2;

/** A lost streak of at least REPAIR_MIN_STREAK days can be restored with REPAIR_REVIEWS reviews, on the day the
 * break is found or within REPAIR_WINDOW_DAYS after it. */
export const REPAIR_REVIEWS = 20;
export const REPAIR_MIN_STREAK = 3;
export const REPAIR_WINDOW_DAYS = 1;

/** Daily quests. */
export const QUEST = {
  dueMin: 3,            // at least this many due cards → "clear due cards"
  dueMax: 30,           // target cap for "clear due cards"
  reviewAny: 10,
  newCards: 5,
  notes: 5,
  quizPassRatio: 0.6,
  xp: 15,               // per completed quest
  chestXp: 30,          // all three done
} as const;
