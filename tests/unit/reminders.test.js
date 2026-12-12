// Europe/London has DST changes on 2026-03-29 and 2026-10-25. Set before any Date is made.
process.env.TZ = 'Europe/London';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_REMINDER_SETTINGS,
  EMPTY_REMINDER_LOG,
  badgeText,
  decideReminder,
  nextBadgeRefresh,
  nextReminderAt,
  noteReminderClicked,
  noteReminderShown,
  normalizeReminderLog,
  normalizeReminderSettings,
  reminderButtons,
  reminderLanguage,
  settleReminderLog,
  streakSaverAt,
  streakSaverTime,
} from '../../src/extension/backend/domain/reminders.ts';
import {createBadgeRefresher, refreshBadge} from '../../src/extension/backend/worker/review-badge.ts';
import {runReminder, studiedOn} from '../../src/extension/backend/worker/reminders.ts';

const HOUR = 3_600_000;

test('badge text: empty when nothing is due, capped at 99+', () => {
  assert.equal(badgeText(0), '');
  assert.equal(badgeText(-3), '');
  assert.equal(badgeText(Number.NaN), '');
  assert.equal(badgeText(1), '1');
  assert.equal(badgeText(99), '99');
  assert.equal(badgeText(100), '99+');
});

test('reminder settings: badge on and reminder off by default, stored values read defensively', () => {
  const defaults = {
    enabled: false,
    time: '19:00',
    days: [0, 1, 2, 3, 4, 5, 6],
    streakSaver: true,
    badge: true,
    showTitles: false,
  };
  assert.deepEqual(DEFAULT_REMINDER_SETTINGS, defaults);
  assert.deepEqual(normalizeReminderSettings(undefined), defaults);
  assert.deepEqual(normalizeReminderSettings([false]), defaults);
  assert.deepEqual(normalizeReminderSettings({badge: 'no', time: '25:00', days: 'all', enabled: 1}), defaults);
  assert.deepEqual(
    normalizeReminderSettings({enabled: true, time: '07:30', days: [5, 1, 1, 9, 2.5, -1], badge: false}),
    {...defaults, enabled: true, time: '07:30', days: [1, 5], badge: false},
  );
  assert.deepEqual(normalizeReminderSettings({days: []}).days, [], 'no days is kept: the reminder never fires');
});

test('refresh alarm: within the hour, or just after local midnight when that comes first', () => {
  const noon = new Date(2026, 11, 8, 12).getTime();
  assert.equal(nextBadgeRefresh(noon), noon + HOUR);
  const late = new Date(2026, 11, 8, 23, 40).getTime();
  assert.equal(nextBadgeRefresh(late), new Date(2026, 11, 9).getTime() + 5_000);
});

test('refreshBadge shows the due count, or nothing when the badge is off', async () => {
  const shown = [];
  const deps = (enabled, count) => ({
    enabled: async () => enabled,
    count: async () => count,
    show: async text => {
      shown.push(text);
    },
  });
  await refreshBadge(deps(true, 14));
  await refreshBadge(deps(true, 0));
  await refreshBadge(deps(true, 250));
  let counted = false;
  await refreshBadge({
    ...deps(false, 5),
    count: async () => {
      counted = true;
      return 5;
    },
  });
  assert.deepEqual(shown, ['14', '', '99+', '']);
  assert.equal(counted, false, 'no deck is built while the badge is off');
});

test('badge refresher: a burst costs one refresh, and a change during a refresh is not lost', async () => {
  let calls = 0;
  let release;
  const refresher = createBadgeRefresher(async () => {
    calls++;
    if (calls === 1)
      await new Promise(resolve => {
        release = resolve;
      });
  }, 10);

  refresher.soon();
  refresher.soon();
  refresher.soon();
  await new Promise(resolve => setTimeout(resolve, 30));
  assert.equal(calls, 1, 'debounced into one refresh');

  const pending = refresher.now(); // arrives while the first one runs
  refresher.now();
  release();
  await pending;
  assert.equal(calls, 2, 'one more run afterwards, not one per request');
});

test('badge refresher: a failed refresh does not stop later ones', async () => {
  let calls = 0;
  const warn = console.warn;
  console.warn = () => {};
  try {
    const refresher = createBadgeRefresher(async () => {
      calls++;
      if (calls === 1) throw new Error('IndexedDB closed');
    }, 0);
    await refresher.now();
    await refresher.now();
  } finally {
    console.warn = warn;
  }
  assert.equal(calls, 2);
});

