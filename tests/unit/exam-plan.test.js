import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_DAILY_MINUTES,
  MOCK_MINUTES,
  addDays,
  capDueForExam,
  checkToday,
  createExam,
  examFocusLectures,
  examFor,
  markRevised,
  normalizeExam,
  normalizeExams,
  planExam,
  readiness,
  revisionMinutes,
  studyDaysUntil,
  taskKey,
  todaysTasks,
  toggleTick,
  upcomingSyllabus,
} from '../../src/extension/backend/domain/exam-plan.ts';
import {dayKey} from '../../src/extension/backend/domain/gamification/days.ts';
import {localMidnight} from '../../src/extension/backend/domain/review-schedule.ts';

// Tuesday 8 December 2026, noon local time.
const NOW = new Date(2026, 11, 8, 12).getTime();
const TODAY = dayKey(new Date(NOW));
const inDays = n => addDays(TODAY, n);

function lecture(videoId, patch = {}) {
  return {
    videoId,
    title: videoId.toUpperCase(),
    duration: 3600,
    watchedThrough: 0,
    noteSections: 0,
    cards: 0,
    reviewedCards: 0,
    masteredCards: 0,
    weakTopics: 0,
    ...patch,
  };
}
const watched = (videoId, patch = {}) => lecture(videoId, {watchedThrough: 3600, noteSections: 6, cards: 20, ...patch});
const exam = (patch = {}) =>
  createExam({title: 'Sem 5 OS', examDay: inDays(10), lectureIds: ['a', 'b', 'c'], ...patch}, NOW, 'e1');
const tasksOf = (plan, kind) => plan.days.flatMap(day => day.tasks).filter(task => task.kind === kind);

// ------------------------------------------------------------------------------------------------ settings

test('exams are read defensively', () => {
  assert.equal(normalizeExam({id: 'x', examDay: '14-03-2027'}), undefined);
  assert.equal(normalizeExam({examDay: '2027-03-14'}), undefined);
  const read = normalizeExam({
    id: 'x',
    examDay: '2027-03-14',
    lectureIds: ['a', 'a', 3, 'b'],
    dailyMinutes: 5,
    studyDays: [1, 9, 1, 'x'],
    revised: {a: 7, zz: 1, b: -1},
    title: '  ',
  });
  assert.deepEqual(read, {
    id: 'x',
    title: 'Exam',
    examDay: '2027-03-14',
    lectureIds: ['a', 'b'],
    dailyMinutes: DEFAULT_DAILY_MINUTES,
    studyDays: [1],
    revised: {a: 2},
    createdAt: 0,
  });
  assert.deepEqual(normalizeExam({id: 'x', examDay: '2027-03-14', studyDays: []}).studyDays, [0, 1, 2, 3, 4, 5, 6]);
  assert.deepEqual(
    normalizeExams([{id: 'x', examDay: '2027-03-14'}, {id: 'x', examDay: '2027-03-15'}, null]).map(e => e.examDay),
    ['2027-03-14'],
  );
  assert.throws(() => createExam({title: 'Bad', examDay: 'soon', lectureIds: []}, NOW, 'e'));
});

test('marking a revision round only moves forward', () => {
  const start = exam();
  const once = markRevised(start, 'a', 1);
  assert.equal(once.revised.a, 1);
  assert.equal(markRevised(once, 'a', 1), once);
  assert.equal(markRevised(once, 'zz', 1), once);
  assert.equal(markRevised(once, 'a', 3), once);
  assert.equal(markRevised(once, 'a', 2).revised.a, 2);
});

test('study days run from today up to the day before the exam, on chosen weekdays', () => {
  assert.deepEqual(studyDaysUntil({examDay: inDays(3), studyDays: [0, 1, 2, 3, 4, 5, 6]}, NOW), [
    TODAY,
    inDays(1),
    inDays(2),
  ]);
  // Today is Tuesday (2): only Saturdays and Sundays.
  assert.deepEqual(studyDaysUntil({examDay: inDays(14), studyDays: [0, 6]}, NOW), [
    inDays(4),
    inDays(5),
    inDays(11),
    inDays(12),
  ]);
  assert.deepEqual(studyDaysUntil({examDay: TODAY, studyDays: [0, 1, 2, 3, 4, 5, 6]}, NOW), []);
});

