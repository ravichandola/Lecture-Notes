import {daysBetween, dayKey} from './days.ts';
import {MAX_DAYS} from './rules.ts';
import type {DayLog, DaySummary, ProgressState} from './types.ts';

export function emptyDay(day = ''): DayLog {
  return {
    day,
    cardXp: 0,
    reviews: 0,
    newCards: 0,
    recalls: 0,
    quizzes: 0,
    milestones: 0,
    notes: 0,
    weakResolved: 0,
    masteryGained: 0,
    dueAtStart: 0,
    knownCards: 0,
    goalMet: false,
  };
}

export function emptyProgress(): ProgressState {
  return {
    version: 2,
    xp: 0,
    mastery: 0,
    backfilled: false,
    streak: {current: 0, best: 0, lastGoalDay: null, freezes: 0, broken: null},
    counters: {
      lectures: 0,
      notes: 0,
      quizzes: 0,
      cards: 0,
      recalls: 0,
      weakResolved: 0,
      deepCards: 0,
      questsDone: 0,
      perfectDays: 0,
      repairs: 0,
      freezeSaves: 0,
    },
    today: emptyDay(),
    quests: {day: '', items: [], chestClaimed: false, planned: false},
    days: [],
    achievements: {},
    seen: [],
  };
}

export function summarize(log: DayLog): DaySummary {
  return {
    day: log.day,
    reviews: log.reviews,
    recalls: log.recalls,
    masteryGained: log.masteryGained,
    goalMet: log.goalMet,
  };
}

/** Starts a new day log when the calendar day changed, archiving the previous one into `days`. */
export function rollDay(state: ProgressState, today: string): Pick<ProgressState, 'today' | 'days'> {
  if (state.today.day === today) return {today: {...state.today}, days: state.days};
  const days = state.today.day ? [...state.days, summarize(state.today)].slice(-MAX_DAYS) : state.days;
  return {today: emptyDay(today), days};
}

/** Streak shown today: a streak broken by a missed day reads as 0 until the goal is met again. */
export function currentStreak(state: ProgressState, now = new Date()) {
  const last = state.streak.lastGoalDay;
  if (!last) return 0;
  return daysBetween(last, dayKey(now)) <= 1 ? state.streak.current : 0;
}
