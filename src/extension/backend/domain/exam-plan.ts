/**
 * Exam mode: a revision planner that turns "exam on 14 March, these lectures" into a day-by-day plan.
 * Pure: no chrome.*, no DOM, no IndexedDB. See docs/plans/exam-mode-and-revision-planner.md.
 *
 * The plan is not stored. It is computed again from the learner's real progress (watched time, revision rounds
 * done) every time it is shown, so a missed day spreads over the days that are left instead of piling up.
 * Only today's task list is frozen for the day (see `checkToday`), so finishing a task does not pull more work in.
 */
import {dayKey, daysBetween, isDayKey} from './gamification/days.ts';
import {localMidnight} from './review-schedule.ts';
import {asList, asRecord} from './validation.ts';

// ---------------------------------------------------------------------------------------------------------
// Exam settings

export const EXAMS_KEY = 'notestreamExams';
export const EXAM_DAY_KEY = 'notestreamExamDay';
export const MAX_EXAMS = 10;
export const MAX_SYLLABUS = 500;
export const DAILY_MINUTES_OPTIONS = [30, 60, 90, 120, 180, 240] as const;
export const DEFAULT_DAILY_MINUTES = 90;
export const ALL_STUDY_DAYS = Object.freeze([0, 1, 2, 3, 4, 5, 6]);

export interface Exam {
  id: string;
  title: string;
  /** Local date of the exam, YYYY-MM-DD. No studying is planned on it. */
  examDay: string;
  /** Syllabus lecture ids, in the order they should be learnt. */
  lectureIds: string[];
  /** The playlist the syllabus came from, if any. New playlist lectures are not added automatically. */
  playlistId?: string;
  /** Study time the learner can give per study day. */
  dailyMinutes: number;
  /** Weekdays to study on, 0 = Sunday. */
  studyDays: number[];
  /** Revision rounds done per lecture (0, 1 or 2). Ticked from the exam screen or by finishing the lecture's deck. */
  revised: Record<string, number>;
  createdAt: number;
}

const text = (value: unknown, fallback = '') => (typeof value === 'string' ? value : fallback);
const finite = (value: unknown, fallback = 0) =>
  typeof value === 'number' && Number.isFinite(value) ? value : fallback;

/** Reads a stored exam defensively. Returns undefined when it cannot be used at all. */
export function normalizeExam(value: unknown): Exam | undefined {
  const raw = asRecord(value);
  const id = text(raw?.id);
  const examDay = raw?.examDay;
  if (!raw || !id || !isDayKey(examDay)) return undefined;
  const lectureIds = [
    ...new Set(asList(raw.lectureIds).filter((item): item is string => typeof item === 'string' && item.length > 0)),
  ].slice(0, MAX_SYLLABUS);
  const minutes = finite(raw.dailyMinutes);
  const days = [
    ...new Set(
      asList(raw.studyDays).filter(
        (day): day is number => Number.isInteger(day) && Number(day) >= 0 && Number(day) <= 6,
      ),
    ),
  ].sort((a, b) => a - b);
  const revised: Record<string, number> = {};
  for (const [videoId, rounds] of Object.entries(asRecord(raw.revised) ?? {})) {
    const count = Math.floor(finite(rounds));
    if (lectureIds.includes(videoId) && count > 0) revised[videoId] = Math.min(REVISION_ROUNDS, count);
  }
  const playlistId = text(raw.playlistId);
  return {
    id,
    title: text(raw.title).trim().slice(0, 120) || 'Exam',
    examDay,
    lectureIds,
    ...(playlistId ? {playlistId} : {}),
    dailyMinutes: minutes >= 15 && minutes <= 16 * 60 ? Math.round(minutes) : DEFAULT_DAILY_MINUTES,
    studyDays: days.length ? days : [...ALL_STUDY_DAYS],
    revised,
    createdAt: finite(raw.createdAt),
  };
}

