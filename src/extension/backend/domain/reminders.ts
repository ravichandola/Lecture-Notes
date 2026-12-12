/**
 * Reminders: the due-count badge on the toolbar icon (Phase C) and the opt-in daily notification (Phase D).
 * Pure: no chrome.*, no DOM, no IndexedDB. See docs/plans/global-review-and-reminders.md §4.
 */
import {dayKey, daysBetween} from './gamification/days.ts';
import type {ReviewSource} from './global-review.ts';
import {DEFAULT_LANGUAGE} from './languages.ts';
import type {Language} from './languages.ts';
import {localMidnight} from './review-schedule.ts';

export const REMINDER_SETTINGS_KEY = 'notestreamReminders';
export const REMINDER_LOG_KEY = 'notestreamReminderLog';

/** Runtime message the pages send after saving study data. It wakes the service worker; BroadcastChannel does not. */
export const REVIEW_CHANGED_MESSAGE = 'review-changed';

/** Alarm that refreshes the badge about once an hour and just after local midnight. */
export const REVIEW_REFRESH_ALARM = 'review-refresh';
/** The daily reminder, a one-shot alarm rescheduled after each run. */
export const REMINDER_ALARM = 'review-reminder';
/** The second, streak-saving reminder later the same evening. */
export const STREAK_SAVER_ALARM = 'review-streak-saver';
/** "Snooze 1 hr" on a reminder. */
export const SNOOZE_ALARM = 'review-snooze';
/** The id of the one notification shown at a time. */
export const REMINDER_NOTIFICATION = 'review-reminder';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

export const SNOOZE_MS = HOUR;
/** A reminder that fires this long after its time (Chrome was closed or asleep) is skipped. */
export const LATE_LIMIT_MS = 3 * HOUR;
/** No reminder while the learner rated a card this recently. */
export const RECENT_STUDY_MS = 2 * HOUR;
/** The streak saver comes this long after the daily reminder: 21:30 for the default 19:00. */
export const STREAK_SAVER_DELAY_MS = 150 * MINUTE;
export const STREAK_SAVER_MIN_STREAK = 3;
/** Ignored reminders in a row before reminding only every other day, then only weekly. */
export const FATIGUE_EVERY_OTHER_DAY = 3;
export const FATIGUE_WEEKLY = 7;

// ---------------------------------------------------------------------------------------------------------
// Settings

export interface ReminderSettings {
  /** Daily review notification. Off until the learner turns it on and grants the permission. */
  enabled: boolean;
  /** Local time, `HH:MM`. */
  time: string;
  /** Days of the week to remind on, 0 = Sunday. */
  days: number[];
  /** A second reminder in the evening when a streak of 3+ days would end. */
  streakSaver: boolean;
  /** Show today's Review all count on the toolbar icon. */
  badge: boolean;
  /** Name lectures in the notification. Off by default: notifications can be seen by others. */
  showTitles: boolean;
}

export const ALL_DAYS = Object.freeze([0, 1, 2, 3, 4, 5, 6]);

export const DEFAULT_REMINDER_SETTINGS: Readonly<ReminderSettings> = Object.freeze({
  enabled: false,
  time: '19:00',
  days: [...ALL_DAYS],
  streakSaver: true,
  badge: true,
  showTitles: false,
});

const record = (value: unknown) =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
const bool = (value: unknown, fallback: boolean) => (typeof value === 'boolean' ? value : fallback);
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export function normalizeReminderSettings(value: unknown): ReminderSettings {
  const raw = record(value);
  const days = Array.isArray(raw?.days)
    ? [...new Set(raw.days.filter((day): day is number => Number.isInteger(day) && day >= 0 && day <= 6))].sort(
        (a, b) => a - b,
      )
    : [...ALL_DAYS];
  return {
    enabled: bool(raw?.enabled, DEFAULT_REMINDER_SETTINGS.enabled),
    time: typeof raw?.time === 'string' && TIME.test(raw.time) ? raw.time : DEFAULT_REMINDER_SETTINGS.time,
    days,
    streakSaver: bool(raw?.streakSaver, DEFAULT_REMINDER_SETTINGS.streakSaver),
    badge: bool(raw?.badge, DEFAULT_REMINDER_SETTINGS.badge),
    showTitles: bool(raw?.showTitles, DEFAULT_REMINDER_SETTINGS.showTitles),
  };
}

