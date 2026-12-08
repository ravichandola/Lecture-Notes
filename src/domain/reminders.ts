/**
 * Reminders: the due-count badge on the toolbar icon (Phase C) and, later, the daily notification (Phase D).
 * Pure: no chrome.*, no DOM, no IndexedDB. See docs/plans/global-review-and-reminders.md §4.
 */
import {localMidnight} from './review-schedule.ts';

export const REMINDER_SETTINGS_KEY = 'notestreamReminders';

/** Runtime message the pages send after saving study data. It wakes the service worker; BroadcastChannel does not. */
export const REVIEW_CHANGED_MESSAGE = 'review-changed';

/** Alarm that refreshes the badge about once an hour and just after local midnight. */
export const REVIEW_REFRESH_ALARM = 'review-refresh';

export interface ReminderSettings {
  /** Show today's Review all count on the toolbar icon. */
  badge: boolean;
}

export const DEFAULT_REMINDER_SETTINGS: Readonly<ReminderSettings> = Object.freeze({badge: true});

const record = (value: unknown) => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;

export function normalizeReminderSettings(value: unknown): ReminderSettings {
  const badge = record(value)?.badge;
  return {badge: typeof badge === 'boolean' ? badge : DEFAULT_REMINDER_SETTINGS.badge};
}

/** Badge text for a due count: empty when nothing is due, `99+` above 99. */
export function badgeText(count: number) {
  if (!Number.isFinite(count) || count < 1) return '';
  return count > 99 ? '99+' : String(Math.floor(count));
}

const HOUR = 3_600_000;

/**
 * When the refresh alarm fires next: in an hour, or a few seconds after local midnight if that comes first, so
 * the new day's cards show up on time. A one-shot alarm rescheduled each time stays right across DST changes.
 */
export function nextBadgeRefresh(now: number) {
  return Math.min(now + HOUR, localMidnight(now, 1) + 5_000);
}
