/**
 * Studio settings → Reminders: the toolbar badge and the opt-in daily review notification.
 * See docs/plans/global-review-and-reminders.md §4.
 */
import {useEffect, useState} from 'react';
import {ALL_DAYS, remindersPaused, streakSaverTime} from '../../../backend/domain/reminders.ts';
import type {ReminderSettings} from '../../../backend/domain/reminders.ts';
import {extensionApi} from '../../../backend/platform/extension-api.ts';
import {
  loadReminderLog,
  loadReminderSettings,
  resumeReminders,
  saveReminderSettings,
} from '../../../backend/database/review-day.ts';

const DAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const NOTIFICATIONS = {permissions: ['notifications']};

export function ReminderSettingsFields() {
  const [settings, setSettings] = useState<ReminderSettings | null>(null);
  const [paused, setPaused] = useState(false);
  const [notice, setNotice] = useState('');
  useEffect(() => {
    void loadReminderSettings().then(setSettings);
    void loadReminderLog().then(log => setPaused(remindersPaused(log)));
  }, []);
  if (!settings) return null;

  async function update(patch: Partial<ReminderSettings>) {
    setSettings(current => current && {...current, ...patch});
    await saveReminderSettings(patch);
  }

  function toggleReminder(on: boolean) {
    setNotice('');
    if (!on) {
      void update({enabled: false});
      return;
    }
    // Must be requested during the click, before anything is awaited.
    const request = extensionApi()?.permissions?.request?.(NOTIFICATIONS);
    if (!request) {
      setNotice('Notifications are not available here.');
      return;
    }
    void request
      .then(granted => {
        if (granted) void update({enabled: true});
        else setNotice('Chrome did not allow notifications, so the reminder stays off.');
      })
      .catch(() => setNotice('Chrome did not allow notifications, so the reminder stays off.'));
  }

  function toggleDay(day: number, on: boolean) {
    const days = on ? [...settings!.days, day].sort((a, b) => a - b) : settings!.days.filter(item => item !== day);
    if (!days.length) {
      setNotice('Keep at least one day, or turn the reminder off.');
      return;
    }
    setNotice('');
    void update({days});
  }

  const saver = streakSaverTime(settings.time);
  const off = !settings.enabled;
  return (
    <div className="studio-appearance studio-reminders" data-reminder-settings="">
      <div>
        <strong>Reminders</strong>
        <p>Worked out and shown on this device. Nothing is sent anywhere.</p>
      </div>
      <div className="tw:flex tw:flex-col tw:gap-2">
        <label className="tw:flex tw:items-center tw:gap-2 tw:text-sm">
          <input
            id="review-badge"
            type="checkbox"
            checked={settings.badge}
            onChange={event => void update({badge: event.currentTarget.checked})}
          />{' '}
          Show due count on the toolbar icon
        </label>
        <div className="tw:flex tw:flex-wrap tw:items-center tw:gap-3">
          <label className="tw:flex tw:items-center tw:gap-2 tw:text-sm">
            <input
              id="reminder-enabled"
              type="checkbox"
              checked={settings.enabled}
              onChange={event => toggleReminder(event.currentTarget.checked)}
            />{' '}
            Daily review reminder
          </label>
          <label className="tw:flex tw:items-center tw:gap-2 tw:text-sm">
            at
            <input
              id="reminder-time"
              type="time"
              value={settings.time}
              disabled={off}
              required
              onChange={event => {
                const time = event.currentTarget.value;
                if (time) void update({time});
              }}
            />
          </label>
        </div>
        <fieldset className="studio-reminder-days" disabled={off}>
          <legend className="tw:sr-only">Days</legend>
          {ALL_DAYS.map(day => (
            <label key={day} title={DAY_NAMES[day]}>
              <input
                id={'reminder-day-' + day}
                type="checkbox"
                aria-label={DAY_NAMES[day]}
                checked={settings.days.includes(day)}
                onChange={event => toggleDay(day, event.currentTarget.checked)}
              />
              <span aria-hidden="true">{DAY_NAMES[day].slice(0, 2)}</span>
            </label>
          ))}
        </fieldset>
        <label className="tw:flex tw:items-center tw:gap-2 tw:text-sm">
          <input
            id="reminder-streak-saver"
            type="checkbox"
            checked={settings.streakSaver}
            disabled={off || !saver}
            onChange={event => void update({streakSaver: event.currentTarget.checked})}
          />
          {saver
            ? `Streak saver at ${saver} if the reminder was missed`
            : 'Streak saver (needs a reminder before 21:30)'}
        </label>
        <label className="tw:flex tw:items-center tw:gap-2 tw:text-sm">
          <input
            id="reminder-titles"
            type="checkbox"
            checked={settings.showTitles}
            disabled={off}
            onChange={event => void update({showTitles: event.currentTarget.checked})}
          />{' '}
          Name lectures in the notification
        </label>
        {paused && settings.enabled && (
          <p data-reminders-paused="">
            Reminders were ignored for a while, so they now come once a week.{' '}
            <button type="button" onClick={() => void resumeReminders().then(() => setPaused(false))}>
              Remind me daily again
            </button>
          </p>
        )}
        {notice && <p role="status">{notice}</p>}
      </div>
    </div>
  );
}
