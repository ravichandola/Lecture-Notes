import {daysBetween} from './days.ts';
import type {Outcome, StreakState} from './types.ts';

/**
 * Interim streak rule (Phase 1, step 2): any accepted study event counts the day, as in v1.
 * Step 3 replaces this with the daily goal, freezes and repair.
 */
export function countActiveDay(streak: StreakState, today: string): {streak: StreakState; outcomes: Outcome[]} {
  if (streak.lastGoalDay === today) return {streak, outcomes: []};
  const gap = streak.lastGoalDay ? daysBetween(streak.lastGoalDay, today) : Infinity;
  const current = gap === 1 ? streak.current + 1 : 1;
  return {
    streak: {...streak, current, best: Math.max(streak.best, current), lastGoalDay: today},
    outcomes: [{kind: 'streak-up', current}],
  };
}