// ------------------------------------------------------------------------------------------------ plan

test('a comfortable plan: learn in order, revise twice, final day for weak topics and a mock', () => {
  const plan = planExam(exam(), [lecture('a'), lecture('b'), watched('c', {weakTopics: 2})], NOW);
  assert.equal(plan.daysLeft, 10);
  assert.equal(plan.phase, 'learn');
  assert.equal(plan.status, 'on-track');
  assert.equal(plan.days.length, 10);
  assert.ok(plan.days.every(day => day.tasks[0].kind === 'review'));
  assert.deepEqual([...new Set(tasksOf(plan, 'watch').map(task => task.videoId))], ['a', 'b']);
  assert.deepEqual(
    tasksOf(plan, 'revise').map(task => task.videoId + task.round),
    ['a1', 'b1', 'c1', 'a2', 'b2', 'c2'],
  );
  const final = plan.days.at(-1);
  assert.equal(final.kind, 'final');
  assert.equal(final.day, inDays(9));
  assert.deepEqual(
    final.tasks.map(task => task.kind),
    ['review', 'weak', 'mock'],
  );
  assert.ok(plan.days.every(day => day.minutes <= DEFAULT_DAILY_MINUTES));
});

test('long lectures are split across days and resume where the learner stopped', () => {
  const plan = planExam(exam({lectureIds: ['a']}), [lecture('a', {duration: 4 * 3600, watchedThrough: 600})], NOW);
  const parts = tasksOf(plan, 'watch');
  assert.ok(parts.length > 1);
  assert.equal(parts[0].from, 600);
  assert.equal(parts.at(-1).to, 4 * 3600);
  for (let i = 1; i < parts.length; i++) assert.equal(parts[i].from, parts[i - 1].to);
});

test('round 2 is dropped first when time is short, and an overloaded plan still places everything', () => {
  const syllabus = ['a', 'b', 'c', 'd', 'e', 'f'].map(id => lecture(id, {duration: 2 * 3600}));
  const tight = planExam(exam({lectureIds: syllabus.map(l => l.videoId), examDay: inDays(8)}), syllabus, NOW);
  assert.equal(tasksOf(tight, 'revise').filter(task => task.round === 2).length, 0);
  assert.equal(tight.status, 'overloaded');
  assert.ok(tight.minutesPerDay > DEFAULT_DAILY_MINUTES);
  assert.deepEqual(
    tasksOf(tight, 'revise').map(task => task.videoId),
    ['a', 'b', 'c', 'd', 'e', 'f'],
  );
  const watchedSeconds = tasksOf(tight, 'watch').reduce((sum, task) => sum + task.to - task.from, 0);
  assert.equal(watchedSeconds, 6 * 2 * 3600);
});

test('a missed day spreads over the days left instead of piling up', () => {
  const e = exam();
  const syllabus = [lecture('a'), lecture('b'), lecture('c')];
  const before = planExam(e, syllabus, NOW);
  const later = planExam(e, syllabus, NOW + 2 * 86_400_000);
  assert.equal(later.days.length, before.days.length - 2);
  assert.deepEqual(
    tasksOf(later, 'watch')
      .map(t => t.videoId)
      .filter((v, i, a) => a.indexOf(v) === i),
    ['a', 'b', 'c'],
  );
  assert.ok(later.minutesPerDay >= before.minutesPerDay);
});

test('done revision rounds are not planned again', () => {
  const e = markRevised(markRevised(exam(), 'a', 1), 'b', 2);
  const plan = planExam(e, [watched('a'), watched('b'), watched('c')], NOW);
  assert.equal(plan.phase, 'revise');
  assert.deepEqual(
    tasksOf(plan, 'revise').map(task => task.videoId + task.round),
    ['c1', 'a2', 'c2'],
  );
});

