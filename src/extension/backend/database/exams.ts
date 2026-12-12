/**
 * Exams live in chrome.storage.local (`notestreamExams`), not in the lecture DB: no IndexedDB schema change.
 * See docs/plans/exam-mode-and-revision-planner.md §3.
 */
import {extensionApi} from '../platform/extension-api.ts';
import {
  EXAMS_KEY,
  EXAM_DAY_KEY,
  MAX_EXAMS,
  examFor,
  markRevised,
  normalizeExam,
  normalizeExams,
} from '../domain/exam-plan.ts';
import type {Exam, ExamDayLog} from '../domain/exam-plan.ts';

const LOCK = 'notestream-exams';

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

export async function loadExams(): Promise<Exam[]> {
  try {
    return normalizeExams((await local()?.get(EXAMS_KEY))?.[EXAMS_KEY]);
  } catch {
    return [];
  }
}

/**
 * Changes stored exams under a Web Lock shared by every extension page, so a revision tick in one tab does not
 * overwrite a date change in another. `update` gets the current list and returns the new one.
 */
export async function changeExams(update: (exams: Exam[]) => Exam[]): Promise<Exam[]> {
  const area = local();
  if (!area) return [];
  return lock(async () => {
    const current = normalizeExams((await area.get(EXAMS_KEY))[EXAMS_KEY]);
    const next = normalizeExams(update(current)).slice(0, MAX_EXAMS);
    await area.set({[EXAMS_KEY]: next});
    return next;
  });
}

export function saveExam(exam: Exam) {
  const valid = normalizeExam(exam);
  if (!valid) return Promise.reject(new Error('An exam needs a valid date.'));
  return changeExams(exams =>
    exams.some(item => item.id === valid.id)
      ? exams.map(item => (item.id === valid.id ? valid : item))
      : [...exams, valid],
  );
}

/** The date of the nearest upcoming exam with this lecture in its syllabus, for capping a card's next due date. */
export async function examDayFor(videoId: string, now = Date.now()): Promise<string | undefined> {
  return examFor(videoId, await loadExams(), now)?.examDay;
}

/** Marks a revision round done, never lowering one already marked. Resolves to the exam, or undefined if gone. */
export async function markExamRevised(examId: string, videoId: string, round: number) {
  const exams = await changeExams(list =>
    list.map(exam => (exam.id === examId ? markRevised(exam, videoId, round) : exam)),
  );
  return exams.find(exam => exam.id === examId);
}

export function deleteExam(id: string) {
  return changeExams(exams => exams.filter(exam => exam.id !== id));
}

/** Today's frozen task list per exam: `{[examId]: ExamDayLog}`. */
export async function loadExamDay(examId: string): Promise<unknown> {
  try {
    const stored = (await local()?.get(EXAM_DAY_KEY))?.[EXAM_DAY_KEY];
    return stored && typeof stored === 'object' && !Array.isArray(stored)
      ? (stored as Record<string, unknown>)[examId]
      : undefined;
  } catch {
    return undefined;
  }
}

/** Saves one exam's list for today and drops lists from other days. */
export async function saveExamDay(log: ExamDayLog): Promise<void> {
  const area = local();
  if (!area) return;
  await lock(async () => {
    const stored = (await area.get(EXAM_DAY_KEY))[EXAM_DAY_KEY];
    const current =
      stored && typeof stored === 'object' && !Array.isArray(stored) ? (stored as Record<string, {day?: unknown}>) : {};
    const kept = Object.fromEntries(
      Object.entries(current).filter(([id, item]) => id !== log.examId && item?.day === log.day),
    );
    await area.set({[EXAM_DAY_KEY]: {...kept, [log.examId]: log}});
  });
}