// ---------------------------------------------------------------------------------------------------------
// Daily reminder (Phase D)

const at = (y, m, d, h = 0, min = 0) => new Date(y, m - 1, d, h, min).getTime();
const on = (patch = {}) => ({...DEFAULT_REMINDER_SETTINGS, enabled: true, ...patch});
const TUE = at(2026, 12, 8, 19); // Tuesday 8 Dec 2026, 19:00

test('next reminder: today if still ahead, else the next chosen weekday', () => {
  assert.equal(nextReminderAt(on(), at(2026, 12, 8, 12)), TUE);
  assert.equal(nextReminderAt(on(), TUE), at(2026, 12, 9, 19), 'strictly after now');
  assert.equal(nextReminderAt(on({days: [1]}), TUE), at(2026, 12, 14, 19), 'next Monday');
  assert.equal(nextReminderAt(on({days: [2]}), TUE + 1), at(2026, 12, 15, 19), 'a week later on the same weekday');
  assert.equal(nextReminderAt(on({enabled: false}), TUE), null);
  assert.equal(nextReminderAt(on({days: []}), TUE), null);
});

test('next reminder: stays at 19:00 local across both DST changes', () => {
  const spring = nextReminderAt(on(), at(2026, 3, 28, 20));
  assert.equal(new Date(spring).getHours(), 19);
  assert.equal(new Date(spring).getDate(), 29);
  assert.equal(spring - at(2026, 3, 28, 19), 23 * 3_600_000, 'the spring-forward day is 23 hours long');
  const autumn = nextReminderAt(on(), at(2026, 10, 24, 20));
  assert.equal(new Date(autumn).getHours(), 19);
  assert.equal(autumn - at(2026, 10, 24, 19), 25 * 3_600_000, 'the fall-back day is 25 hours long');
});

test('streak saver: two and a half hours after the reminder, never past midnight', () => {
  assert.equal(streakSaverAt(TUE), at(2026, 12, 8, 21, 30));
  assert.equal(streakSaverAt(at(2026, 12, 8, 22)), null);
  assert.equal(streakSaverTime('19:00'), '21:30');
  assert.equal(streakSaverTime('21:29'), '23:59');
  assert.equal(streakSaverTime('21:30'), null);
});

function input(patch = {}) {
  return {
    trigger: 'daily',
    now: TUE,
    scheduledFor: TUE,
    settings: on(),
    log: {...EMPTY_REMINDER_LOG},
    due: 14,
    lectureTitles: ['Hash Maps', 'Graph Basics', 'Heaps'],
    minutes: 6,
    weakOpen: 0,
    goalMet: false,
    goalRemaining: 10,
    streak: {current: 0, atRisk: false},
    lastStudiedAt: TUE - 86_400_000,
    motivation: true,
    language: 'hinglish',
    ...patch,
  };
}
const reason = patch => decideReminder(input(patch)).reason;

test('reminder: shows due cards in Hinglish by default', () => {
  assert.deepEqual(decideReminder(input()), {
    show: true,
    kind: 'due',
    title: '14 cards due hain',
    body: '3 lectures se · ~6 min ka kaam',
  });
});

test('reminder: every skip rule', () => {
  const today = '2026-12-08';
  assert.equal(reason({settings: on({enabled: false})}), 'disabled');
  assert.equal(reason({settings: on({days: [0, 1, 3, 4, 5, 6]})}), 'day-off');
  assert.equal(reason({log: {...EMPTY_REMINDER_LOG, snoozeUntil: TUE + 60_000}}), 'snoozed');
  assert.equal(reason({log: {...EMPTY_REMINDER_LOG, lastShownDay: today}}), 'already-shown');
  assert.equal(reason({goalMet: true}), 'goal-met');
  assert.equal(reason({lastStudiedAt: TUE - 3_600_000}), 'studying');
  assert.equal(reason({due: 0}), 'nothing-due');
  assert.equal(reason({now: TUE + 3 * 3_600_000 + 1}), 'late', 'Chrome was closed at 19:00 and opened after 22:00');
  assert.equal(decideReminder(input({now: TUE + 2 * 3_600_000})).show, true, 'a fire up to 3 hours late still shows');
});