test('with fewer than 3 days left there is no final day; weak topics still get a slot', () => {
  const plan = planExam(exam({examDay: inDays(2)}), [watched('a', {weakTopics: 1}), watched('b'), watched('c')], NOW);
  assert.equal(plan.days.length, 2);
  assert.ok(plan.days.every(day => day.kind === 'study'));
  assert.equal(tasksOf(plan, 'mock').length, 0);
  assert.deepEqual(plan.days.at(-1).tasks.at(-1), {kind: 'weak', videoId: 'a', title: 'A', count: 1, minutes: 5});
});

test('exam day and after have no tasks', () => {
  assert.equal(planExam(exam({examDay: TODAY}), [], NOW).phase, 'exam-day');
  const over = planExam(exam({examDay: inDays(-1)}), [], NOW);
  assert.equal(over.phase, 'over');
  assert.equal(over.daysLeft, -1);
  assert.deepEqual(over.days, []);
});

test('the final day stays put as days pass and is shown as the final phase', () => {
  const e = exam({examDay: inDays(3)});
  const first = planExam(e, [watched('a'), watched('b'), watched('c')], NOW);
  assert.equal(first.days.at(-1).kind, 'final');
  assert.equal(first.days.at(-1).tasks.find(t => t.kind === 'mock').minutes, MOCK_MINUTES);
  const last = planExam(e, [watched('a'), watched('b'), watched('c')], NOW + 2 * 86_400_000);
  assert.equal(last.daysLeft, 1);
  assert.equal(last.phase, 'final');
  assert.equal(last.days.length, 1);
  assert.equal(last.days[0].kind, 'final');
  // Revision not done yet comes first on the final day, then the mock.
  assert.deepEqual(
    last.days[0].tasks.map(t => t.kind + (t.round ?? '')),
    ['review', 'revise1', 'revise1', 'revise1', 'mock'],
  );
  // An exam created with only 2 days to go never gets a final day.
  const cram = createExam({title: 'Cram', examDay: inDays(2), lectureIds: ['a']}, NOW, 'c');
  assert.ok(planExam(cram, [watched('a')], NOW + 86_400_000).days.every(day => day.kind === 'study'));
});

test('lectures missing from the library are skipped, and no review block without study material', () => {
  const plan = planExam(exam(), [lecture('a')], NOW);
  assert.deepEqual([...new Set(tasksOf(plan, 'watch').map(t => t.videoId))], ['a']);
  assert.equal(tasksOf(plan, 'review').length, 0);
});

test('revision time scales with the lecture, within bounds', () => {
  assert.equal(revisionMinutes(lecture('a', {duration: 600}), 1), 10);
  assert.equal(revisionMinutes(lecture('a', {duration: 3600}), 1), 15);
  assert.equal(revisionMinutes(lecture('a', {duration: 5 * 3600}), 1), 30);
  assert.equal(revisionMinutes(lecture('a', {duration: 600}), 2), 5);
});

// ------------------------------------------------------------------------------------------------ readiness & today

test('readiness grows with watching, revising, memory and fixing weak topics', () => {
  const e = exam({lectureIds: ['a']});
  const none = readiness(e, [lecture('a', {weakTopics: 3})]);
  const seen = readiness(e, [watched('a', {weakTopics: 3})]);
  const revised = readiness(markRevised(e, 'a', 2), [watched('a', {weakTopics: 3})]);
  const ready = readiness(markRevised(e, 'a', 2), [watched('a', {masteredCards: 20})]);
  assert.ok(none < seen && seen < revised && revised < ready);
  assert.equal(ready, 100);
  assert.equal(readiness(e, []), 0);
});

