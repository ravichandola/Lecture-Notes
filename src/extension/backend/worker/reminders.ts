/**
 * The daily review reminder in the service worker: alarms, the notification, and what a click does. The decision
 * itself is the pure `decideReminder`; this module gathers its input and carries out the result.
 * See docs/plans/global-review-and-reminders.md §4.2–4.4.
 *
 * Progress is read straight from storage with the pure gamification functions. `ui/fx/xp-store.ts` is not
 * imported here: it pulls in React and DOM sound code.
 */
import {migrateV1, normalizeProgress, todayStatus} from '../domain/gamification/index.ts';
import type {ProgressState} from '../domain/gamification/index.ts';
import {
  REMINDER_ALARM,
  REMINDER_LOG_KEY,
  REMINDER_NOTIFICATION,
  SNOOZE_ALARM,
  SNOOZE_MS,
  STREAK_SAVER_ALARM,
  decideReminder,
  nextReminderAt,
  noteReminderClicked,
  noteReminderShown,
  normalizeReminderLog,
  reminderButtons,
  reminderLanguage,
  reminderTarget,
  settleReminderLog,
  streakSaverAt,
} from '../domain/reminders.ts';
import type {
  ReminderDecision,
  ReminderInput,
  ReminderKind,
  ReminderLog,
  ReminderSettings,
  ReminderTrigger,
} from '../domain/reminders.ts';
import {dayKey} from '../domain/gamification/days.ts';
import type {Language} from '../domain/languages.ts';
import {loadGlobalDeck} from '../study/global-deck.ts';
import {loadExamReminder} from '../study/exam-data.ts';
import {readLectureParts, scanReviewSources} from '../database/history.ts';
import {loadReminderSettings, loadReviewDay, loadReviewSettings} from '../database/review-day.ts';

const PROGRESS_KEY = 'notestreamProgress2';
const LEGACY_PROGRESS_KEY = 'notestreamProgress';
const COMFORT_KEY = 'lectureNotesComfort';

export const REVIEW_PATH = 'extension/pages/study.html?mode=review';
export const EXAM_PATH = 'extension/pages/study.html?mode=exam';

// ---------------------------------------------------------------------------------------------------------
// Gathering the decision's input

function readProgress(stored: Record<string, unknown>): ProgressState {
  const value = stored[PROGRESS_KEY];
  return value === undefined ? migrateV1(stored[LEGACY_PROGRESS_KEY]) : normalizeProgress(value);
}

/** Whether any card was reviewed on `day`, from stored progress. */
export function studiedOn(state: ProgressState, day: string) {
  if (state.today.day === day) return state.today.reviews > 0;
  return state.days.some(item => item.day === day && item.reviews > 0);
}

export interface ReminderSnapshot {
  settings: ReminderSettings;
  log: ReminderLog;
  input: Omit<ReminderInput, 'trigger' | 'now' | 'scheduledFor' | 'settings' | 'log'>;
}

/** Everything `decideReminder` needs, read from storage and the lecture database. The log is settled for today. */
export async function readReminderSnapshot(now: number): Promise<ReminderSnapshot> {
  const [settings, reviewSettings, day, stored, sources] = await Promise.all([
    loadReminderSettings(),
    loadReviewSettings(),
    loadReviewDay(new Date(now)),
    chrome.storage.local.get([PROGRESS_KEY, LEGACY_PROGRESS_KEY, COMFORT_KEY, REMINDER_LOG_KEY]),
    scanReviewSources(now),
  ]);
  const deck = await loadGlobalDeck(reviewSettings, day.newIntroduced, now, {
    scan: async () => sources,
    readParts: readLectureParts,
  });
  // Only worth building today's exam plan when a reminder may be shown.
  const exam = settings.enabled ? await loadExamReminder(deck.cards.length, now) : null;
  const progress = readProgress(stored);
  const status = todayStatus(progress, new Date(now));
  const comfort = stored[COMFORT_KEY] as {motivation?: unknown} | undefined;
  const log = settleReminderLog(normalizeReminderLog(stored[REMINDER_LOG_KEY]), dayKey(new Date(now)), day =>
    studiedOn(progress, day),
  );
  return {
    settings,
    log,
    input: {
      due: deck.cards.length,
      lectureTitles: [...new Set(deck.cards.map(card => card.lectureTitle || card.videoId))],
      minutes: deck.minutes,
      weakOpen: sources.reduce((sum, source) => sum + source.openWeak, 0),
      goalMet: status.goal.met,
      goalRemaining: status.goal.remaining,
      streak: {current: status.streak.current, atRisk: status.streak.atRisk},
      lastStudiedAt: sources.reduce((latest, source) => Math.max(latest, source.lastStudiedAt), 0),
      motivation: comfort?.motivation !== false,
      language: reminderLanguage(sources),
      exam,
    },
  };
}

// ---------------------------------------------------------------------------------------------------------
// Running a reminder

export interface ReminderEnv {
  now: () => number;
  snapshot: (now: number) => Promise<ReminderSnapshot>;
  canNotify: () => Promise<boolean>;
  notify: (title: string, body: string, language: Language, kind: ReminderKind) => Promise<void>;
  saveLog: (log: ReminderLog) => Promise<void>;
  /** Sets (`when` a number) or clears (`null`) a one-shot alarm. */
  alarm: (name: string, when: number | null) => Promise<void>;
}