export function normalizeExams(value: unknown): Exam[] {
  const seen = new Set<string>();
  return asList(value)
    .map(normalizeExam)
    .filter((exam): exam is Exam => {
      if (!exam || seen.has(exam.id)) return false;
      seen.add(exam.id);
      return true;
    })
    .slice(0, MAX_EXAMS);
}

export function createExam(
  input: {
    title: string;
    examDay: string;
    lectureIds: readonly string[];
    playlistId?: string;
    dailyMinutes?: number;
    studyDays?: readonly number[];
  },
  now = Date.now(),
  id: string = crypto.randomUUID(),
): Exam {
  const exam = normalizeExam({
    ...input,
    id,
    revised: {},
    createdAt: now,
    dailyMinutes: input.dailyMinutes ?? DEFAULT_DAILY_MINUTES,
    studyDays: input.studyDays ?? ALL_STUDY_DAYS,
  });
  if (!exam) throw new Error('An exam needs a valid date.');
  return exam;
}

/** Marks one more revision round done for a lecture. Returns the same exam when nothing changes. */
export function markRevised(exam: Exam, videoId: string, round: number): Exam {
  if (!exam.lectureIds.includes(videoId) || round < 1 || round > REVISION_ROUNDS) return exam;
  if ((exam.revised[videoId] ?? 0) >= round) return exam;
  return {...exam, revised: {...exam.revised, [videoId]: round}};
}

// ---------------------------------------------------------------------------------------------------------
// Calendar