test('reminder: weak topics when nothing is due, then a streak at risk', () => {
  assert.equal(decideReminder(input({due: 0, weakOpen: 2})).title, '2 weak topics wait kar rahe hain');
  const streak = decideReminder(input({due: 0, streak: {current: 9, atRisk: true}, goalRemaining: 4}));
  assert.deepEqual(streak, {
    show: true,
    kind: 'streak',
    title: '🔥 9 din ka streak khatre mein',
    body: 'Bas 4 reviews aur, streak bach jayega',
  });
  assert.equal(
    reason({due: 0, streak: {current: 9, atRisk: true}, motivation: false}),
    'nothing-due',
    'no streak talk with motivation off',
  );
  assert.equal(
    reason({due: 0, streak: {current: 2, atRisk: true}}),
    'nothing-due',
    'streaks under 3 days are not chased',
  );
});

test('reminder: fatigue reminds every other day after 3 ignored, weekly after 7', () => {
  const log = (ignoredInRow, lastShownDay) => ({...EMPTY_REMINDER_LOG, ignoredInRow, lastShownDay});
  assert.equal(decideReminder(input({log: log(2, '2026-12-07')})).show, true);
  assert.equal(reason({log: log(3, '2026-12-07')}), 'fatigue');
  assert.equal(decideReminder(input({log: log(3, '2026-12-06')})).show, true);
  assert.equal(reason({log: log(7, '2026-12-02')}), 'fatigue');
  assert.equal(decideReminder(input({log: log(7, '2026-12-01')})).show, true);
});

test('ignored reminders are counted once the day is over; a click or a review resets the run', () => {
  const shown = {...EMPTY_REMINDER_LOG, lastShownDay: '2026-12-07', ignoredInRow: 2};
  const never = () => false;
  const ignored = settleReminderLog(shown, '2026-12-08', never);
  assert.equal(ignored.ignoredInRow, 3);
  assert.equal(settleReminderLog(ignored, '2026-12-09', never), ignored, 'each shown day is counted once');
  assert.equal(settleReminderLog(shown, '2026-12-07', never), shown, 'not before the day is over');
  assert.equal(
    settleReminderLog(shown, '2026-12-08', day => day === '2026-12-07').ignoredInRow,
    0,
    'reviewed that day',
  );
  assert.equal(
    settleReminderLog({...shown, lastClickedDay: '2026-12-07'}, '2026-12-08', never).ignoredInRow,
    0,
    'clicked',
  );
  assert.equal(noteReminderClicked({...shown, snoozeUntil: 5}, TUE).ignoredInRow, 0);
});

test('streak saver: only when the evening reminder was ignored and a 3+ day streak would end', () => {
  const saver = at(2026, 12, 8, 21, 30);
  const shownToday = {...EMPTY_REMINDER_LOG, lastShownDay: '2026-12-08'};
  const base = {
    trigger: 'streak',
    now: saver,
    scheduledFor: saver,
    log: shownToday,
    streak: {current: 5, atRisk: true},
    goalRemaining: 3,
  };
  assert.deepEqual(decideReminder(input(base)), {
    show: true,
    kind: 'streak',
    title: '🔥 5 din ka streak khatre mein',
    body: 'Bas 3 reviews aur, streak bach jayega',
  });
  assert.equal(reason({...base, settings: on({streakSaver: false})}), 'streak-saver-off');
  assert.equal(reason({...base, log: {...shownToday, lastClickedDay: '2026-12-08'}}), 'daily-not-ignored');
  assert.equal(reason({...base, log: EMPTY_REMINDER_LOG}), 'daily-not-ignored', 'no evening reminder today');
  assert.equal(reason({...base, log: {...shownToday, streakShownDay: '2026-12-08'}}), 'already-shown');
  assert.equal(reason({...base, streak: {current: 2, atRisk: true}}), 'streak-safe');
  assert.equal(reason({...base, motivation: false}), 'streak-safe');
  assert.equal(reason({...base, goalMet: true}), 'streak-safe');
});

test('snooze: comes back once, unless the learner already clicked today', () => {
  const later = TUE + 3_600_000;
  const log = {...EMPTY_REMINDER_LOG, lastShownDay: '2026-12-08', snoozeUntil: later};
  assert.equal(decideReminder(input({trigger: 'snooze', now: later, scheduledFor: later, log})).show, true);
  assert.equal(
    reason({trigger: 'snooze', now: later, scheduledFor: later, log: {...log, lastClickedDay: '2026-12-08'}}),
    'clicked',
  );
});