// ---------------------------------------------------------------------------------------------------------
// Badge

/** Badge text for a due count: empty when nothing is due, `99+` above 99. */
export function badgeText(count: number) {
  if (!Number.isFinite(count) || count < 1) return '';
  return count > 99 ? '99+' : String(Math.floor(count));
}

/**
 * When the refresh alarm fires next: in an hour, or a few seconds after local midnight if that comes first, so
 * the new day's cards show up on time. A one-shot alarm rescheduled each time stays right across DST changes.
 */
export function nextBadgeRefresh(now: number) {
  return Math.min(now + HOUR, localMidnight(now, 1) + 5_000);
}

// ---------------------------------------------------------------------------------------------------------
// Scheduling

/** The local time `time` on the day of `day` (any moment that day). Correct across DST: built from local fields. */
function atLocalTime(day: number, time: string) {
  const [hours, minutes] = time.split(':').map(Number);
  const date = new Date(day);
  date.setHours(hours, minutes, 0, 0);
  return date.getTime();
}

/** The next reminder time strictly after `now`, on an enabled weekday. Null when off or no day is chosen. */
export function nextReminderAt(settings: ReminderSettings, now: number): number | null {
  if (!settings.enabled || !settings.days.length) return null;
  for (let offset = 0; offset <= 7; offset++) {
    const day = localMidnight(now, offset);
    const at = atLocalTime(day, settings.time);
    if (at > now && settings.days.includes(new Date(day).getDay())) return at;
  }
  return null;
}

/** When the streak saver for the reminder at `scheduledFor` would fire, or null if that falls on the next day. */
export function streakSaverAt(scheduledFor: number): number | null {
  const at = scheduledFor + STREAK_SAVER_DELAY_MS;
  return dayKey(new Date(at)) === dayKey(new Date(scheduledFor)) ? at : null;
}

/** The streak saver's time of day for a reminder at `time`, e.g. 21:30 for 19:00; null when it would pass midnight. */
export function streakSaverTime(time: string) {
  const [hours, minutes] = time.split(':').map(Number);
  const total = hours * 60 + minutes + STREAK_SAVER_DELAY_MS / MINUTE;
  if (total >= 24 * 60) return null;
  return String(Math.floor(total / 60)).padStart(2, '0') + ':' + String(total % 60).padStart(2, '0');
}

// ---------------------------------------------------------------------------------------------------------
// Log: what was shown, and how the learner responded

export interface ReminderLog {
  /** Day the daily reminder was last shown. */
  lastShownDay: string | null;
  /** Day the streak saver was last shown. */
  streakShownDay: string | null;
  /** Day the learner last clicked a reminder. */
  lastClickedDay: string | null;
  /** Days in a row a shown reminder was ignored (no click, no review that day). */
  ignoredInRow: number;
  /** The last shown day already counted in `ignoredInRow`. */
  settledDay: string | null;
  snoozeUntil: number;
  /** Why the last run showed nothing, for debugging. */
  lastSkip: string | null;
  /** The exam the last shown reminder was about, so a click opens its plan instead of Review all. */
  examId: string | null;
}

export const EMPTY_REMINDER_LOG: Readonly<ReminderLog> = Object.freeze({
  lastShownDay: null,
  streakShownDay: null,
  lastClickedDay: null,
  ignoredInRow: 0,
  settledDay: null,
  snoozeUntil: 0,
  lastSkip: null,
  examId: null,
});

const dayOrNull = (value: unknown) => (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null);
const count = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;

export function normalizeReminderLog(value: unknown): ReminderLog {
  const raw = record(value);
  return {
    lastShownDay: dayOrNull(raw?.lastShownDay),
    streakShownDay: dayOrNull(raw?.streakShownDay),
    lastClickedDay: dayOrNull(raw?.lastClickedDay),
    ignoredInRow: count(raw?.ignoredInRow),
    settledDay: dayOrNull(raw?.settledDay),
    snoozeUntil: count(raw?.snoozeUntil),
    lastSkip: typeof raw?.lastSkip === 'string' ? raw.lastSkip : null,
    examId: typeof raw?.examId === 'string' && raw.examId ? raw.examId : null,
  };
}