/**
 * One reminder run. `scheduledFor` is when the alarm was meant to fire, so a late fire after Chrome was closed is
 * recognised. Daily runs also schedule the next day's reminder, and, when shown, tonight's streak saver.
 */
export async function runReminder(
  trigger: ReminderTrigger,
  scheduledFor: number,
  env: ReminderEnv,
): Promise<ReminderDecision> {
  const now = env.now();
  const {settings, log, input} = await env.snapshot(now);
  let decision = decideReminder({...input, trigger, now, scheduledFor, settings, log});
  if (decision.show && !(await env.canNotify())) decision = {show: false, reason: 'no-permission'};
  if (decision.show) {
    await env.notify(decision.title, decision.body, input.language, decision.kind);
    const examId = decision.kind === 'exam' || decision.kind === 'exam-day' ? (input.exam?.id ?? null) : null;
    await env.saveLog(noteReminderShown(log, trigger === 'streak' ? 'streak' : 'daily', now, examId));
  } else {
    await env.saveLog({...log, lastSkip: trigger + ':' + decision.reason});
  }
  if (trigger === 'daily') {
    await env.alarm(REMINDER_ALARM, nextReminderAt(settings, now));
    const saver = decision.show && settings.streakSaver ? streakSaverAt(scheduledFor) : null;
    await env.alarm(STREAK_SAVER_ALARM, saver !== null && saver > now ? saver : null);
  }
  return decision;
}

// ---------------------------------------------------------------------------------------------------------
// Chrome glue

async function saveLog(log: ReminderLog) {
  await chrome.storage.local.set({[REMINDER_LOG_KEY]: log});
}

async function loadLog() {
  return normalizeReminderLog((await chrome.storage.local.get(REMINDER_LOG_KEY))[REMINDER_LOG_KEY]);
}

async function setAlarm(name: string, when: number | null) {
  if (when === null) await chrome.alarms.clear(name);
  else await chrome.alarms.create(name, {when});
}

const canNotify = () => chrome.permissions.contains({permissions: ['notifications']}).catch(() => false);

async function notify(title: string, message: string, language: Language, kind: ReminderKind) {
  await chrome.notifications.create(REMINDER_NOTIFICATION, {
    type: 'basic',
    iconUrl: chrome.runtime.getURL('icons/notestream-128.png'),
    title,
    message,
    // macOS can hide these, so a click on the notification itself also opens the review.
    buttons: reminderButtons(language, kind).map(text => ({title: text})),
    priority: 0,
  });
}

export const chromeReminderEnv: ReminderEnv = {
  now: () => Date.now(),
  snapshot: readReminderSnapshot,
  canNotify,
  notify,
  saveLog,
  alarm: setAlarm,
};

/**
 * Sets the daily alarm from the stored settings. With `keepPending`, an alarm already set is left alone: on
 * browser start Chrome fires a missed alarm itself, and replacing it would lose that run.
 */
export async function scheduleReminders(keepPending = false, now = Date.now()) {
  const settings = await loadReminderSettings();
  if (!settings.enabled) {
    await Promise.all([REMINDER_ALARM, STREAK_SAVER_ALARM, SNOOZE_ALARM].map(name => chrome.alarms.clear(name)));
    return;
  }
  if (keepPending && (await chrome.alarms.get(REMINDER_ALARM))) return;
  await setAlarm(REMINDER_ALARM, nextReminderAt(settings, now));
}

/** Focuses an open Review all tab (or, with `examId`, that exam's plan), or opens one. */
export async function openReview(source: string, examId?: string) {
  const base = chrome.runtime.getURL('extension/pages/study.html');
  const tabs = await chrome.tabs.query({url: base + '*'}).catch(() => []);
  const open = tabs.find(tab => {
    try {
      const params = tab.url ? new URL(tab.url).searchParams : null;
      return (
        !!params &&
        (examId ? params.get('mode') === 'exam' && params.get('exam') === examId : params.get('mode') === 'review')
      );
    } catch {
      return false;
    }
  });
  if (open?.id !== undefined) {
    await chrome.tabs.update(open.id, {active: true});
    if (open.windowId !== undefined) await chrome.windows.update(open.windowId, {focused: true}).catch(() => {});
    return;
  }
  const path = examId ? EXAM_PATH + '&exam=' + encodeURIComponent(examId) : REVIEW_PATH;
  await chrome.tabs.create({url: chrome.runtime.getURL(path + '&src=' + encodeURIComponent(source))});
}

const clearNotification = () =>
  new Promise<void>(resolve => chrome.notifications.clear(REMINDER_NOTIFICATION, () => resolve()));

export async function onReminderClicked(now = Date.now()) {
  await clearNotification();
  const log = await loadLog();
  const target = reminderTarget(log, now);
  await saveLog(noteReminderClicked(log, now));
  await chrome.alarms.clear(STREAK_SAVER_ALARM);
  await openReview('reminder', target.mode === 'exam' ? target.examId : undefined);
}

export async function onReminderSnoozed(now = Date.now()) {
  await clearNotification();
  const until = now + SNOOZE_MS;
  await saveLog({...(await loadLog()), snoozeUntil: until});
  await setAlarm(SNOOZE_ALARM, until);
}