test('copy: three languages, singulars, and lecture names only when allowed', () => {
  assert.deepEqual(decideReminder(input({language: 'english'})), {
    show: true,
    kind: 'due',
    title: '14 cards due',
    body: 'From 3 lectures · about 6 min',
  });
  assert.deepEqual(decideReminder(input({language: 'hindi'})), {
    show: true,
    kind: 'due',
    title: '14 कार्ड रिव्यू के लिए बाकी',
    body: '3 लेक्चर से · लगभग 6 मिनट का काम',
  });
  const one = decideReminder(input({due: 1, lectureTitles: ['Heaps'], minutes: 1, language: 'english'}));
  assert.equal(one.title, '1 card due');
  assert.equal(one.body, 'From 1 lecture · about 1 min');
  assert.equal(decideReminder(input({due: 1, lectureTitles: ['Heaps']})).title, '1 card due hai');
  assert.equal(
    decideReminder(input({settings: on({showTitles: true})})).body,
    'Hash Maps, Graph Basics +1 · ~6 min ka kaam',
  );
  assert.equal(decideReminder(input({language: 'english', due: 0, weakOpen: 1})).title, '1 weak topic is waiting');
  assert.deepEqual(reminderButtons('english'), ['Review now', 'Snooze 1 hr']);
  assert.deepEqual(reminderButtons('hinglish'), ['Abhi review karo', '1 ghante baad']);
});

test('notification language: the lecture rated most recently, else Hinglish', () => {
  assert.equal(reminderLanguage([]), 'hinglish');
  assert.equal(reminderLanguage([{language: 'english', lastStudiedAt: 0}]), 'hinglish');
  assert.equal(
    reminderLanguage([
      {language: 'english', lastStudiedAt: 5},
      {language: 'hindi', lastStudiedAt: 9},
    ]),
    'hindi',
  );
});

test('reminder log: read defensively', () => {
  assert.deepEqual(normalizeReminderLog(null), EMPTY_REMINDER_LOG);
  assert.deepEqual(
    normalizeReminderLog({lastShownDay: 'today', ignoredInRow: -2, snoozeUntil: 'x'}),
    EMPTY_REMINDER_LOG,
  );
  assert.equal(noteReminderShown(EMPTY_REMINDER_LOG, 'streak', TUE).streakShownDay, '2026-12-08');
});

test('studiedOn reads today and past days from progress', () => {
  const state = {
    today: {day: '2026-12-08', reviews: 0},
    days: [
      {day: '2026-12-07', reviews: 4},
      {day: '2026-12-06', reviews: 0},
    ],
  };
  assert.equal(studiedOn(state, '2026-12-08'), false);
  assert.equal(studiedOn(state, '2026-12-07'), true);
  assert.equal(studiedOn(state, '2026-12-06'), false);
  assert.equal(studiedOn(state, '2026-12-01'), false);
});

function fakeEnv({now = TUE, canNotify = true, snapshot = {}} = {}) {
  const calls = {notified: [], logs: [], alarms: []};
  const base = input();
  return {
    calls,
    env: {
      now: () => now,
      snapshot: async () => ({settings: base.settings, log: base.log, input: base, ...snapshot}),
      canNotify: async () => canNotify,
      notify: async (title, body, language) => {
        calls.notified.push({title, body, language});
      },
      saveLog: async log => {
        calls.logs.push(log);
      },
      alarm: async (name, when) => {
        calls.alarms.push([name, when]);
      },
    },
  };
}

test("runReminder: shows, logs the day, schedules tomorrow and tonight's streak saver", async () => {
  const {env, calls} = fakeEnv();
  const decision = await runReminder('daily', TUE, env);
  assert.equal(decision.show, true);
  assert.deepEqual(calls.notified, [
    {title: '14 cards due hain', body: '3 lectures se · ~6 min ka kaam', language: 'hinglish'},
  ]);
  assert.equal(calls.logs.at(-1).lastShownDay, '2026-12-08');
  assert.deepEqual(calls.alarms, [
    ['review-reminder', at(2026, 12, 9, 19)],
    ['review-streak-saver', at(2026, 12, 8, 21, 30)],
  ]);
});

