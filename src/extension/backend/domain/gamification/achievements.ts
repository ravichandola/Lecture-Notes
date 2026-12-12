import type {ProgressState, StudyEvent} from './types.ts';
import {rankIndex} from './ranks.ts';

interface AchievementRule {
  earned: (state: ProgressState, event: StudyEvent) => boolean;
}

/**
 * Data-driven achievements: when each is earned. Their words live in `ui/fx/outcome-copy.ts`, so a theme can
 * rename them. Ids are stored, so never rename an id.
 */
export const ACHIEVEMENTS = {
  'first-finish': {earned: s => s.counters.lectures >= 1},
  'streak-3': {earned: s => s.streak.current >= 3},
  'streak-7': {earned: s => s.streak.current >= 7},
  'notes-50': {earned: s => s.counters.notes >= 50},
  'quiz-ace': {earned: (_, e) => e.type === 'quiz' && e.total >= 5 && e.correct === e.total},
  'cards-100': {earned: s => s.counters.cards >= 100},
  'lectures-5': {earned: s => s.counters.lectures >= 5},
  'deep-memory': {earned: s => s.counters.deepCards >= 1},
  'weak-slayer': {earned: s => s.counters.weakResolved >= 10},
  'streak-30': {earned: s => s.streak.current >= 30},
  'saved-by-freeze': {earned: s => s.counters.freezeSaves >= 1},
  comeback: {earned: s => s.counters.repairs >= 1},
  'perfect-day': {earned: s => s.counters.perfectDays >= 1},
  'rank-scholar': {earned: s => rankIndex(s.mastery) >= 3},
} satisfies Record<string, AchievementRule>;

export type AchievementId = keyof typeof ACHIEVEMENTS;
export const ACHIEVEMENT_IDS = Object.keys(ACHIEVEMENTS) as AchievementId[];

/** Achievements newly earned by this event (not already unlocked). */
export function newlyEarned(state: ProgressState, event: StudyEvent): AchievementId[] {
  return ACHIEVEMENT_IDS.filter(
    id => !state.achievements[id] && (ACHIEVEMENTS[id] as AchievementRule).earned(state, event),
  );
}
