/**
 * Planner input for an exam's syllabus, from what is already saved: the Library summary (duration, watched time,
 * notes, weak topics), the playlist entry for lectures never opened, and each lecture's flashcard deck.
 * See docs/plans/exam-mode-and-revision-planner.md §3.
 */
import {checkToday, planExam, todaysTasks} from '../domain/exam-plan.ts';
import type {Exam, SyllabusLecture} from '../domain/exam-plan.ts';
import {dayKey, daysBetween} from '../domain/gamification/days.ts';
import type {ExamReminder} from '../domain/reminders.ts';
import type {Language} from '../domain/languages.ts';
import type {Playlist, PlaylistEntry} from '../domain/playlist.ts';
import {listLectures, readLectureParts} from '../database/history.ts';
import {loadExamDay, loadExams} from '../database/exams.ts';
import {listPlaylists} from '../database/playlists.ts';
import type {HistoryRecord, LectureSummary} from '../database/history.ts';
import {deckFromRecords} from './global-deck.ts';

/** A card in box 4 or later (next review 8+ days out) counts as in long-term memory. */
export const MASTERED_INTERVAL_DAYS = 8;

/** The language a lecture is studied in: its preferred one when it has notes, else the one with most notes. */
export function studyLanguage(summary: LectureSummary): Language {
  const stats = Object.entries(summary.languages) as [Language, LectureSummary['languages'][Language]][];
  if (summary.languages[summary.preferredLanguage]?.sections) return summary.preferredLanguage;
  const best = stats.filter(([, item]) => item.sections > 0).sort((a, b) => b[1].sections - a[1].sections)[0];
  return best?.[0] ?? summary.preferredLanguage;
}

export interface CardCounts {
  cards: number;
  reviewedCards: number;
  masteredCards: number;
}

export function countCards(cards: readonly {state: {lastReviewedAt: number; intervalDays: number}}[]): CardCounts {
  return {
    cards: cards.length,
    reviewedCards: cards.filter(card => card.state.lastReviewedAt > 0).length,
    masteredCards: cards.filter(
      card => card.state.lastReviewedAt > 0 && card.state.intervalDays >= MASTERED_INTERVAL_DAYS,
    ).length,
  };
}

/** One syllabus lecture. A lecture never opened uses its playlist entry, and its duration if the playlist knows it. */
export function syllabusLecture(
  videoId: string,
  summary: LectureSummary | undefined,
  entry: PlaylistEntry | undefined,
  counts: CardCounts = {cards: 0, reviewedCards: 0, masteredCards: 0},
): SyllabusLecture {
  const language = summary ? studyLanguage(summary) : undefined;
  const stats = summary && language ? summary.languages[language] : undefined;
  return {
    videoId,
    title: summary?.title || entry?.title || videoId,
    duration: summary?.duration || entry?.duration || 0,
    watchedThrough: summary?.watchedThrough ?? 0,
    noteSections: stats?.sections ?? 0,
    weakTopics: stats?.weakCount ?? 0,
    ...counts,
  };
}

/** Playlist entries by lecture id, from the exam's playlist first, then any other playlist. */
export function entriesFor(exam: Pick<Exam, 'playlistId'>, playlists: readonly Playlist[]) {
  const map = new Map<string, PlaylistEntry>();
  const ordered = [...playlists].sort((a, b) => Number(b.id === exam.playlistId) - Number(a.id === exam.playlistId));
  for (const playlist of ordered)
    for (const entry of playlist.items) if (!map.has(entry.videoId)) map.set(entry.videoId, entry);
  return map;
}

const PARALLEL = 4;

export async function loadSyllabus(
  exam: Exam,
  lectures: readonly LectureSummary[],
  playlists: readonly Playlist[],
  readParts: (videoId: string, language: Language) => Promise<HistoryRecord[]> = readLectureParts,
  now = Date.now(),
): Promise<SyllabusLecture[]> {
  const summaries = new Map(lectures.map(lecture => [lecture.videoId, lecture]));
  const entries = entriesFor(exam, playlists);
  const out: SyllabusLecture[] = [];
  for (let next = 0; next < exam.lectureIds.length; next += PARALLEL) {
    out.push(
      ...(await Promise.all(
        exam.lectureIds.slice(next, next + PARALLEL).map(async videoId => {
          const summary = summaries.get(videoId);
          let counts: CardCounts | undefined;
          if (summary) {
            const language = studyLanguage(summary);
            if (summary.languages[language]?.sections) {
              try {
                const deck = deckFromRecords(videoId, language, await readParts(videoId, language), true, now);
                if (deck) counts = countCards(deck.cards);
              } catch {
                // An unreadable lecture still gets planned from its summary.
              }
            }
          }
          return syllabusLecture(videoId, summary, entries.get(videoId), counts);
        }),
      )),
    );
  }
  return out;
}

export interface ExamReminderDeps {
  exams: () => Promise<Exam[]>;
  lectures: () => Promise<LectureSummary[]>;
  playlists: () => Promise<Playlist[]>;
  /** Today's frozen task list for an exam, as stored (see `todaysTasks`). */
  examDay: (examId: string) => Promise<unknown>;
  readParts: (videoId: string, language: Language) => Promise<HistoryRecord[]>;
}

const reminderDeps: ExamReminderDeps = {
  exams: loadExams,
  lectures: listLectures,
  playlists: listPlaylists,
  examDay: loadExamDay,
  readParts: readLectureParts,
};

/**
 * The nearest exam not yet over, with the minutes of today's plan still to do: the same plan, frozen list and
 * progress checks as the exam screen. `reviewLeft` is today's Review all count. Null when there is no exam or it
 * cannot be read; the reminder then works as before.
 */
export async function loadExamReminder(
  reviewLeft: number,
  now = Date.now(),
  deps: ExamReminderDeps = reminderDeps,
): Promise<ExamReminder | null> {
  try {
    const today = dayKey(new Date(now));
    const exam = (await deps.exams())
      .filter(item => item.examDay >= today)
      .sort((a, b) => a.examDay.localeCompare(b.examDay))[0];
    if (!exam) return null;
    const daysLeft = daysBetween(today, exam.examDay);
    if (daysLeft === 0) return {id: exam.id, title: exam.title, daysLeft, planMinutes: 0};
    const [lectures, playlists, stored] = await Promise.all([
      deps.lectures(),
      deps.playlists().catch(() => []),
      deps.examDay(exam.id),
    ]);
    const syllabus = await loadSyllabus(exam, lectures, playlists, deps.readParts, now);
    const log = todaysTasks(stored, planExam(exam, syllabus, now), now);
    const left = checkToday(log.tasks, exam, syllabus, {reviewLeft, ticked: log.ticked}).filter(item => !item.done);
    return {
      id: exam.id,
      title: exam.title,
      daysLeft,
      planMinutes: left.reduce((sum, item) => sum + item.task.minutes, 0),
    };
  } catch {
    return null;
  }
}