/**
 * Counts the last reminder day once it is over: ignored when that day had no click and no review, otherwise the
 * ignored run resets. `studiedOn(day)` reports whether any card was reviewed that day.
 */
export function settleReminderLog(log: ReminderLog, today: string, studiedOn: (day: string) => boolean): ReminderLog {
  const shown = log.lastShownDay;
  if (!shown || shown >= today || log.settledDay === shown) return log;
  const engaged = log.lastClickedDay === shown || studiedOn(shown);
  return {...log, settledDay: shown, ignoredInRow: engaged ? 0 : log.ignoredInRow + 1};
}

/** `examId`: the exam a daily reminder was about, if any (a streak saver keeps the daily one's). */
export function noteReminderShown(
  log: ReminderLog,
  kind: 'daily' | 'streak',
  now: number,
  examId: string | null = null,
): ReminderLog {
  const day = dayKey(new Date(now));
  return kind === 'streak'
    ? {...log, streakShownDay: day, lastSkip: null}
    : {...log, lastShownDay: day, lastSkip: null, examId};
}

/** Where a click on today's reminder goes: the exam plan it was about, else Review all. */
export function reminderTarget(log: ReminderLog, now: number): {mode: 'exam'; examId: string} | {mode: 'review'} {
  return log.examId && log.lastShownDay === dayKey(new Date(now))
    ? {mode: 'exam', examId: log.examId}
    : {mode: 'review'};
}

export function noteReminderClicked(log: ReminderLog, now: number): ReminderLog {
  return {...log, lastClickedDay: dayKey(new Date(now)), ignoredInRow: 0, snoozeUntil: 0};
}

/** Reminders are paused by fatigue: shown at most weekly until the learner turns them back on. */
export const remindersPaused = (log: ReminderLog) => log.ignoredInRow >= FATIGUE_WEEKLY;

// ---------------------------------------------------------------------------------------------------------
// Decision

export type ReminderTrigger = 'daily' | 'snooze' | 'streak';
export type ReminderKind = 'due' | 'streak' | 'weak' | 'exam' | 'exam-day';

/** The nearest exam not yet over, for the reminder. */
export interface ExamReminder {
  id: string;
  title: string;
  /** 0 on exam day. */
  daysLeft: number;
  /** Minutes of today's plan not done yet (0 on a rest day or when today's list is done). */
  planMinutes: number;
}

export interface ReminderInput {
  trigger: ReminderTrigger;
  now: number;
  /** When this run was due to fire (the alarm's scheduled time). */
  scheduledFor: number;
  settings: ReminderSettings;
  log: ReminderLog;
  /** Cards in today's Review all session. */
  due: number;
  /** Titles of the lectures those cards come from. */
  lectureTitles: string[];
  minutes: number;
  /** Open weak topics across all lectures. */
  weakOpen: number;
  goalMet: boolean;
  /** Reviews still needed for today's goal. */
  goalRemaining: number;
  /** The streak as it stands if today's goal is met, and whether it ends otherwise. */
  streak: {current: number; atRisk: boolean};
  /** Most recent card rating, 0 if never. */
  lastStudiedAt: number;
  /** The learner's "motivational extras" switch (XP, streaks, celebrations). */
  motivation: boolean;
  language: Language;
  exam?: ExamReminder | null;
}

export type ReminderDecision =
  {show: false; reason: string} | {show: true; kind: ReminderKind; title: string; body: string};

function fatigued(log: ReminderLog, today: string) {
  if (!log.lastShownDay || log.ignoredInRow < FATIGUE_EVERY_OTHER_DAY) return false;
  const gap = daysBetween(log.lastShownDay, today);
  return gap < (log.ignoredInRow >= FATIGUE_WEEKLY ? 7 : 2);
}

