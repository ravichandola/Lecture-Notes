import {extensionApi} from '../platform/extension-api.ts';
import {
  REVIEW_DAY_KEY,
  REVIEW_SETTINGS_KEY,
  bumpReviewDay,
  normalizeReviewSettings,
  readReviewDay,
} from '../domain/global-review.ts';
import type {ReviewDayLog, ReviewSettings} from '../domain/global-review.ts';
import {
  REMINDER_LOG_KEY,
  REMINDER_SETTINGS_KEY,
  normalizeReminderLog,
  normalizeReminderSettings,
} from '../domain/reminders.ts';
import type {ReminderLog, ReminderSettings} from '../domain/reminders.ts';

const LOCK = 'notestream-review-day';

type Local = {
  get: (keys: string | string[]) => Promise<Record<string, unknown>>;
  set: (items: Record<string, unknown>) => Promise<void>;
};
function local(): Local | undefined {
  const area = extensionApi()?.storage?.local as Partial<Local> | undefined;
  return area?.get && area.set ? (area as Local) : undefined;
}

function lock<T>(run: () => Promise<T>): Promise<T> {
  const locks = (globalThis.navigator as Navigator | undefined)?.locks;
  return locks ? (locks.request(LOCK, run) as Promise<T>) : run();
}

export async function loadReviewSettings(): Promise<ReviewSettings> {
  try {
    const stored = await local()?.get(REVIEW_SETTINGS_KEY);
    return normalizeReviewSettings(stored?.[REVIEW_SETTINGS_KEY]);
  } catch {
    return normalizeReviewSettings(undefined);
  }
}

export async function saveReviewSettings(settings: ReviewSettings): Promise<void> {
  await local()?.set({[REVIEW_SETTINGS_KEY]: normalizeReviewSettings(settings)});
}

export async function loadReminderSettings(): Promise<ReminderSettings> {
  try {
    const stored = await local()?.get(REMINDER_SETTINGS_KEY);
    return normalizeReminderSettings(stored?.[REMINDER_SETTINGS_KEY]);
  } catch {
    return normalizeReminderSettings(undefined);
  }
}

/** Saves the given reminder fields and keeps any others already stored. */
export async function saveReminderSettings(patch: Partial<ReminderSettings>): Promise<void> {
  const area = local();
  if (!area) return;
  const stored = (await area.get(REMINDER_SETTINGS_KEY))[REMINDER_SETTINGS_KEY];
  const current = stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {};
  await area.set({[REMINDER_SETTINGS_KEY]: {...current, ...normalizeReminderSettings({...current, ...patch})}});
}

export async function loadReminderLog(): Promise<ReminderLog> {
  try {
    return normalizeReminderLog((await local()?.get(REMINDER_LOG_KEY))?.[REMINDER_LOG_KEY]);
  } catch {
    return normalizeReminderLog(undefined);
  }
}

/** "Turn reminders back on" after ignored reminders paused them: the ignored run starts again from zero. */
export async function resumeReminders(): Promise<void> {
  const area = local();
  if (!area) return;
  await area.set({[REMINDER_LOG_KEY]: {...(await loadReminderLog()), ignoredInRow: 0}});
}

export async function loadReviewDay(now = new Date()): Promise<ReviewDayLog> {
  try {
    const stored = await local()?.get(REVIEW_DAY_KEY);
    return readReviewDay(stored?.[REVIEW_DAY_KEY], now);
  } catch {
    return readReviewDay(undefined, now);
  }
}

/**
 * Records one accepted rating in today's log. Runs under a Web Lock shared by every extension page, so two
 * pages rating at once do not lose a count. Losing the log is harmless: it only sets the new-card quota.
 */
export async function noteReviewed(isNew: boolean, now = new Date()): Promise<void> {
  const area = local();
  if (!area || !isNew) return;
  try {
    await lock(async () => {
      const stored = await area.get(REVIEW_DAY_KEY);
      await area.set({[REVIEW_DAY_KEY]: bumpReviewDay(stored[REVIEW_DAY_KEY], true, now)});
    });
  } catch {
    // Only the new-card quota depends on this log.
  }
}