function dateOf(day: string) {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(day: string, days: number) {
  const date = dateOf(day);
  date.setDate(date.getDate() + days);
  return dayKey(date);
}

/** Days from today (inclusive) to the exam (exclusive) that are study days. */
export function studyDaysUntil(exam: Pick<Exam, 'examDay' | 'studyDays'>, now: number): string[] {
  const today = dayKey(new Date(now));
  const out: string[] = [];
  for (let day = today; day < exam.examDay && out.length < 3660; day = addDays(day, 1)) {
    if (exam.studyDays.includes(dateOf(day).getDay())) out.push(day);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------
// Learner progress, as the planner needs it

export interface SyllabusLecture {
  videoId: string;
  title: string;
  /** Seconds; 0 when unknown. */
  duration: number;
  /** Seconds watched from the start. */
  watchedThrough: number;
  /** Saved note sections in the lecture's preferred language. */
  noteSections: number;
  /** Flashcards in the preferred language, and how many have been rated at least once / reached box 4 (8+ days). */
  cards: number;
  reviewedCards: number;
  masteredCards: number;
  /** Open weak topics in the preferred language. */
  weakTopics: number;
}

/** Watching plus pausing and reading notes takes longer than the video. */
export const WATCH_FACTOR = 1.2;
/** Assumed length of a lecture whose duration is not known yet. */
export const UNKNOWN_LECTURE_MINUTES = 30;
/** A lecture counts as watched from this share of its duration. */
export const WATCHED_SHARE = 0.9;
export const REVISION_ROUNDS = 2;
export const MIN_SPLIT_MINUTES = 10;
export const WEAK_TOPIC_MINUTES = 5;
export const MOCK_MINUTES = 30;
/** Daily Review all block: this share of the study time, at most REVIEW_BLOCK_MAX minutes. */
export const REVIEW_BLOCK_SHARE = 0.2;
export const REVIEW_BLOCK_MAX = 20;

export function isWatched(lecture: SyllabusLecture) {
  if (lecture.duration > 0) return lecture.watchedThrough >= lecture.duration * WATCHED_SHARE;
  return lecture.noteSections > 0;
}

function lectureMinutes(lecture: SyllabusLecture) {
  return lecture.duration > 0 ? lecture.duration / 60 : UNKNOWN_LECTURE_MINUTES;
}

/** Minutes for one revision round: a quarter of the lecture for round 1, half that for round 2. */
export function revisionMinutes(lecture: SyllabusLecture, round: number) {
  const first = Math.min(30, Math.max(10, Math.round(lectureMinutes(lecture) * 0.25)));
  return round === 1 ? first : Math.max(5, Math.round(first / 2));
}

// ---------------------------------------------------------------------------------------------------------
// Plan

export type PlanTask =
  | {kind: 'watch'; videoId: string; title: string; /** Seconds. */ from: number; to: number; minutes: number}
  | {kind: 'revise'; videoId: string; title: string; round: number; minutes: number}
  | {kind: 'review'; minutes: number}
  | {kind: 'weak'; videoId: string; title: string; count: number; minutes: number}
  | {kind: 'mock'; minutes: number};

export interface PlanDay {
  day: string;
  /** final: the last study day, kept for weak topics and a mock test. */
  kind: 'study' | 'final';
  tasks: PlanTask[];
  minutes: number;
}

export type ExamPhase = 'learn' | 'revise' | 'final' | 'exam-day' | 'over';
export type ExamStatus = 'on-track' | 'tight' | 'overloaded';

export interface ExamPlan {
  examId: string;
  /** Calendar days until the exam; 0 on exam day, negative after it. */
  daysLeft: number;
  phase: ExamPhase;
  days: PlanDay[];
  /** Minutes of work left vs minutes available on the study days left. */
  needMinutes: number;
  capacityMinutes: number;
  /** Study minutes per day the plan actually uses (higher than dailyMinutes when overloaded). */
  minutesPerDay: number;
  status: ExamStatus;
  /** 0–100, see `readiness`. */
  readiness: number;
}

/** "Tight" from this share of the capacity. */
export const TIGHT_SHARE = 0.85;

function reviewBlock(exam: Exam, lectures: readonly SyllabusLecture[]) {
  if (!lectures.some(lecture => lecture.cards > 0 || lecture.noteSections > 0)) return 0;
  return Math.min(REVIEW_BLOCK_MAX, Math.round(exam.dailyMinutes * REVIEW_BLOCK_SHARE));
}

type QueueTask = Extract<PlanTask, {kind: 'watch' | 'revise'}>;

function watchTask(lecture: SyllabusLecture): QueueTask | null {
  if (isWatched(lecture)) return null;
  const end = lecture.duration > 0 ? lecture.duration : UNKNOWN_LECTURE_MINUTES * 60;
  const from = Math.min(Math.max(0, lecture.watchedThrough), end);
  return {
    kind: 'watch',
    videoId: lecture.videoId,
    title: lecture.title,
    from,
    to: end,
    minutes: Math.max(1, Math.round(((end - from) / 60) * WATCH_FACTOR)),
  };
}

/** Packs the work queue into days, splitting long watch tasks. Every task is placed; `budget` may be exceeded on the last day. */
function pack(queue: readonly QueueTask[], days: readonly string[], budget: number): PlanTask[][] {
  const out: PlanTask[][] = days.map(() => []);
  if (!days.length) return out;
  let index = 0;
  let left = budget;
  const nextDay = () => {
    if (index < days.length - 1) {
      index++;
      left = budget;
    }
  };
  for (const original of queue) {
    let task = original;
    for (;;) {
      if (task.minutes <= left || index === days.length - 1) {
        out[index].push(task);
        left -= task.minutes;
        break;
      }
      if (task.kind === 'watch' && left >= MIN_SPLIT_MINUTES) {
        const seconds = Math.round((left / WATCH_FACTOR) * 60);
        const cut = Math.min(task.to, task.from + seconds);
        if (cut < task.to) {
          out[index].push({...task, to: cut, minutes: left});
          task = {...task, from: cut, minutes: Math.max(1, task.minutes - left)};
        }
      }
      nextDay();
    }
  }
  return out;
}

/**
 * The plan from today to the exam.
 *
 * - Every study day starts with a Review all block (spaced repetition keeps working during exam prep).
 * - The last study day, when at least 3 are left, is the final day: open weak topics and a mock test only.
 * - The other days take, in syllabus order: lectures still to watch, then revision round 1 of every lecture, then
 *   round 2 if it fits in the time available.
 * - When the work does not fit, the plan is still complete: it spreads everything over the days left and
 *   reports `overloaded` with the minutes per day that would be needed.
 */
export function planExam(exam: Exam, syllabus: readonly SyllabusLecture[], now = Date.now()): ExamPlan {
  const today = dayKey(new Date(now));
  const daysLeft = daysBetween(today, exam.examDay);
  const byId = new Map(syllabus.map(lecture => [lecture.videoId, lecture]));
  const lectures = exam.lectureIds.map(id => byId.get(id)).filter(lecture => lecture !== undefined);
  const base = {examId: exam.id, daysLeft, readiness: readiness(exam, lectures)};
  if (daysLeft <= 0) {
    return {
      ...base,
      phase: daysLeft === 0 ? 'exam-day' : 'over',
      days: [],
      needMinutes: 0,
      capacityMinutes: 0,
      minutesPerDay: 0,
      status: 'on-track',
    };
  }

  const calendar = studyDaysUntil(exam, now);
  // Whether there is a final day is decided by the runway the exam was planned with, so it stays put as days pass.
  const planned = studyDaysUntil(exam, Math.min(now, exam.createdAt || now)).length;
  const finalDay = Math.max(planned, calendar.length) >= 3 ? calendar.at(-1) : undefined;
  const mainDays = finalDay ? calendar.slice(0, -1) : calendar;
  const review = reviewBlock(exam, lectures);

  const watching = lectures.map(watchTask).filter(task => task !== null);
  const round = (n: number): QueueTask[] =>
    lectures
      .filter(lecture => (exam.revised[lecture.videoId] ?? 0) < n)
      .map(lecture => ({
        kind: 'revise',
        videoId: lecture.videoId,
        title: lecture.title,
        round: n,
        minutes: revisionMinutes(lecture, n),
      }));
  const sum = (tasks: readonly {minutes: number}[]) => tasks.reduce((total, task) => total + task.minutes, 0);

  const weak: PlanTask[] = lectures
    .filter(lecture => lecture.weakTopics > 0)
    .map(lecture => ({
      kind: 'weak',
      videoId: lecture.videoId,
      title: lecture.title,
      count: lecture.weakTopics,
      minutes: lecture.weakTopics * WEAK_TOPIC_MINUTES,
    }));
  const finalTasks: PlanTask[] = finalDay ? [...weak, {kind: 'mock', minutes: MOCK_MINUTES}] : [];

  const roomPerDay = Math.max(0, exam.dailyMinutes - review);
  const mainCapacity = roomPerDay * mainDays.length;
  const required = [...watching, ...round(1)];
  const second = round(2);
  // Round 2 only when it fits next to everything else; it is the first thing to drop on a short runway.
  const queue = sum(required) + sum(second) <= mainCapacity ? [...required, ...second] : required;
  const queueMinutes = sum(queue);
  // Without a final day, weak topics still need a slot: they go after the queue.
  const extra = finalDay ? [] : weak;
  const needMinutes = queueMinutes + sum(extra) + sum(finalTasks) + review * calendar.length;
  const capacityMinutes = exam.dailyMinutes * calendar.length;

  const stretched = mainDays.length ? Math.ceil((queueMinutes + sum(extra)) / mainDays.length) : 0;
  const budget = Math.max(roomPerDay, stretched);
  const packed = pack(queue, mainDays, budget);
  if (extra.length && packed.length) packed[packed.length - 1].push(...extra);
  // Only the final day is left: unfinished work goes on it, before weak topics and the mock.
  if (finalDay && !mainDays.length) finalTasks.unshift(...queue);

  const days: PlanDay[] = calendar.map((day, index) => {
    const isFinal = day === finalDay;
    const tasks: PlanTask[] = [
      ...(review ? [{kind: 'review', minutes: review} as const] : []),
      ...(isFinal ? finalTasks : (packed[index] ?? [])),
    ];
    return {day, kind: isFinal ? 'final' : 'study', tasks, minutes: sum(tasks)};
  });

  const minutesPerDay = Math.max(0, ...days.map(day => day.minutes));
  const status: ExamStatus =
    needMinutes > capacityMinutes || minutesPerDay > exam.dailyMinutes
      ? 'overloaded'
      : needMinutes > capacityMinutes * TIGHT_SHARE
        ? 'tight'
        : 'on-track';
  const phase: ExamPhase = today === finalDay ? 'final' : watching.length ? 'learn' : 'revise';
  return {...base, phase, days, needMinutes, capacityMinutes, minutesPerDay, status};
}

// ---------------------------------------------------------------------------------------------------------
// Readiness

/**
 * A rough 0–100 "how ready am I" score, shown with the countdown. It is a motivation signal, not a prediction:
 * 40% syllabus watched, 30% revision rounds done, 20% cards in long-term memory (box 4+), 10% no open weak topics.
 */
export function readiness(exam: Pick<Exam, 'revised'>, lectures: readonly SyllabusLecture[]) {
  if (!lectures.length) return 0;
  const total = lectures.reduce((sum, lecture) => sum + lectureMinutes(lecture), 0);
  const watched = lectures.reduce(
    (sum, lecture) =>
      sum +
      (isWatched(lecture)
        ? lectureMinutes(lecture)
        : Math.min(lectureMinutes(lecture), Math.max(0, lecture.watchedThrough) / 60)),
    0,
  );
  const rounds = lectures.reduce(
    (sum, lecture) => sum + Math.min(REVISION_ROUNDS, exam.revised[lecture.videoId] ?? 0),
    0,
  );
  const cards = lectures.reduce((sum, lecture) => sum + lecture.cards, 0);
  const mastered = lectures.reduce((sum, lecture) => sum + Math.min(lecture.cards, lecture.masteredCards), 0);
  const weak = lectures.reduce((sum, lecture) => sum + lecture.weakTopics, 0);
  const score =
    0.4 * (total ? watched / total : 0) +
    (0.3 * rounds) / (lectures.length * REVISION_ROUNDS) +
    0.2 * (cards ? mastered / cards : 0) +
    0.1 / (1 + weak / lectures.length);
  return Math.round(Math.min(1, Math.max(0, score)) * 100);
}

// ---------------------------------------------------------------------------------------------------------
// Today's list: frozen at the first look of the day so finishing a task does not pull tomorrow's work in.

export interface ExamDayLog {
  examId: string;
  day: string;
  tasks: PlanTask[];
  /** Keys of tasks the learner ticked by hand (`taskKey`), for work the data cannot show, such as the mock test. */
  ticked: string[];
}

/** A stable key for one of today's tasks. */
export function taskKey(task: PlanTask) {
  return task.kind === 'watch'
    ? `watch:${task.videoId}:${Math.round(task.from)}`
    : task.kind === 'revise'
      ? `revise:${task.videoId}:${task.round}`
      : task.kind === 'weak'
        ? `weak:${task.videoId}`
        : task.kind;
}

const TASK_KINDS = new Set(['watch', 'revise', 'review', 'weak', 'mock']);
function isPlanTask(value: unknown): value is PlanTask {
  const raw = asRecord(value);
  return (
    !!raw &&
    TASK_KINDS.has(String(raw.kind)) &&
    Number.isFinite(raw.minutes) &&
    (raw.kind === 'review' || raw.kind === 'mock' || typeof raw.videoId === 'string')
  );
}

/** Today's frozen task list, or a fresh one when the stored list is for another day or exam. */
export function todaysTasks(stored: unknown, plan: ExamPlan, now = Date.now()): ExamDayLog {
  const day = dayKey(new Date(now));
  const raw = asRecord(stored);
  if (raw?.examId === plan.examId && raw.day === day && Array.isArray(raw.tasks)) {
    return {
      examId: plan.examId,
      day,
      tasks: raw.tasks.filter(isPlanTask),
      ticked: asList(raw.ticked).filter((key): key is string => typeof key === 'string'),
    };
  }
  return {examId: plan.examId, day, tasks: plan.days.find(item => item.day === day)?.tasks ?? [], ticked: []};
}

/** Ticks or unticks a task by hand. */
export function toggleTick(log: ExamDayLog, task: PlanTask): ExamDayLog {
  const key = taskKey(task);
  return {...log, ticked: log.ticked.includes(key) ? log.ticked.filter(item => item !== key) : [...log.ticked, key]};
}

export interface CheckedTask {
  task: PlanTask;
  done: boolean;
}

/**
 * Which of today's tasks are done, from real progress or a tick by hand. Review is done when today's Review all
 * session is empty (`reviewLeft`). Weak topics are done when none are left open. The mock needs a tick.
 */
export function checkToday(
  tasks: readonly PlanTask[],
  exam: Exam,
  syllabus: readonly SyllabusLecture[],
  progress: {reviewLeft: number | null; ticked?: readonly string[]},
): CheckedTask[] {
  const byId = new Map(syllabus.map(lecture => [lecture.videoId, lecture]));
  const ticked = new Set(progress.ticked ?? []);
  return tasks.map(task => {
    const lecture = 'videoId' in task ? byId.get(task.videoId) : undefined;
    const done =
      ticked.has(taskKey(task)) ||
      (task.kind === 'watch'
        ? !!lecture && (lecture.watchedThrough >= task.to - 30 || isWatched(lecture))
        : task.kind === 'revise'
          ? (exam.revised[task.videoId] ?? 0) >= task.round
          : task.kind === 'weak'
            ? !!lecture && lecture.weakTopics === 0
            : task.kind === 'review'
              ? progress.reviewLeft === 0
              : false);
    return {task, done};
  });
}

// ---------------------------------------------------------------------------------------------------------
// Spaced repetition before an exam

/**
 * Pulls a card's next due date in so that it comes back at least once before the exam: a card that would next be
 * due on or after the exam day is due on the eve instead (never before tomorrow). After the exam, it does nothing.
 */
export function capDueForExam(dueAt: number, examDay: string, now = Date.now()) {
  const examStart = dateOf(examDay).getTime();
  const eve = localMidnight(examStart, -1);
  const tomorrow = localMidnight(now, 1);
  if (now >= examStart || dueAt < examStart) return dueAt;
  const target = Math.max(tomorrow, eve);
  return target < examStart ? target : dueAt;
}

/** The nearest upcoming exam whose syllabus has this lecture, if any. */
export function examFor(videoId: string, exams: readonly Exam[], now = Date.now()) {
  const today = dayKey(new Date(now));
  return exams
    .filter(exam => exam.examDay > today && exam.lectureIds.includes(videoId))
    .sort((a, b) => a.examDay.localeCompare(b.examDay))[0];
}

/** In its last this many days, an exam's syllabus cards come first in Review all. */
export const EXAM_FOCUS_DAYS = 7;

/** Lectures of every exam still ahead (exam day after today). */
export function upcomingSyllabus(exams: readonly Exam[], now = Date.now()) {
  const today = dayKey(new Date(now));
  return new Set(exams.filter(exam => exam.examDay > today).flatMap(exam => exam.lectureIds));
}

/** Lectures of exams in their last EXAM_FOCUS_DAYS days, whose cards Review all puts first. */
export function examFocusLectures(exams: readonly Exam[], now = Date.now(), days = EXAM_FOCUS_DAYS) {
  const today = dayKey(new Date(now));
  const last = addDays(today, days);
  return new Set(exams.filter(exam => exam.examDay > today && exam.examDay <= last).flatMap(exam => exam.lectureIds));
}