test('runReminder: a skip is logged with its reason and still schedules tomorrow', async () => {
  const {env, calls} = fakeEnv({snapshot: {input: {...input(), goalMet: true}}});
  assert.equal((await runReminder('daily', TUE, env)).reason, 'goal-met');
  assert.deepEqual(calls.notified, []);
  assert.equal(calls.logs.at(-1).lastSkip, 'daily:goal-met');
  assert.deepEqual(calls.alarms, [
    ['review-reminder', at(2026, 12, 9, 19)],
    ['review-streak-saver', null],
  ]);
});

test('runReminder: nothing is shown once the notification permission is removed', async () => {
  const {env, calls} = fakeEnv({canNotify: false});
  assert.equal((await runReminder('daily', TUE, env)).reason, 'no-permission');
  assert.deepEqual(calls.notified, []);
});

test('runReminder: a streak saver run does not reschedule the daily alarm', async () => {
  const saver = at(2026, 12, 8, 21, 30);
  const log = {...EMPTY_REMINDER_LOG, lastShownDay: '2026-12-08'};
  const {env, calls} = fakeEnv({now: saver, snapshot: {log, input: {...input(), streak: {current: 4, atRisk: true}}}});
  assert.equal((await runReminder('streak', saver, env)).kind, 'streak');
  assert.deepEqual(calls.alarms, []);
  assert.equal(calls.logs.at(-1).streakShownDay, '2026-12-08');
});

// ------------------------------------------------------------------------------------------------ exam mode

const {reminderTarget} = await import('../../src/extension/backend/domain/reminders.ts');
const {loadExamReminder} = await import('../../src/extension/backend/study/exam-data.ts');
const {createExam, planExam, addDays} = await import('../../src/extension/backend/domain/exam-plan.ts');

const osExam = (patch = {}) => ({id: 'os', title: 'OS exam', daysLeft: 5, planMinutes: 70, ...patch});

test("reminder: an exam ahead leads with the countdown and today's plan", () => {
  assert.deepEqual(decideReminder(input({exam: osExam()})), {
    show: true,
    kind: 'exam',
    title: 'OS exam: 5 din bache',
    body: 'Aaj ka plan 70 min · 14 cards due hain',
  });
  assert.deepEqual(decideReminder(input({exam: osExam({daysLeft: 1, planMinutes: 0}), language: 'english'})), {
    show: true,
    kind: 'exam',
    title: 'OS exam is tomorrow',
    body: '14 cards due',
  });
  assert.equal(decideReminder(input({exam: osExam(), language: 'hindi'})).title, 'OS exam: 5 दिन बाकी');
  // The review goal is met but the plan is not done: still remind. Nothing left anywhere: the usual skip.
  assert.equal(decideReminder(input({exam: osExam(), goalMet: true})).kind, 'exam');
  assert.equal(reason({exam: osExam({planMinutes: 0}), goalMet: true}), 'goal-met');
  assert.equal(reason({exam: osExam({planMinutes: 0}), due: 0}), 'nothing-due');
  // Rules that protect the learner still apply.
  assert.equal(reason({exam: osExam(), lastStudiedAt: TUE - 60_000}), 'studying');
  assert.equal(reason({exam: osExam(), settings: {...on(), enabled: false}}), 'disabled');
  // The streak saver stays about the streak.
  const streak = input({
    trigger: 'streak',
    exam: osExam(),
    streak: {current: 5, atRisk: true},
    log: {...EMPTY_REMINDER_LOG, lastShownDay: '2026-12-08'},
  });
  assert.equal(decideReminder(streak).kind, 'streak');
});

test('reminder: exam day is a short "all the best", even with the goal met or nothing due', () => {
  const examDay = osExam({daysLeft: 0, planMinutes: 0});
  assert.deepEqual(decideReminder(input({exam: examDay, goalMet: true, due: 0})), {
    show: true,
    kind: 'exam-day',
    title: 'All the best! 🍀',
    body: 'OS exam aaj hai. Halka sa revision, aur tension mat lo.',
  });
  assert.equal(
    decideReminder(input({exam: examDay, language: 'english'})).body,
    'OS exam is today. A light revision, then go in calm.',
  );
  assert.equal(reason({exam: examDay, log: {...EMPTY_REMINDER_LOG, lastShownDay: '2026-12-08'}}), 'already-shown');
  assert.equal(
    reason({exam: examDay, trigger: 'snooze', due: 0, weakOpen: 0}),
    'nothing-due',
    'only the daily run wishes luck',
  );
  assert.match(
    decideReminder(input({exam: osExam({title: 'Semester 5 · Operating Systems and Computer Networks'})})).title,
    /^Semester 5 · Operating Systems and Comp…: 5 din bache$/,
  );
});

