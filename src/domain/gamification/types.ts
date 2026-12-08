import type {CardSchedule, Rating} from '../review-schedule.ts';
import type {AchievementId} from './achievements.ts';
import type {RankId} from './ranks.ts';

/** The card's schedule before the review, enough to compute its Leitner box move. */
export type PreviousCard = Pick<CardSchedule, 'intervalDays' | 'reps' | 'lastReviewedAt'>;

export type StudyEvent =
  | {type: 'milestone'; videoId: string; milestone: number}
  | {type: 'notes'; videoId: string; language: string; sectionId: number}
  | {type: 'quiz'; videoId: string; language: string; key: string; correct: number; total: number}
  | {type: 'card'; cardId: string; rating: Rating; previous: PreviousCard | null}
  /** A weak topic resolved by recall (never by the manual "Mastered" button). */
  | {type: 'weak-resolved'; videoId: string; language: string; topicKey: string; missedAt: number}
  /** v1 event, still sent by a page built before v2. Treated as a Good review of a new card. */
  | {type: 'flashcard'; cardId: string};

export interface DayLog {
  /** Local calendar day, YYYY-MM-DD; '' before the first event. */
  day: string;
  /** Card XP earned today, for the daily cap. */
  cardXp: number;
  /** Unique cards rated today. */
  reviews: number;
  /** First-ever reviews today. */
  newCards: number;
  /** Good/Easy ratings today. */
  recalls: number;
  quizzes: number;
  milestones: number;
  notes: number;
  weakResolved: number;
  masteryGained: number;
  /** Due cards when the day was planned (set by quest planning). */
  dueAtStart: number;
  goalMet: boolean;
}

export type DaySummary = Pick<DayLog, 'day' | 'reviews' | 'recalls' | 'masteryGained' | 'goalMet'>;

export type QuestSlot = 'recall' | 'fix' | 'learn';
export type QuestKind = 'review-due' | 'review-any' | 'watch' | 'resolve-weak' | 'quiz' | 'new-cards' | 'notes';

export interface Quest {
  id: QuestSlot;
  kind: QuestKind;
  target: number;
  progress: number;
  doneAt: number | null;
}

export interface StreakState {
  current: number;
  best: number;
  /** Last local day the daily goal was met. */
  lastGoalDay: string | null;
  freezes: number;
  /** A streak lost on `day`, kept so it can be repaired. */
  broken: {value: number; day: string} | null;
}

export interface Counters {
  lectures: number;
  notes: number;
  quizzes: number;
  cards: number;
  /** Good/Easy ratings. */
  recalls: number;
  weakResolved: number;
  /** Cards that reached box 5. */
  deepCards: number;
  questsDone: number;
  perfectDays: number;
  repairs: number;
  /** Streaks kept alive by a freeze. */
  freezeSaves: number;
}

export interface ProgressState {
  version: 2;
  xp: number;
  mastery: number;
  /** Mastery was seeded once from the existing Leitner boxes. */
  backfilled: boolean;
  streak: StreakState;
  counters: Counters;
  today: DayLog;
  quests: {day: string; items: Quest[]; chestClaimed: boolean};
  /** Last MAX_DAYS day summaries, oldest first. */
  days: DaySummary[];
  achievements: Partial<Record<AchievementId, number>>;
  /** Recent dedupe keys (bounded). */
  seen: string[];
}

/** What happened, in theme-neutral terms. The UI decides how each outcome is named and shown. */
export type Outcome =
  | {kind: 'xp'; amount: number}
  | {kind: 'mastery'; amount: number}
  | {kind: 'level-up'; level: number}
  | {kind: 'rank-up'; rank: RankId}
  | {kind: 'goal-met'}
  | {kind: 'streak-up'; current: number}
  | {kind: 'streak-saved'; freezesUsed: number}
  | {kind: 'streak-broken'; lost: number}
  | {kind: 'streak-repaired'; current: number}
  | {kind: 'freeze-earned'; freezes: number}
  | {kind: 'quest-complete'; quest: QuestSlot}
  | {kind: 'chest'; amount: number}
  | {kind: 'achievement'; id: AchievementId};

export interface AwardResult {
  state: ProgressState;
  outcomes: Outcome[];
}
