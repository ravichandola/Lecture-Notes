/**
 * The due-count badge on the toolbar icon. The count is today's Review all session built by the same code as the
 * Study Studio page, so the badge and the "Review all · N" button always agree. See
 * docs/plans/global-review-and-reminders.md §4.1.
 */
import {REVIEW_REFRESH_ALARM, badgeText, nextBadgeRefresh} from '../domain/reminders.ts';
import {loadTodaysDeck} from '../study/global-deck.ts';
import {loadReminderSettings} from '../database/review-day.ts';

/** The NoteStream brand purple, quiet next to Chrome's default red. */
export const BADGE_COLOR = '#5c32df';

export interface BadgeDeps {
  enabled: () => Promise<boolean>;
  count: () => Promise<number>;
  show: (text: string) => Promise<void>;
}

const chromeDeps: BadgeDeps = {
  enabled: async () => (await loadReminderSettings()).badge,
  count: async () => (await loadTodaysDeck()).cards.length,
  show: async text => {
    await chrome.action.setBadgeText({text});
    if (text) {
      await chrome.action.setBadgeBackgroundColor({color: BADGE_COLOR});
      await chrome.action.setBadgeTextColor({color: '#ffffff'});
    }
  },
};

/** Sets the badge once. A failed count leaves the previous badge in place until the next refresh. */
export async function refreshBadge(deps: BadgeDeps = chromeDeps) {
  const text = (await deps.enabled()) ? badgeText(await deps.count()) : '';
  await deps.show(text);
}

/**
 * Runs refreshes one at a time. `soon()` waits `delay` ms so a burst of saves (rating, XP, notes) costs one
 * refresh; a request that arrives while one runs triggers one more afterwards, so the last change is never missed.
 */
export function createBadgeRefresher(refresh: () => Promise<void>, delay = 1500) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running: Promise<void> | undefined;
  let again = false;
  async function now(): Promise<void> {
    clearTimeout(timer);
    timer = undefined;
    if (running) {
      again = true;
      return running;
    }
    running = (async () => {
      try {
        do {
          again = false;
          await refresh().catch(error => console.warn('NoteStream badge refresh failed', error));
        } while (again);
      } finally {
        running = undefined;
      }
    })();
    return running;
  }
  function soon() {
    clearTimeout(timer);
    timer = setTimeout(() => void now(), delay);
  }
  return {now, soon};
}

/** (Re)schedules the one-shot refresh alarm: within the hour, and just after local midnight. */
export function scheduleRefreshAlarm(now = Date.now()) {
  return chrome.alarms.create(REVIEW_REFRESH_ALARM, {when: nextBadgeRefresh(now)});
}