test("exam reminder: plan button, and a click opens that exam's plan only on the day it was shown", () => {
  assert.deepEqual(reminderButtons('hinglish', 'exam'), ['Aaj ka plan dekho', '1 ghante baad']);
  assert.deepEqual(reminderButtons('english', 'exam-day'), ["Open today's plan", 'Snooze 1 hr']);
  assert.deepEqual(reminderButtons('english', 'due'), ['Review now', 'Snooze 1 hr']);
  const shown = noteReminderShown(EMPTY_REMINDER_LOG, 'daily', TUE, 'os');
  assert.equal(shown.examId, 'os');
  assert.deepEqual(reminderTarget(shown, TUE), {mode: 'exam', examId: 'os'});
  assert.deepEqual(reminderTarget(shown, TUE + 86_400_000), {mode: 'review'}, 'a stale log opens Review all');
  assert.equal(noteReminderShown(shown, 'streak', TUE).examId, 'os', 'the streak saver keeps it');
  assert.equal(noteReminderShown(shown, 'daily', TUE).examId, null);
  assert.equal(normalizeReminderLog({examId: 'os'}).examId, 'os');
  assert.equal(normalizeReminderLog({examId: 5}).examId, null);
});

test('runReminder: an exam reminder sends its kind and logs the exam', async () => {
  const {env, calls} = fakeEnv({snapshot: {input: input({exam: osExam()})}});
  const kinds = [];
  const notify = env.notify;
  env.notify = async (title, body, language, kind) => {
    kinds.push(kind);
    await notify(title, body, language);
  };
  await runReminder('daily', TUE, env);
  assert.deepEqual(kinds, ['exam']);
  assert.equal(calls.logs.at(-1).examId, 'os');
});

test("loadExamReminder: nearest exam, minutes left of today's plan, null without an exam", async () => {
  const today = '2026-12-08';
  const os = createExam({title: 'OS exam', examDay: addDays(today, 5), lectureIds: ['a', 'b']}, TUE, 'os');
  const later = createExam({title: 'DBMS', examDay: addDays(today, 9), lectureIds: ['c']}, TUE, 'db');
  const done = createExam({title: 'Old', examDay: addDays(today, -2), lectureIds: ['c']}, TUE, 'old');
  const deps = (exams, stored) => ({
    exams: async () => exams,
    lectures: async () => [],
    playlists: async () => [],
    examDay: async () => stored,
    readParts: async () => [],
  });

  assert.equal(await loadExamReminder(0, TUE, deps([])), null);
  assert.equal(await loadExamReminder(0, TUE, deps([done])), null);
  assert.equal(
    await loadExamReminder(0, TUE, {
      ...deps([os]),
      exams: async () => {
        throw new Error('broken');
      },
    }),
    null,
  );

  const fresh = await loadExamReminder(0, TUE, deps([later, os, done]));
  const plan = planExam(
    os,
    ['a', 'b'].map(videoId => ({
      videoId,
      title: videoId,
      duration: 0,
      watchedThrough: 0,
      noteSections: 0,
      weakTopics: 0,
      cards: 0,
      reviewedCards: 0,
      masteredCards: 0,
    })),
    TUE,
  );
  const todays = plan.days.find(day => day.day === today);
  assert.deepEqual(fresh, {id: 'os', title: 'OS exam', daysLeft: 5, planMinutes: todays.minutes});
  assert.ok(fresh.planMinutes > 0);

  // Today's frozen list wins, and ticked tasks are not counted.
  const stored = {
    examId: 'os',
    day: today,
    tasks: [
      {kind: 'mock', minutes: 30},
      {kind: 'watch', videoId: 'a', title: 'A', from: 0, to: 600, minutes: 12},
    ],
    ticked: ['mock'],
  };
  assert.equal((await loadExamReminder(0, TUE, deps([os], stored))).planMinutes, 12);

  const examDay = createExam({title: 'Today', examDay: today, lectureIds: ['a']}, TUE, 'td');
  assert.deepEqual(
    await loadExamReminder(0, TUE, {
      ...deps([examDay]),
      lectures: async () => {
        throw new Error('not needed');
      },
    }),
    {id: 'td', title: 'Today', daysLeft: 0, planMinutes: 0},
  );
});
