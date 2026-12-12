/**
 * Public API of the gamification engine. Pure logic only (no chrome.*, no DOM), so it runs in node tests.
 * Persistence and presentation live in src/extension/ui/common/fx/xp-store.ts and the badge UI.
 * Design: docs/plans/gamification-phase-1-core-engine.md
 */
export {ACHIEVEMENTS, ACHIEVEMENT_IDS} from './achievements.ts';
export type {AchievementId} from './achievements.ts';
export {award} from './award.ts';
export {boxOf, isNewCard, masteryFor, transition} from './boxes.ts';
export {dayKey} from './days.ts';
export {eventKey, quizKey} from './keys.ts';
export {levelFor, levelProgress, levelStart} from './levels.ts';
export {PROGRESS_VERSION, migrateV1, normalizeProgress, storedVersion} from './migrate.ts';
export {needsPlanning, planDay, planQuests} from './quests.ts';
export {RANKS, rankFor, rankProgress} from './ranks.ts';
export {backfillMastery, emptyReviewLoad, summarizeRevisions} from './review-load.ts';
export type {RankId} from './ranks.ts';
export * as rules from './rules.ts';
export {currentStreak, emptyDay, emptyProgress} from './state.ts';
export {goalProgress, isGoalMet} from './streak.ts';
export {todayStatus} from './today.ts';
export type {TodayStatus} from './today.ts';
export type * from './types.ts';