export function decideReminder(input: ReminderInput): ReminderDecision {
  const {trigger, now, settings, log} = input;
  const today = dayKey(new Date(now));
  const skip = (reason: string): ReminderDecision => ({show: false, reason});
  const streakAtRisk =
    input.motivation && !input.goalMet && input.streak.atRisk && input.streak.current >= STREAK_SAVER_MIN_STREAK;

  if (!settings.enabled) return skip('disabled');
  if (now - input.scheduledFor > LATE_LIMIT_MS) return skip('late');
  if (trigger === 'snooze') {
    if (log.lastClickedDay === today) return skip('clicked');
  } else {
    if (!settings.days.includes(new Date(input.scheduledFor).getDay())) return skip('day-off');
    if (log.snoozeUntil > now) return skip('snoozed');
  }
  if (trigger === 'daily' && log.lastShownDay === today) return skip('already-shown');
  // Exam day: a short "all the best" instead of work, whatever is due or done.
  if (trigger === 'daily' && input.exam?.daysLeft === 0)
    return {show: true, kind: 'exam-day', ...reminderCopy('exam-day', input)};
  const examWork =
    trigger !== 'streak' && !!input.exam && input.exam.daysLeft > 0 && (input.exam.planMinutes > 0 || input.due > 0);
  if (trigger === 'streak') {
    if (!settings.streakSaver) return skip('streak-saver-off');
    if (log.streakShownDay === today) return skip('already-shown');
    if (log.lastShownDay !== today || log.lastClickedDay === today) return skip('daily-not-ignored');
    if (!streakAtRisk) return skip('streak-safe');
  }
  // The review goal can be met with the exam plan still open: the plan's own work keeps the reminder.
  if (input.goalMet && !(examWork && input.exam!.planMinutes > 0)) return skip('goal-met');
  if (input.lastStudiedAt > 0 && now - input.lastStudiedAt < RECENT_STUDY_MS) return skip('studying');
  if (trigger === 'daily' && fatigued(log, today)) return skip('fatigue');

  const kind: ReminderKind | null =
    trigger === 'streak'
      ? 'streak'
      : examWork
        ? 'exam'
        : input.due > 0
          ? 'due'
          : input.weakOpen > 0
            ? 'weak'
            : streakAtRisk
              ? 'streak'
              : null;
  if (!kind) return skip('nothing-due');
  return {show: true, kind, ...reminderCopy(kind, input)};
}

// ---------------------------------------------------------------------------------------------------------
// Copy

type Copy = {
  due: (n: number) => string;
  from: (lectures: number) => string;
  minutes: (n: number) => string;
  streak: (days: number) => string;
  streakBody: (reviews: number) => string;
  weak: (n: number) => string;
  weakBody: string;
  reviewNow: string;
  snooze: string;
  examCountdown: (title: string, days: number) => string;
  examPlan: (minutes: number) => string;
  openPlan: string;
  examDay: string;
  examDayBody: (title: string) => string;
};

const s = (n: number, word: string) => n + ' ' + word + (n === 1 ? '' : 's');

const COPY: Record<Language, Copy> = {
  hinglish: {
    due: n => `${s(n, 'card')} due ${n === 1 ? 'hai' : 'hain'}`,
    from: n => `${s(n, 'lecture')} se`,
    minutes: n => `~${n} min ka kaam`,
    streak: d => `🔥 ${d} din ka streak khatre mein`,
    streakBody: r => `Bas ${s(r, 'review')} aur, streak bach jayega`,
    weak: n => `${s(n, 'weak topic')} wait kar ${n === 1 ? 'raha hai' : 'rahe hain'}`,
    weakBody: 'Aaj fix karo, kal ke quiz mein kaam aayega',
    reviewNow: 'Abhi review karo',
    snooze: '1 ghante baad',
    examCountdown: (t, d) => (d === 1 ? `${t}: kal exam hai` : `${t}: ${d} din bache`),
    examPlan: m => `Aaj ka plan ${m} min`,
    openPlan: 'Aaj ka plan dekho',
    examDay: 'All the best! 🍀',
    examDayBody: t => `${t} aaj hai. Halka sa revision, aur tension mat lo.`,
  },
  english: {
    due: n => `${s(n, 'card')} due`,
    from: n => `From ${s(n, 'lecture')}`,
    minutes: n => `about ${n} min`,
    streak: d => `🔥 Your ${d}-day streak is at risk`,
    streakBody: r => `Just ${s(r, 'more review')} to keep it`,
    weak: n => `${s(n, 'weak topic')} ${n === 1 ? 'is' : 'are'} waiting`,
    weakBody: 'Fix them today. It pays off in your next quiz.',
    reviewNow: 'Review now',
    snooze: 'Snooze 1 hr',
    examCountdown: (t, d) => (d === 1 ? `${t} is tomorrow` : `${t}: ${d} days to go`),
    examPlan: m => `Today's plan: ${m} min`,
    openPlan: "Open today's plan",
    examDay: 'All the best! 🍀',
    examDayBody: t => `${t} is today. A light revision, then go in calm.`,
  },
  hindi: {
    due: n => `${n} कार्ड रिव्यू के लिए बाकी`,
    from: n => `${n} लेक्चर से`,
    minutes: n => `लगभग ${n} मिनट का काम`,
    streak: d => `🔥 ${d} दिन की स्ट्रीक खतरे में`,
    streakBody: r => `बस ${r} रिव्यू और, स्ट्रीक बच जाएगी`,
    weak: n => `${n} कमज़ोर टॉपिक इंतज़ार कर रहे हैं`,
    weakBody: 'आज ठीक करो, अगले क्विज़ में काम आएगा',
    reviewNow: 'अभी रिव्यू करो',
    snooze: '1 घंटे बाद',
    examCountdown: (t, d) => (d === 1 ? `${t}: कल परीक्षा है` : `${t}: ${d} दिन बाकी`),
    examPlan: m => `आज का प्लान ${m} मिनट`,
    openPlan: 'आज का प्लान देखो',
    examDay: 'ऑल द बेस्ट! 🍀',
    examDayBody: t => `${t} आज है। हल्का रिवीजन करो, घबराओ मत।`,
  },
};

