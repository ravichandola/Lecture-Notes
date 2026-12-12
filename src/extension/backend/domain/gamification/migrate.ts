/**
 * Decoding of stored progress. Storage is user-controlled JSON, so every field is checked and anything unreadable
 * falls back to its default. v1 (`notestreamProgress`) is migrated to v2 once; its XP, streak, counters,
 * achievements and dedupe keys are kept.
 */
import {ACHIEVEMENT_IDS} from './achievements.ts';
import type {AchievementId} from './achievements.ts';
import {isDayKey} from './days.ts';
import {MAX_DAYS, MAX_FREEZES, MAX_SEEN} from './rules.ts';
import {emptyDay, emptyProgress} from './state.ts';
import type {Counters, DayLog, DaySummary, ProgressState, Quest, QuestKind, QuestSlot} from './types.ts';

export const PROGRESS_VERSION = 2;

type Raw = Record<string, unknown>;
const record = (value: unknown): Raw | undefined =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Raw) : undefined;
const num = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : 0);
const day = (value: unknown) => (isDayKey(value) ? value : null);
const list = (value: unknown) => (Array.isArray(value) ? value : []);

const QUEST_SLOTS: readonly QuestSlot[] = ['recall', 'fix', 'learn'];
const QUEST_KINDS: readonly QuestKind[] = [
  'review-due',
  'review-any',
  'watch',
  'resolve-weak',
  'quiz',
  'new-cards',
  'notes',
];

/** The `version` a stored value claims, or 0 when it has none. Used to refuse overwriting newer data. */
export function storedVersion(value: unknown) {
  return num(record(value)?.version);
}

function achievements(value: unknown) {
  const raw = record(value);
  const out: Partial<Record<AchievementId, number>> = {};
  for (const id of ACHIEVEMENT_IDS) if (typeof raw?.[id] === 'number') out[id] = raw[id] as number;
  return out;
}

function seen(value: unknown) {
  return list(value)
    .filter((key): key is string => typeof key === 'string')
    .slice(-MAX_SEEN);
}

function counters(value: unknown): Counters {
  const raw = record(value);
  const base = emptyProgress().counters;
  return Object.fromEntries(Object.keys(base).map(name => [name, num(raw?.[name])])) as unknown as Counters;
}

function dayLog(value: unknown): DayLog {
  const raw = record(value);
  const log = emptyDay(day(raw?.day) ?? '');
  for (const name of Object.keys(log) as (keyof DayLog)[]) {
    if (name === 'day') continue;
    if (name === 'goalMet') log.goalMet = raw?.goalMet === true;
    else log[name] = num(raw?.[name]);
  }
  return log;
}

function summaries(value: unknown): DaySummary[] {
  return list(value)
    .flatMap(item => {
      const raw = record(item);
      const key = day(raw?.day);
      return key
        ? [
            {
              day: key,
              reviews: num(raw?.reviews),
              recalls: num(raw?.recalls),
              masteryGained: num(raw?.masteryGained),
              goalMet: raw?.goalMet === true,
            },
          ]
        : [];
    })
    .slice(-MAX_DAYS);
}

function quests(value: unknown): ProgressState['quests'] {
  const raw = record(value);
  const items = list(raw?.items).flatMap((item): Quest[] => {
    const q = record(item);
    if (!QUEST_SLOTS.includes(q?.id as QuestSlot) || !QUEST_KINDS.includes(q?.kind as QuestKind)) return [];
    return [
      {
        id: q!.id as QuestSlot,
        kind: q!.kind as QuestKind,
        target: Math.max(1, num(q!.target)),
        progress: num(q!.progress),
        doneAt: typeof q!.doneAt === 'number' ? q!.doneAt : null,
      },
    ];
  });
  return {day: day(raw?.day) ?? '', items, chestClaimed: raw?.chestClaimed === true, planned: raw?.planned === true};
}

function fromV2(raw: Raw): ProgressState {
  const streak = record(raw.streak);
  const broken = record(streak?.broken);
  const brokenDay = day(broken?.day);
  return {
    version: 2,
    xp: num(raw.xp),
    mastery: num(raw.mastery),
    backfilled: raw.backfilled === true,
    streak: {
      current: num(streak?.current),
      best: num(streak?.best),
      lastGoalDay: day(streak?.lastGoalDay),
      freezes: Math.min(MAX_FREEZES, num(streak?.freezes)),
      broken: brokenDay ? {value: num(broken?.value), day: brokenDay} : null,
    },
    counters: counters(raw.counters),
    today: dayLog(raw.today),
    quests: quests(raw.quests),
    days: summaries(raw.days),
    achievements: achievements(raw.achievements),
    seen: seen(raw.seen),
  };
}

/** v1 → v2. Yesterday's v1 activity counts as a met goal, so nobody loses a streak in the upgrade. */
export function migrateV1(value: unknown): ProgressState {
  const raw = record(value);
  const state = emptyProgress();
  if (raw?.version !== 1) return state;
  const v1Counters = record(raw.counters);
  const cardsToday = record(raw.cardsToday);
  const v1Day = day(cardsToday?.day);
  return {
    ...state,
    xp: num(raw.xp),
    streak: {...state.streak, current: num(raw.streak), best: num(raw.best), lastGoalDay: day(raw.lastDay)},
    counters: {
      ...state.counters,
      lectures: num(v1Counters?.lectures),
      notes: num(v1Counters?.notes),
      quizzes: num(v1Counters?.quizzes),
      cards: num(v1Counters?.cards),
    },
    // v1 card XP used a 60/day cap; carrying it over keeps today's cap honest.
    today: v1Day ? {...emptyDay(v1Day), cardXp: num(cardsToday?.xp)} : state.today,
    achievements: achievements(raw.achievements),
    seen: seen(raw.seen),
  };
}

/** Decodes a stored v2 value; anything else (missing, junk, another version) gives an empty state. */
export function normalizeProgress(value: unknown): ProgressState {
  const raw = record(value);
  return raw?.version === PROGRESS_VERSION ? fromV2(raw) : emptyProgress();
}