test("today's list is frozen for the day and its ticks come from real progress", () => {
  const e = exam();
  const syllabus = [lecture('a'), lecture('b'), watched('c')];
  const plan = planExam(e, syllabus, NOW);
  const log = todaysTasks(undefined, plan, NOW);
  assert.equal(log.day, TODAY);
  assert.deepEqual(log.tasks, plan.days[0].tasks);
  assert.equal(todaysTasks({...log, tasks: [{kind: 'mock', minutes: 30}]}, plan, NOW).tasks.length, 1);
  assert.deepEqual(todaysTasks({...log, day: inDays(-1)}, plan, NOW).tasks, plan.days[0].tasks);

  const progressed = [lecture('a', {watchedThrough: 3600}), lecture('b'), watched('c')];
  const checked = checkToday(log.tasks, e, progressed, {reviewLeft: 0});
  assert.ok(checked.filter(item => item.task.kind === 'watch' && item.task.videoId === 'a').every(item => item.done));
  assert.ok(checked.find(item => item.task.kind === 'review').done);
  const revise = {kind: 'revise', videoId: 'c', title: 'C', round: 1, minutes: 15};
  assert.deepEqual(
    checkToday([revise], e, progressed, {reviewLeft: 3}).map(i => i.done),
    [false],
  );
  assert.deepEqual(
    checkToday([revise], markRevised(e, 'c', 1), progressed, {reviewLeft: 3}).map(i => i.done),
    [true],
  );

  // The mock is only done by hand; ticks survive the day and are dropped on the next one.
  const mock = {kind: 'mock', minutes: 30};
  assert.deepEqual(
    checkToday([mock], e, progressed, {reviewLeft: null}).map(i => i.done),
    [false],
  );
  const ticked = toggleTick({...log, tasks: [mock]}, mock);
  assert.deepEqual(ticked.ticked, [taskKey(mock)]);
  assert.deepEqual(
    checkToday([mock], e, progressed, {reviewLeft: null, ticked: ticked.ticked}).map(i => i.done),
    [true],
  );
  assert.deepEqual(todaysTasks(ticked, plan, NOW).ticked, ['mock']);
  assert.deepEqual(todaysTasks({...ticked, tasks: [{kind: 'bogus'}, mock]}, plan, NOW).tasks, [mock]);
  assert.deepEqual(toggleTick(ticked, mock).ticked, []);
  assert.deepEqual(todaysTasks(ticked, plan, NOW + 86_400_000).ticked, []);
  assert.equal(taskKey({kind: 'watch', videoId: 'a', from: 600.4, to: 900, minutes: 6, title: 'A'}), 'watch:a:600');
});

// ------------------------------------------------------------------------------------------------ SRS before an exam

test('cards due after the exam come back on the eve, never before tomorrow', () => {
  const examDay = inDays(5);
  const examStart = localMidnight(new Date(2026, 11, 13).getTime());
  const eve = localMidnight(examStart, -1);
  assert.equal(capDueForExam(localMidnight(NOW, 16), examDay, NOW), eve);
  assert.equal(capDueForExam(localMidnight(NOW, 2), examDay, NOW), localMidnight(NOW, 2));
  // Exam tomorrow: the eve is today, so the card stays where it was.
  assert.equal(capDueForExam(localMidnight(NOW, 8), inDays(1), NOW), localMidnight(NOW, 8));
  // After the exam: no change.
  assert.equal(capDueForExam(localMidnight(NOW, 8), inDays(-1), NOW), localMidnight(NOW, 8));
});

test('the nearest upcoming exam is picked for a lecture', () => {
  const near = exam({examDay: inDays(5)});
  const far = {...exam({examDay: inDays(30)}), id: 'e2'};
  const past = {...exam({examDay: inDays(-2)}), id: 'e3'};
  assert.equal(examFor('a', [far, past, near], NOW), near);
  assert.equal(examFor('zz', [far, near], NOW), undefined);
});

test('Review all focuses on exams in their last 7 days; "Exam only" covers every upcoming exam', () => {
  const near = exam({examDay: inDays(7), lectureIds: ['a', 'b']});
  const far = createExam({title: 'DBMS', examDay: inDays(8), lectureIds: ['c']}, NOW, 'e2');
  const past = createExam({title: 'Old', examDay: inDays(-1), lectureIds: ['d']}, NOW, 'e3');
  const today = createExam({title: 'Today', examDay: TODAY, lectureIds: ['e']}, NOW, 'e4');
  const all = [near, far, past, today];
  assert.deepEqual(
    [...examFocusLectures(all, NOW)].sort(),
    ['a', 'b'],
    'day 7 is in, day 8 and finished exams are out',
  );
  assert.deepEqual([...upcomingSyllabus(all, NOW)].sort(), ['a', 'b', 'c']);
  assert.equal(examFocusLectures([], NOW).size, 0);
});
