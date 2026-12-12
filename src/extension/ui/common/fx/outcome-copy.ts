/**
 * Words for the engine's theme-neutral outcomes. The engine only knows ids (ranks, achievements, quest slots);
 * this file gives them default English copy and decides which outcomes deserve a toast. Phase 3 theme packs
 * pass their own `OutcomeCopy` (Seed → Forest, Bronze → Platinum, …). Pure: no DOM, so it is unit-tested.
 */
import type {
  AchievementId,
  Outcome,
  Quest,
  QuestKind,
  QuestSlot,
  RankId,
  TodayStatus,
} from '../../../backend/domain/gamification/index.ts';

export interface OutcomeCopy {
  ranks: Record<RankId, string>;
  achievements: Record<AchievementId, {title: string; detail: string}>;
  quests: Record<QuestSlot, string>;
  /** What to do for each quest kind, given its target. */
  questTasks: Record<QuestKind, (target: number) => string>;
}

export const DEFAULT_COPY: OutcomeCopy = {
  ranks: {r0: 'Novice', r1: 'Learner', r2: 'Retainer', r3: 'Scholar', r4: 'Expert', r5: 'Master', r6: 'Grandmaster'},
  achievements: {
    'first-finish': {title: 'First finish', detail: 'Watched a lecture to the end'},
    'streak-3': {title: 'Three-day rhythm', detail: 'Met your daily goal three days in a row'},
    'streak-7': {title: 'Week of focus', detail: 'Met your daily goal seven days in a row'},
    'notes-50': {title: 'Note keeper', detail: 'Created 50 note sections'},
    'quiz-ace': {title: 'Quiz ace', detail: 'Scored 100% on a quiz of 5+ questions'},
    'cards-100': {title: 'Card shark', detail: 'Reviewed 100 flashcards'},
    'lectures-5': {title: 'Five lectures down', detail: 'Finished five lectures'},
    'deep-memory': {title: 'Deep memory', detail: 'A card reached the 16-day box'},
    'weak-slayer': {title: 'Weak-spot slayer', detail: 'Fixed 10 weak topics by recall'},
    'streak-30': {title: 'Month of memory', detail: 'Met your daily goal 30 days in a row'},
    'saved-by-freeze': {title: 'Saved by a freeze', detail: 'A streak freeze covered a missed day'},
    comeback: {title: 'Comeback', detail: 'Repaired a broken streak'},
    'perfect-day': {title: 'Perfect day', detail: 'Finished all three daily quests'},
    'rank-scholar': {title: 'Scholar', detail: 'Reached the Scholar rank'},
  },
  quests: {recall: 'Recall quest', fix: 'Fix quest', learn: 'Learn quest'},
  questTasks: {
    'review-due': n => `Review ${n} due ${n === 1 ? 'card' : 'cards'}`,
    'review-any': n => `Review ${n} ${n === 1 ? 'card' : 'cards'}`,
    watch: () => 'Watch part of a lecture',
    'resolve-weak': () => 'Fix a weak topic by recall',
    quiz: () => 'Pass a quiz',
    'new-cards': n => `Learn ${n} new ${n === 1 ? 'card' : 'cards'}`,
    notes: n => `Make notes for ${n} ${n === 1 ? 'section' : 'sections'}`,
  },
};

const plural = (n: number, one: string, many = one + 's') => n + ' ' + (n === 1 ? one : many);

/** One quest as a line of text, e.g. "Review 12 due cards". */
export function questText(quest: Quest, copy: OutcomeCopy = DEFAULT_COPY) {
  return copy.questTasks[quest.kind](quest.target);
}

/** Today's goal in words: what is left, or that it is done. */
export function goalText(goal: TodayStatus['goal']) {
  if (goal.met) return 'Daily goal met';
  if (goal.reviews === 0) return `Review ${goal.target} cards or pass a quiz`;
  return `Review ${plural(goal.remaining, 'more card')} or pass a quiz`;
}

/** The streak line for the badge card. */
export function streakText({streak}: TodayStatus) {
  if (!streak.current) return 'No streak yet. Meet today’s goal to start one.';
  if (streak.frozenDays)
    return `${plural(streak.current, 'day')} streak, kept by ${plural(streak.frozenDays, 'freeze')} once you meet today’s goal`;
  if (streak.atRisk) return `${plural(streak.current, 'day')} streak. Meet today’s goal to keep it`;
  return `${plural(streak.current, 'day')} streak`;
}

/** The repair offer, when a broken streak can still be restored today. */
export function repairText(repair: NonNullable<TodayStatus['repair']>) {
  return repair.remaining > 0
    ? `Review ${plural(repair.remaining, 'more card')} today to restore your ${repair.lost}-day streak`
    : `Your ${repair.lost}-day streak is being restored`;
}

export interface Toast {
  eyebrow: string;
  title: string;
}

/** At most this many toasts per study action, so a big moment is never buried under small ones. */
export const MAX_TOASTS = 2;

const days = (n: number) => plural(n, 'day');

/**
 * Picks the toasts for one study action, most important first: rank-up, level-up, chest, streak
 * repaired/saved, daily goal, achievements, quests. `xp` and `mastery` never toast (the badge shows them);
 * neither do `streak-broken` and `freeze-earned`, which the badge popover explains.
 */
export function toastsFor(outcomes: readonly Outcome[], copy: OutcomeCopy = DEFAULT_COPY, limit = MAX_TOASTS): Toast[] {
  const find = <K extends Outcome['kind']>(kind: K) =>
    outcomes.find((o): o is Extract<Outcome, {kind: K}> => o.kind === kind);
  const all = <K extends Outcome['kind']>(kind: K) =>
    outcomes.filter((o): o is Extract<Outcome, {kind: K}> => o.kind === kind);
  const streak = find('streak-up');
  const saved = find('streak-saved');
  const repaired = find('streak-repaired');
  const rank = find('rank-up');
  const level = find('level-up');
  const chest = find('chest');
  const toasts: (Toast | false | undefined)[] = [
    rank && {eyebrow: 'New rank', title: copy.ranks[rank.rank]},
    level && {eyebrow: 'Level up', title: 'You reached level ' + level.level},
    chest && {eyebrow: 'All quests done', title: 'Chest opened: +' + chest.amount + ' XP'},
    repaired && {eyebrow: 'Streak repaired', title: days(repaired.current) + ' and counting'},
    saved && {
      eyebrow: 'Streak saved',
      title: 'A freeze covered ' + (saved.freezesUsed === 1 ? 'a missed day' : saved.freezesUsed + ' missed days'),
    },
    // The saved toast already tells the streak story for this goal.
    !saved &&
      find('goal-met') && {
        eyebrow: 'Daily goal met',
        title: streak ? days(streak.current) + ' streak' : 'Nice work today',
      },
    ...all('achievement').map(a => ({eyebrow: 'Achievement unlocked', title: copy.achievements[a.id].title})),
    ...all('quest-complete').map(q => ({eyebrow: 'Quest complete', title: copy.quests[q.quest]})),
  ];
  return toasts.filter((t): t is Toast => Boolean(t)).slice(0, limit);
}
