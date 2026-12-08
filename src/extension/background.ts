import {REMINDER_SETTINGS_KEY, REVIEW_CHANGED_MESSAGE, REVIEW_REFRESH_ALARM} from '../domain/reminders.ts';
import {REVIEW_SETTINGS_KEY} from '../domain/global-review.ts';
import {createBadgeRefresher, refreshBadge, scheduleRefreshAlarm} from './review-badge.ts';

const badge = createBadgeRefresher(() => refreshBadge());

function start() {
  void scheduleRefreshAlarm().catch(console.error);
  void badge.now();
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.sidePanel.setPanelBehavior({openPanelOnActionClick: true}).catch(console.error);
  start();
});

chrome.runtime.onStartup.addListener(start);

chrome.alarms.onAlarm.addListener(alarm => {
  if (alarm.name !== REVIEW_REFRESH_ALARM) return;
  void scheduleRefreshAlarm().catch(console.error);
  void badge.now();
});

// Pages send this after saving study data. No response is sent.
chrome.runtime.onMessage.addListener(message => {
  if ((message as {type?: unknown} | null)?.type === REVIEW_CHANGED_MESSAGE) badge.soon();
});

// Review size or the badge toggle changed in Study Studio settings.
chrome.storage.onChanged.addListener((changes, area) => {
  if (area === 'local' && (REVIEW_SETTINGS_KEY in changes || REMINDER_SETTINGS_KEY in changes)) badge.soon();
});
