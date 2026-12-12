import {
  REMINDER_ALARM,
  REMINDER_NOTIFICATION,
  REMINDER_SETTINGS_KEY,
  REVIEW_CHANGED_MESSAGE,
  REVIEW_REFRESH_ALARM,
  SNOOZE_ALARM,
  STREAK_SAVER_ALARM,
} from '../domain/reminders.ts';
import type {ReminderTrigger} from '../domain/reminders.ts';
import {REVIEW_SETTINGS_KEY} from '../domain/global-review.ts';
import {createBadgeRefresher, refreshBadge, scheduleRefreshAlarm} from './review-badge.ts';
import {chromeReminderEnv, onReminderClicked, onReminderSnoozed, runReminder, scheduleReminders} from './reminders.ts';

const badge = createBadgeRefresher(() => refreshBadge());
const fail = (error: unknown) => console.warn('NoteStream reminders', error);

function start(keepPending: boolean) {
  void scheduleRefreshAlarm().catch(fail);
  void scheduleReminders(keepPending).catch(fail);
  void badge.now();
}

chrome.runtime.onInstalled.addListener(() => {
  // Chrome's own open-on-click grants no page access, so the click is handled below. Before Chrome 116 it cannot be.
  chrome.sidePanel.setPanelBehavior({openPanelOnActionClick: !chrome.sidePanel.open}).catch(console.error);
  start(false);
});

chrome.runtime.onStartup.addListener(() => start(true));

// The click is the learner's request to read this page: it grants `activeTab`, which sites without their own
// adapter rely on. `open` must be called straight from the gesture.
chrome.action?.onClicked.addListener(tab => {
  chrome.sidePanel.open?.({windowId: tab.windowId}).catch(console.error);
});

const TRIGGERS: Record<string, ReminderTrigger> = {
  [REMINDER_ALARM]: 'daily',
  [STREAK_SAVER_ALARM]: 'streak',
  [SNOOZE_ALARM]: 'snooze',
};

chrome.alarms.onAlarm.addListener(alarm => {
  if (alarm.name === REVIEW_REFRESH_ALARM) {
    void scheduleRefreshAlarm().catch(fail);
    void badge.now();
    return;
  }
  const trigger = TRIGGERS[alarm.name];
  if (trigger) void runReminder(trigger, alarm.scheduledTime, chromeReminderEnv).catch(fail);
});

// Pages send this after saving study data. No response is sent.
chrome.runtime.onMessage.addListener(message => {
  if ((message as {type?: unknown} | null)?.type === REVIEW_CHANGED_MESSAGE) badge.soon();
});

chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== 'local') return;
  if (REVIEW_SETTINGS_KEY in changes || REMINDER_SETTINGS_KEY in changes) badge.soon();
  if (REMINDER_SETTINGS_KEY in changes) void scheduleReminders().catch(fail);
});

// The notifications API exists only once the optional permission is granted. Listeners are registered at the top
// level so a click wakes the worker; when the permission is granted later, they are added then.
let listening = false;
function listenToNotifications() {
  if (listening || !chrome.notifications?.onClicked) return;
  listening = true;
  chrome.notifications.onClicked.addListener(id => {
    if (id === REMINDER_NOTIFICATION) void onReminderClicked().catch(fail);
  });
  chrome.notifications.onButtonClicked.addListener((id, button) => {
    if (id !== REMINDER_NOTIFICATION) return;
    void (button === 0 ? onReminderClicked() : onReminderSnoozed()).catch(fail);
  });
}
listenToNotifications();
chrome.permissions.onAdded.addListener(listenToNotifications);
