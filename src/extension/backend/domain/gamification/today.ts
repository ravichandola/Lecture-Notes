/**
 * What the learner should see right now: today's goal, quests, streak and repair offer, read from stored
 * progress. Pure and wording-free; the UI turns it into words. Stored progress may still describe an earlier
 * day (nothing has been recorded today yet), so everything here is computed for `now`, never trusted as is.
 */
import {dayKey, daysBetween} from './days.ts';
import {levelProgress} from './levels.ts';
import {rankProgress} from './ranks.ts';
import {REPAIR_REVIEWS, REPAIR_WINDOW_DAYS} from './rules.ts';
import {emptyDay} from './state.ts';
import {goalProgress} from './streak.ts';
import type {ProgressState, Quest} from './types.ts';

export interface TodayStatus {
  level: ReturnType<typeof levelProgress>;
  rank: ReturnType<typeof rankProgress>;
  goal: ReturnType<typeof goalProgress>;
  /** Today's quests; empty until the day is planned. */
  quests: Quest[];
  questsDone: number;
  chestClaimed: boolean;
  streak: {
    /** The streak as it stands if today's goal is met (0 when it is already lost). */
    current: number;
    best: number;
    freezes: number;
    /** A live streak that ends unless today's goal is met. */
    atRisk: boolean;
    /** Missed days that freezes will cover when today's goal is met. */
    frozenDays: number;
  };
  /** A broken streak that reviews today can still restore. */
  repair: {lost: number; remaining: number} | null;
}

export function todayStatus(state: ProgressState, now = new Date()): TodayStatus {
  const today = dayKey(now);
  const log = state.today.day === today ? state.today : emptyDay(today);
  const quests = state.quests.day === today ? state.quests.items : [];
  const {streak} = state;
  const gap = streak.lastGoalDay ? daysBetween(streak.lastGoalDay, today) : Infinity;
  const missed = gap - 1;
  const alive = gap <= 1 || missed <= streak.freezes;
  const broken = streak.broken;
  const repairOpen = broken !== null && daysBetween(broken.day, today) <= REPAIR_WINDOW_DAYS;
  return {
    level: levelProgress(state.xp),
    rank: rankProgress(state.mastery),
    goal: goalProgress(log),
    quests,
    questsDone: quests.filter(q => q.doneAt !== null).length,
    chestClaimed: state.quests.day === today && state.quests.chestClaimed,
    streak: {
      current: alive ? streak.current : 0,
      best: streak.best,
      freezes: streak.freezes,
      atRisk: alive && gap >= 1 && streak.current > 0,
      frozenDays: alive && gap > 1 ? missed : 0,
    },
    repair: repairOpen ? {lost: broken.value, remaining: Math.max(0, REPAIR_REVIEWS - log.reviews)} : null,
  };
}
