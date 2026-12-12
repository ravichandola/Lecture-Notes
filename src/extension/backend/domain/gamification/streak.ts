/**
 * Daily goal and streak v2. The streak counts days the goal was met (real recall), not days the app was opened.
 * Nothing runs on a missed day, so freezes and breaks are settled lazily, the next time the goal is met.
 */
import {daysBetween} from './days.ts';
import {
  FREEZE_EVERY,
  GOAL_QUIZZES,
  GOAL_REVIEWS,
  MAX_FREEZES,
  REPAIR_MIN_STREAK,
  REPAIR_REVIEWS,
  REPAIR_WINDOW_DAYS,
} from './rules.ts';
import type {Counters, DayLog, Outcome, StreakState} from './types.ts';

/**
 * The goal is met by 10 reviews, by clearing every card due at the start of the day, or by a graded quiz.
 * A learner with no cards at all (none rated here, none stored) has nothing to recall yet, so any study counts
 * until their first card.
 */
export function isGoalMet(log: DayLog, counters: Counters) {
  if (log.reviews >= GOAL_REVIEWS) return true;
  if (log.dueAtStart >= 1 && log.reviews >= log.dueAtStart) return true;
  if (log.quizzes >= GOAL_QUIZZES) return true;
  const studied = log.reviews + log.quizzes + log.milestones + log.notes + log.weakResolved > 0;
  return counters.cards === 0 && log.knownCards === 0 && studied;
}

/** Reviews still needed today for the goal, for the UI ("6 more cards"). */
export function goalProgress(log: DayLog) {
  const target = log.dueAtStart >= 1 ? Math.min(GOAL_REVIEWS, log.dueAtStart) : GOAL_REVIEWS;
  return {met: log.goalMet, reviews: log.reviews, target, remaining: Math.max(0, target - log.reviews)};
}

/** One freeze for every FREEZE_EVERY-day boundary crossed, up to the cap. */
function earnFreezes(streak: StreakState, before: number, outcomes: Outcome[]): StreakState {
  const crossed = Math.floor(streak.current / FREEZE_EVERY) - Math.floor(before / FREEZE_EVERY);
  const freezes = Math.min(MAX_FREEZES, streak.freezes + Math.max(0, crossed));
  if (freezes === streak.freezes) return streak;
  outcomes.push({kind: 'freeze-earned', freezes});
  return {...streak, freezes};
}

/** Settles the streak on the first moment today's goal is met. */
export function applyGoalMet(previous: StreakState, today: string): {streak: StreakState; outcomes: Outcome[]} {
  if (previous.lastGoalDay === today) return {streak: previous, outcomes: []};
  const outcomes: Outcome[] = [];
  let streak: StreakState = {...previous, lastGoalDay: today};
  const gap = previous.lastGoalDay ? daysBetween(previous.lastGoalDay, today) : Infinity;
  const missed = gap - 1;

  if (gap === 1) {
    streak.current = previous.current + 1;
  } else if (Number.isFinite(gap) && missed >= 1 && previous.current > 0 && previous.freezes >= missed) {
    streak.current = previous.current + 1;
    streak.freezes = previous.freezes - missed;
    outcomes.push({kind: 'streak-saved', freezesUsed: missed});
  } else {
    if (previous.current > 0 && Number.isFinite(gap)) {
      outcomes.push({kind: 'streak-broken', lost: previous.current});
      if (previous.current >= REPAIR_MIN_STREAK) streak.broken = {value: previous.current, day: today};
    }
    streak.current = 1;
  }
  outcomes.push({kind: 'streak-up', current: streak.current});
  streak = earnFreezes(streak, streak.current - 1, outcomes);
  streak.best = Math.max(streak.best, streak.current);
  return {streak, outcomes};
}

/**
 * A broken streak is restored by REPAIR_REVIEWS reviews inside the window. An expired offer is dropped, so the
 * badge stops showing it. A repair restores days, never freezes: those days already had their chance to earn one,
 * and granting them again would make "break, then repair" a way to farm freezes.
 */
export function applyRepair(
  previous: StreakState,
  log: DayLog,
  today: string,
): {streak: StreakState; outcomes: Outcome[]; repaired: boolean} {
  const broken = previous.broken;
  if (!broken) return {streak: previous, outcomes: [], repaired: false};
  if (daysBetween(broken.day, today) > REPAIR_WINDOW_DAYS)
    return {streak: {...previous, broken: null}, outcomes: [], repaired: false};
  if (log.reviews < REPAIR_REVIEWS || previous.lastGoalDay !== today)
    return {streak: previous, outcomes: [], repaired: false};
  const current = broken.value + previous.current;
  const streak: StreakState = {...previous, current, broken: null, best: Math.max(previous.best, current)};
  return {streak, outcomes: [{kind: 'streak-repaired', current}], repaired: true};
}
