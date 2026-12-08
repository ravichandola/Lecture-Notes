import type {ProgressState, StudyEvent} from './types.ts';
import {rankIndex} from './ranks.ts';

interface AchievementRule {
  title: string;
  detail: string;
  earned: (state: ProgressState, event: StudyEvent) => boolean;
}

/**
 * Data-driven achievements. Titles and details are the default English copy; Phase 3 theme packs may rename
 * them. Ids are stored, so never rename an id.
 */
export const ACHIEVEMENTS = {
  'first-finish': {title: 'First finish', detail: 'Watched a lecture to the end', earned: s => s.counters.lectures >= 1},
  'streak-3': {title: 'Three-day rhythm', detail: 'Met your daily goal three days in a row', earned: s => s.streak.current >= 3},
  'streak-7': {title: 'Week of focus', detail: 'Met your daily goal seven days in a row', earned: s => s.streak.current >= 7},
  'notes-50': {title: 'Note keeper', detail: 'Created 50 note sections', earned: s => s.counters.notes >= 50},
  'quiz-ace': {title: 'Quiz ace', detail: 'Scored 100% on a quiz of 5+ questions',
    earned: (_, e) => e.type === 'quiz' && e.total >= 5 && e.correct === e.total},
  'cards-100': {title: 'Card shark', detail: 'Reviewed 100 flashcards', earned: s => s.counters.cards >= 100},
  'lectures-5': {title: 'Five lectures down', detail: 'Finished five lectures', earned: s => s.counters.lectures >= 5},
  'deep-memory': {title: 'Deep memory', detail: 'A card reached the 16-day box', earned: s => s.counters.deepCards >= 1},
  'weak-slayer': {title: 'Weak-spot slayer', detail: 'Fixed 10 weak topics by recall', earned: s => s.counters.weakResolved >= 10},
  'streak-30': {title: 'Month of memory', detail: 'Met your daily goal 30 days in a row', earned: s => s.streak.current >= 30},
  'saved-by-freeze': {title: 'Saved by a freeze', detail: 'A streak freeze covered a missed day', earned: s => s.counters.freezeSaves >= 1},
  'comeback': {title: 'Comeback', detail: 'Repaired a broken streak', earned: s => s.counters.repairs >= 1},
  'perfect-day': {title: 'Perfect day', detail: 'Finished all three daily quests', earned: s => s.counters.perfectDays >= 1},
  'rank-scholar': {title: 'Scholar', detail: 'Reached the Scholar rank', earned: s => rankIndex(s.mastery) >= 3},
} satisfies Record<string, AchievementRule>;

export type AchievementId = keyof typeof ACHIEVEMENTS;
export const ACHIEVEMENT_IDS = Object.keys(ACHIEVEMENTS) as AchievementId[];

/** Achievements newly earned by this event (not already unlocked). */
export function newlyEarned(state: ProgressState, event: StudyEvent): AchievementId[] {
  return ACHIEVEMENT_IDS.filter(id => !state.achievements[id] && (ACHIEVEMENTS[id] as AchievementRule).earned(state, event));
}