export function reminderButtons(language: Language, kind: ReminderKind = 'due') {
  const copy = COPY[language] ?? COPY[DEFAULT_LANGUAGE];
  return [kind === 'exam' || kind === 'exam-day' ? copy.openPlan : copy.reviewNow, copy.snooze];
}

const shortTitle = (title: string, max = 32) => (title.length > max ? title.slice(0, max - 1) + '…' : title);

function titleList(titles: readonly string[]) {
  const unique = [...new Set(titles.filter(Boolean))];
  const shown = unique
    .slice(0, 2)
    .map(title => shortTitle(title))
    .join(', ');
  return unique.length > 2 ? `${shown} +${unique.length - 2}` : shown;
}

export function reminderCopy(
  kind: ReminderKind,
  input: Pick<
    ReminderInput,
    'due' | 'lectureTitles' | 'minutes' | 'weakOpen' | 'goalRemaining' | 'streak' | 'settings' | 'language' | 'exam'
  >,
) {
  const copy = COPY[input.language] ?? COPY[DEFAULT_LANGUAGE];
  const exam = input.exam;
  if (kind === 'exam-day' && exam) return {title: copy.examDay, body: copy.examDayBody(shortTitle(exam.title, 40))};
  if (kind === 'exam' && exam) {
    const parts = [
      exam.planMinutes > 0 && copy.examPlan(exam.planMinutes),
      input.due > 0 && copy.due(input.due),
    ].filter(Boolean);
    return {title: copy.examCountdown(shortTitle(exam.title, 40), exam.daysLeft), body: parts.join(' · ')};
  }
  if (kind === 'streak')
    return {title: copy.streak(input.streak.current), body: copy.streakBody(Math.max(1, input.goalRemaining))};
  if (kind === 'weak') return {title: copy.weak(input.weakOpen), body: copy.weakBody};
  const lectures = new Set(input.lectureTitles).size;
  const source =
    input.settings.showTitles && input.lectureTitles.length
      ? titleList(input.lectureTitles)
      : copy.from(Math.max(1, lectures));
  return {title: copy.due(input.due), body: `${source} · ${copy.minutes(Math.max(1, input.minutes))}`};
}

/** The language the learner studies in: that of the lecture rated most recently, else the default. */
export function reminderLanguage(sources: readonly Pick<ReviewSource, 'language' | 'lastStudiedAt'>[]): Language {
  let best: Pick<ReviewSource, 'language' | 'lastStudiedAt'> | null = null;
  for (const source of sources) if (source.lastStudiedAt > (best?.lastStudiedAt ?? 0)) best = source;
  return best?.language ?? DEFAULT_LANGUAGE;
}
