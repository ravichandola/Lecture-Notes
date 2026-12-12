/**
 * Exam mode in Study Studio: create an exam from a playlist or picked lectures, then see the countdown, readiness,
 * today's checklist and the plan to the exam. See docs/plans/exam-mode-and-revision-planner.md §1.
 */
import {useEffect, useMemo, useRef, useState, useEffectEvent} from 'react';
import type {ChangeEvent, FormEvent, ReactNode} from 'react';
import {
  DAILY_MINUTES_OPTIONS,
  DEFAULT_DAILY_MINUTES,
  EXAMS_KEY,
  addDays,
  checkToday,
  createExam,
  markRevised,
  planExam,
  taskKey,
  todaysTasks,
  toggleTick,
} from '../../../backend/domain/exam-plan.ts';
import type {
  Exam,
  ExamDayLog,
  ExamPlan,
  PlanDay,
  PlanTask,
  SyllabusLecture,
} from '../../../backend/domain/exam-plan.ts';
import {MAX_PACK_BYTES, findPackPlaylist, packEntries, parseExamPack} from '../../../backend/domain/exam-pack.ts';
import type {ExamPack} from '../../../backend/domain/exam-pack.ts';
import {dayKey} from '../../../backend/domain/gamification/days.ts';
import type {Playlist, PlaylistEntry} from '../../../backend/domain/playlist.ts';
import {timestamp} from '../../../backend/domain/transcript.ts';
import {extensionApi} from '../../../backend/platform/extension-api.ts';
import type {StorageListener} from '../../../backend/platform/extension-api.ts';
import {HISTORY_CHANNEL} from '../../../backend/database/history.ts';
import type {LectureSummary} from '../../../backend/database/history.ts';
import {deleteExam, loadExamDay, loadExams, saveExam, saveExamDay} from '../../../backend/database/exams.ts';
import {loadSyllabus} from '../../../backend/study/exam-data.ts';
import {StudioIcon} from './studio-art.tsx';
import {confirmDialog} from '../../../../shared/design-system/dialog.js';

export type ExamTab = 'flashcards' | 'quiz';

/** A revision round opened from today's checklist, so finishing the lecture's cards can tick it. */
export interface ExamRevisionTarget {
  examId: string;
  title: string;
  round: number;
}

const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const plural = (n: number, word: string) => n + ' ' + word + (n === 1 ? '' : 's');

function dateOf(day: string) {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(y, m - 1, d);
}
export const formatDay = (
  day: string,
  options: Intl.DateTimeFormatOptions = {weekday: 'short', day: 'numeric', month: 'short'},
) => dateOf(day).toLocaleDateString('en-IN', options);
export const formatMinutes = (minutes: number) =>
  minutes >= 60
    ? `${Math.floor(minutes / 60)} h${minutes % 60 ? ' ' + (minutes % 60) + ' min' : ''}`
    : `${minutes} min`;

/** Stored exams, kept fresh when another page changes them. */
export function useExams() {
  const [exams, setExams] = useState<Exam[] | null>(null);
  useEffect(() => {
    let live = true;
    const load = () =>
      void loadExams().then(list => {
        if (live) setExams(list);
      });
    load();
    const events = extensionApi()?.storage?.onChanged;
    const listener: StorageListener = (changes, area) => {
      if (area === 'local' && EXAMS_KEY in changes) load();
    };
    events?.addListener(listener);
    return () => {
      live = false;
      events?.removeListener(listener);
    };
  }, []);
  return exams;
}

/** The exam to show: the one asked for, else the nearest upcoming one, else the most recent past one. */
export function pickExam(exams: readonly Exam[], id: string, now = Date.now()) {
  const today = dayKey(new Date(now));
  return (
    exams.find(exam => exam.id === id) ??
    [...exams].filter(exam => exam.examDay >= today).sort((a, b) => a.examDay.localeCompare(b.examDay))[0] ??
    [...exams].sort((a, b) => b.examDay.localeCompare(a.examDay))[0]
  );
}

// ---------------------------------------------------------------------------------------------------------
// Form

/** Saves a new playlist and returns it, keeping the page's playlist list in step. */
export type CreatePlaylist = (title: string, entries: readonly Omit<PlaylistEntry, 'addedAt'>[]) => Promise<Playlist>;

/** The syllabus source value for an imported exam pack; playlist ids are UUIDs, so it cannot clash. */
const PACK_SOURCE = 'pack';

function ExamForm({
  exam,
  lectures,
  playlists,
  presetPlaylistId,
  onCreatePlaylist,
  onSaved,
  onCancel,
}: {
  exam?: Exam;
  lectures: readonly LectureSummary[];
  playlists: readonly Playlist[];
  presetPlaylistId?: string;
  onCreatePlaylist?: CreatePlaylist;
  onSaved: (exam: Exam) => void;
  onCancel?: () => void;
}) {
  const tomorrow = addDays(dayKey(new Date()), 1);
  const preset = playlists.find(item => item.id === (exam ? exam.playlistId : presetPlaylistId));
  const [title, setTitle] = useState(exam?.title ?? preset?.title ?? '');
  const [examDay, setExamDay] = useState(exam?.examDay ?? addDays(tomorrow, 29));
  const [minutes, setMinutes] = useState(exam?.dailyMinutes ?? DEFAULT_DAILY_MINUTES);
  const [days, setDays] = useState<number[]>(exam?.studyDays ?? [0, 1, 2, 3, 4, 5, 6]);
  const [source, setSource] = useState(exam ? (exam.playlistId ?? '') : (preset?.id ?? playlists[0]?.id ?? ''));
  const [picked, setPicked] = useState<string[]>(exam?.lectureIds ?? []);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [pack, setPack] = useState<ExamPack | null>(null);
  const [packNote, setPackNote] = useState('');
  const packInput = useRef<HTMLInputElement>(null);

  const usePack = source === PACK_SOURCE && pack !== null;
  const playlist = usePack ? undefined : playlists.find(item => item.id === source);
  const lectureIds = usePack
    ? pack.lectures.map(item => item.videoId)
    : playlist
      ? playlist.items.map(item => item.videoId)
      : picked;

  async function importPack(event: ChangeEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    setPackNote('');
    if (file.size > MAX_PACK_BYTES) return setError('This file is too large to be an exam pack.');
    const read = parseExamPack(await file.text().catch(() => ''));
    if (!read.ok) return setError(read.error);
    setError('');
    setPack(read.pack);
    setSource(PACK_SOURCE);
    setTitle(read.pack.title);
    if (read.pack.suggestedDailyMinutes) setMinutes(read.pack.suggestedDailyMinutes);
    const count = plural(read.pack.lectures.length, 'lecture');
    setPackNote(
      `Imported “${read.pack.title}”: ${count}` +
        (read.skipped ? `, ${plural(read.skipped, 'entry')} skipped (not a YouTube video, or listed twice).` : '.'),
    );
  }

  /** The playlist an imported pack becomes: one already imported from the same pack, else a new one. */
  async function packPlaylist(from: ExamPack) {
    const existing = findPackPlaylist(from, playlists);
    if (existing) return existing;
    if (!onCreatePlaylist) throw new Error('Playlists are not available here.');
    return onCreatePlaylist(from.title, packEntries(from));
  }
  const minuteOptions = [...new Set([...DAILY_MINUTES_OPTIONS, minutes])].sort((a, b) => a - b);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!title.trim()) return setError('Give the exam a name.');
    if (!examDay || examDay < tomorrow) return setError('Pick an exam date from tomorrow onwards.');
    if (!lectureIds.length) return setError(playlist ? 'This playlist is empty.' : 'Pick at least one lecture.');
    if (!days.length) return setError('Pick at least one study day.');
    setSaving(true);
    setError('');
    try {
      const syllabusPlaylist = usePack ? await packPlaylist(pack) : playlist;
      const fields = {
        title,
        examDay,
        lectureIds,
        dailyMinutes: minutes,
        studyDays: days,
        playlistId: syllabusPlaylist?.id,
      };
      const base = exam ? {...exam, ...fields, playlistId: syllabusPlaylist?.id} : createExam(fields);
      if (!syllabusPlaylist) delete base.playlistId;
      await saveExam(base);
      onSaved(base);
    } catch {
      setError('Could not save the exam. Try again.');
    } finally {
      setSaving(false);
    }
  }

  const lectureCount = usePack ? pack.lectures.length : playlist ? playlist.items.length : picked.length;
  const step = (n: number, title: string, hint: string) => (
    <div className="tw:flex tw:items-center tw:gap-3">
      <span
        aria-hidden="true"
        className="tw:grid tw:size-8 tw:flex-none tw:place-items-center tw:rounded-xl tw:bg-lavender tw:text-sm tw:font-black tw:text-accent"
      >
        {n}
      </span>
      <div>
        <h3 className="tw:m-0 tw:text-base tw:font-extrabold tw:text-ink">{title}</h3>
        <p className="tw:m-0 tw:text-xs tw:text-muted">{hint}</p>
      </div>
    </div>
  );
  const card =
    'tw:flex tw:flex-col tw:gap-4 tw:rounded-2xl tw:border-2 tw:border-solid tw:border-line tw:bg-canvas tw:p-4 tw:sm:p-5 tw:anim:animate-card-in';

  return (
    <form
      className="exam-form tw:flex tw:flex-col tw:gap-5"
      onSubmit={submit}
      noValidate
      aria-labelledby="exam-form-title"
    >
      <div className="tw:flex tw:items-start tw:gap-3">
        <span
          aria-hidden="true"
          className="tw:grid tw:size-11 tw:flex-none tw:place-items-center tw:rounded-2xl tw:bg-lavender tw:text-accent"
        >
          <StudioIcon name="calendar" size={22} />
        </span>
        <div>
          <h2 id="exam-form-title" className="tw:m-0">
            {exam ? 'Edit exam' : 'Plan an exam'}
          </h2>
          <p className="tw:m-0 tw:mt-1 tw:text-sm tw:text-muted">
            Pick the date and the syllabus. You get a day-by-day plan that adjusts itself as you study.
          </p>
        </div>
      </div>
      {!exam && onCreatePlaylist && (
        <div className="tw:flex tw:flex-wrap tw:items-center tw:gap-3 tw:rounded-2xl tw:border-2 tw:border-dashed tw:border-line tw:bg-linear-to-br tw:from-lavender tw:to-surface tw:p-4 tw:text-sm">
          <span
            aria-hidden="true"
            className="tw:grid tw:size-9 tw:flex-none tw:place-items-center tw:rounded-xl tw:bg-surface tw:text-accent"
          >
            <StudioIcon name="sparkles" size={18} />
          </span>
          <div className="tw:flex tw:min-w-0 tw:flex-1 tw:basis-56 tw:flex-col">
            <strong className="tw:text-ink">Have a ready syllabus?</strong>
            <span className="tw:text-muted" role="status" data-exam-pack-note="">
              {packNote || 'Import an exam pack (.json). Its lectures become a playlist.'}
            </span>
          </div>
          <button type="button" id="exam-pack-button" className="pl-button" onClick={() => packInput.current?.click()}>
            Import exam pack…
          </button>
          <input
            ref={packInput}
            id="exam-pack-file"
            type="file"
            accept=".json,application/json"
            hidden
            tabIndex={-1}
            onChange={event => void importPack(event)}
          />
        </div>
      )}

      <section className={card}>
        {step(1, 'The exam', 'What it is called and when it is')}
        <label className="tw:flex tw:flex-col tw:gap-1.5 tw:text-sm tw:font-bold tw:text-ink">
          Exam name
          <input
            id="exam-title"
            type="text"
            value={title}
            maxLength={120}
            placeholder="Sem 5 · Operating Systems"
            onChange={event => setTitle(event.currentTarget.value)}
          />
        </label>
        <div className="tw:flex tw:flex-wrap tw:gap-4">
          <label className="tw:flex tw:flex-col tw:gap-1.5 tw:text-sm tw:font-bold tw:text-ink">
            Exam date
            <input
              id="exam-date"
              type="date"
              value={examDay}
              min={tomorrow}
              onChange={event => setExamDay(event.currentTarget.value)}
            />
          </label>
          <label className="tw:flex tw:flex-col tw:gap-1.5 tw:text-sm tw:font-bold tw:text-ink">
            Study time per day
            <select id="exam-minutes" value={minutes} onChange={event => setMinutes(Number(event.currentTarget.value))}>
              {minuteOptions.map(option => (
                <option key={option} value={option}>
                  {formatMinutes(option)}
                </option>
              ))}
            </select>
          </label>
        </div>
      </section>

      <section className={card}>
        {step(2, 'Study days', `${plural(days.length, 'day')} a week`)}
        <fieldset className="tw:m-0 tw:border-0 tw:p-0">
          <legend className="tw:sr-only">Study days</legend>
          <div className="exam-weekdays tw:flex tw:flex-wrap tw:gap-1" role="group">
            {WEEKDAYS.map((label, day) => (
              <button
                key={day}
                type="button"
                className="pl-button"
                aria-pressed={days.includes(day)}
                aria-label={WEEKDAY_NAMES[day]}
                data-weekday={day}
                onClick={() =>
                  setDays(current =>
                    current.includes(day) ? current.filter(item => item !== day) : [...current, day].sort(),
                  )
                }
              >
                {label}
              </button>
            ))}
          </div>
        </fieldset>
      </section>

      <section className={card}>
        {step(3, 'Syllabus', plural(lectureCount, 'lecture') + ' picked')}
        <label className="tw:flex tw:flex-col tw:gap-1.5 tw:text-sm tw:font-bold tw:text-ink">
          Lectures from
          <select id="exam-source" value={source} onChange={event => setSource(event.currentTarget.value)}>
            {pack && (
              <option value={PACK_SOURCE}>
                Exam pack: {pack.title} ({plural(pack.lectures.length, 'lecture')})
              </option>
            )}
            {playlists.map(item => (
              <option key={item.id} value={item.id}>
                Playlist: {item.title} ({plural(item.items.length, 'lecture')})
              </option>
            ))}
            <option value="">Pick lectures from my library</option>
          </select>
        </label>
        {usePack ? (
          <p className="tw:m-0 tw:text-sm tw:text-muted">
            {plural(pack.lectures.length, 'lecture')}, in the pack’s order. They are saved as a playlist when you create
            the plan.
          </p>
        ) : playlist ? (
          <p className="tw:m-0 tw:text-sm tw:text-muted">
            {plural(playlist.items.length, 'lecture')}, in playlist order. Reorder the playlist to change the study
            order.
          </p>
        ) : (
          <fieldset
            className="tw:m-0 tw:grid tw:max-h-72 tw:gap-1.5 tw:overflow-auto tw:border-0 tw:p-0"
            aria-label="Syllabus lectures"
          >
            {!lectures.length && (
              <p className="tw:m-0 tw:rounded-xl tw:border-2 tw:border-dashed tw:border-line tw:p-4 tw:text-center tw:text-sm tw:text-muted">
                No saved lectures yet.
              </p>
            )}
            {lectures.map(lecture => (
              <label
                key={lecture.videoId}
                className="tw:flex tw:cursor-pointer tw:items-center tw:gap-3 tw:rounded-xl tw:border tw:border-solid tw:border-line tw:bg-surface tw:px-3 tw:py-2 tw:text-sm tw:font-semibold tw:text-ink tw:transition tw:hover:border-accent/60 tw:has-[:checked]:border-accent tw:has-[:checked]:bg-lavender"
              >
                <input
                  type="checkbox"
                  className="tw:size-4 tw:flex-none tw:accent-accent"
                  checked={picked.includes(lecture.videoId)}
                  data-lecture={lecture.videoId}
                  onChange={() =>
                    setPicked(current =>
                      current.includes(lecture.videoId)
                        ? current.filter(id => id !== lecture.videoId)
                        : [...current, lecture.videoId],
                    )
                  }
                />
                <span className="tw:min-w-0 tw:truncate">{lecture.title || lecture.videoId}</span>
              </label>
            ))}
          </fieldset>
        )}
      </section>
      {error && (
        <p
          role="alert"
          className="tw:m-0 tw:rounded-xl tw:border tw:border-solid tw:border-bad-line tw:bg-bad-bg tw:p-3 tw:text-sm tw:font-semibold tw:text-bad-ink tw:anim:animate-shake"
        >
          {error}
        </p>
      )}
      <div className="tw:flex tw:flex-wrap tw:items-center tw:justify-end tw:gap-2 tw:border-0 tw:border-t tw:border-solid tw:border-line tw:pt-4">
        {onCancel && (
          <button type="button" className="pl-button" onClick={onCancel}>
            Cancel
          </button>
        )}
        <button id="exam-save" type="submit" className="pl-button is-primary" disabled={saving}>
          {saving ? 'Saving…' : exam ? 'Save changes' : 'Create plan'}
        </button>
      </div>
    </form>
  );
}

// ---------------------------------------------------------------------------------------------------------
// Plan view

function taskLabel(task: PlanTask) {
  switch (task.kind) {
    case 'review':
      return 'Review all';
    case 'watch':
      return `Watch ${task.title} · ${timestamp(task.from)}–${timestamp(task.to)}`;
    case 'revise':
      return `Revise ${task.title} · round ${task.round}`;
    case 'weak':
      return `Fix ${plural(task.count, 'weak topic')} · ${task.title}`;
    case 'mock':
      return 'Mock test';
  }
}

/** Today's task split for its card: what to do, on which lecture, and the detail line. */
function taskParts(task: PlanTask): {verb: string; title: string; detail: string} {
  switch (task.kind) {
    case 'review':
      return {verb: 'Review', title: 'Review all', detail: 'Due flashcards across your lectures'};
    case 'watch':
      return {verb: 'Watch', title: task.title, detail: `${timestamp(task.from)}–${timestamp(task.to)}`};
    case 'revise':
      return {verb: 'Revise', title: task.title, detail: `Round ${task.round}`};
    case 'weak':
      return {verb: 'Weak topics', title: task.title, detail: plural(task.count, 'weak topic')};
    case 'mock':
      return {verb: 'Mock test', title: 'Mock test', detail: 'A timed quiz on the weakest lecture'};
  }
}

const TASK_ICON: Record<PlanTask['kind'], ReactNode> = {
  review: <StudioIcon name="cards" size={18} />,
  watch: <span className="tw:text-sm tw:leading-none">▶</span>,
  revise: <StudioIcon name="cards" size={18} />,
  weak: <StudioIcon name="sparkles" size={18} />,
  mock: <StudioIcon name="quiz" size={18} />,
};

const STATUS_TONE: Record<ExamPlan['status'], string> = {
  overloaded: 'tw:border-warn-line tw:bg-warn-bg tw:text-warn-ink',
  tight: 'tw:border-warn-line tw:bg-warn-bg tw:text-warn-ink',
  'on-track': 'tw:border-good-line tw:bg-good-bg tw:text-good-ink',
};

function daySummary(day: PlanDay) {
  const count = (kind: PlanTask['kind']) =>
    new Set(day.tasks.filter(task => task.kind === kind).map(task => ('videoId' in task ? task.videoId : kind))).size;
  const parts = [
    count('watch') && `Watch ${count('watch')}`,
    count('revise') && `Revise ${count('revise')}`,
    count('weak') && `Weak topics ${count('weak')}`,
    count('mock') && 'Mock test',
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : 'Review only';
}

function statusLine(plan: ExamPlan, exam: Exam) {
  if (plan.status === 'overloaded')
    return `Needs about ${formatMinutes(plan.minutesPerDay)} a day; you set ${formatMinutes(exam.dailyMinutes)}. Add time or study days, or trim the syllabus.`;
  if (plan.status === 'tight')
    return `Tight: about ${formatMinutes(plan.minutesPerDay)} a day, with little room for a missed day.`;
  return `On track: about ${formatMinutes(plan.minutesPerDay)} a day.`;
}

function countdown(plan: ExamPlan) {
  if (plan.phase === 'over') return 'Exam is over';
  if (plan.phase === 'exam-day') return 'Exam today. All the best!';
  return plan.daysLeft === 1 ? 'Exam tomorrow' : `${plan.daysLeft} days to go`;
}

const PHASE_LABEL: Record<ExamPlan['phase'], string> = {
  learn: 'Learning',
  revise: 'Revision',
  final: 'Final day',
  'exam-day': 'Exam day',
  over: 'Done',
};

export function ExamMode({
  examId,
  lectures,
  playlists,
  presetPlaylistId,
  onCreatePlaylist,
  reviewLeft,
  onSelectExam,
  onExit,
  onOpenReview,
  onOpenLecture,
  onJump,
}: {
  /** '' picks the nearest exam, 'new' opens the form. */
  examId: string;
  lectures: readonly LectureSummary[];
  playlists: readonly Playlist[];
  presetPlaylistId?: string;
  /** Saves an imported exam pack as a playlist. Without it, packs cannot be imported. */
  onCreatePlaylist?: CreatePlaylist;
  /** Cards left in today's Review all, null while unknown. */
  reviewLeft: number | null;
  onSelectExam: (id: string) => void;
  onExit: () => void;
  onOpenReview: () => void;
  onOpenLecture: (videoId: string, tab: ExamTab, revise?: ExamRevisionTarget) => void;
  onJump: (videoId: string, start: number) => void | Promise<void>;
}) {
  const exams = useExams();
  const [editing, setEditing] = useState(false);
  const [syllabus, setSyllabus] = useState<SyllabusLecture[] | null>(null);
  const [log, setLog] = useState<ExamDayLog | null>(null);
  const [dataVersion, setDataVersion] = useState(0);
  const [showAll, setShowAll] = useState(false);
  const [notice, setNotice] = useState('');
  const exam = exams && examId !== 'new' ? pickExam(exams, examId) : undefined;

  // Study data saved in any page (watching, notes, ratings) can tick today's tasks.
  useEffect(() => {
    const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(HISTORY_CHANNEL) : null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const bump = () => {
      clearTimeout(timer);
      timer = setTimeout(() => setDataVersion(value => value + 1), 800);
    };
    if (channel) channel.onmessage = bump;
    window.addEventListener('focus', bump);
    return () => {
      clearTimeout(timer);
      channel?.close();
      window.removeEventListener('focus', bump);
    };
  }, []);

  // The exam object changes on every revision tick; only its syllabus matters below.
  const syllabusKey = exam ? exam.id + '|' + exam.lectureIds.join(',') : '';
  const currentExam = useEffectEvent(() => exam);
  useEffect(() => {
    const exam = currentExam();
    if (!exam) return;
    let live = true;
    void loadSyllabus(exam, lectures, playlists)
      .then(list => {
        if (live) setSyllabus(list);
      })
      .catch(() => {
        if (live) setSyllabus([]);
      });
    return () => {
      live = false;
    };
  }, [syllabusKey, lectures, playlists, dataVersion]);

  const plan = useMemo(() => (exam && syllabus ? planExam(exam, syllabus) : null), [exam, syllabus]);

  useEffect(() => {
    if (!plan) return;
    let live = true;
    void loadExamDay(plan.examId).then(stored => {
      if (!live) return;
      const today = todaysTasks(stored, plan);
      setLog(today);
      if (JSON.stringify(stored) !== JSON.stringify(today)) void saveExamDay(today);
    });
    return () => {
      live = false;
    };
  }, [plan]);

  if (!exams)
    return (
      <div className="empty">
        <h3>Loading your exams…</h3>
      </div>
    );
  if (examId === 'new' || !exam || editing) {
    return (
      <section className="exam-mode" aria-label="Exam plan">
        <ExamForm
          key={editing ? exam?.id : 'new'}
          exam={editing ? exam : undefined}
          lectures={lectures}
          playlists={playlists}
          presetPlaylistId={presetPlaylistId}
          onCreatePlaylist={onCreatePlaylist}
          onSaved={saved => {
            setEditing(false);
            onSelectExam(saved.id);
          }}
          onCancel={editing ? () => setEditing(false) : exams.length ? () => onSelectExam('') : onExit}
        />
      </section>
    );
  }

  const checked =
    plan && log && syllabus ? checkToday(log.tasks, exam, syllabus, {reviewLeft, ticked: log.ticked}) : [];
  const doneMinutes = checked.filter(item => item.done).reduce((sum, item) => sum + item.task.minutes, 0);
  const todayMinutes = checked.reduce((sum, item) => sum + item.task.minutes, 0);
  const today = dayKey(new Date());
  const upcoming = plan?.days.filter(day => day.day > today) ?? [];
  const saved = new Set(lectures.map(item => item.videoId));
  const unopened = (syllabus ?? []).filter(item => !saved.has(item.videoId)).length;
  const mockLecture = [...(syllabus ?? [])]
    .filter(item => saved.has(item.videoId) && item.noteSections > 0)
    .sort((a, b) => b.weakTopics - a.weakTopics)[0];

  async function tick(task: PlanTask) {
    if (!log) return;
    const next = toggleTick(log, task);
    setLog(next);
    await saveExamDay(next);
  }

  async function markRound(videoId: string, round: number) {
    try {
      await saveExam(markRevised(exam!, videoId, round));
      setNotice('');
    } catch {
      setNotice('Could not save. Try again.');
    }
  }

  async function remove() {
    if (
      !(await confirmDialog({
        title: `Delete the exam “${exam!.title}”?`,
        message: 'Your notes and reviews stay.',
        confirmLabel: 'Delete exam',
        danger: true,
      }))
    )
      return;
    await deleteExam(exam!.id);
    onSelectExam('');
  }

  function action(task: PlanTask, done: boolean) {
    // The task's next step stands out until it is done; the rest stay quiet.
    const main = done ? 'pl-button' : 'pl-button is-primary';
    switch (task.kind) {
      case 'review':
        return (
          <button type="button" className={main} onClick={onOpenReview}>
            Open review
          </button>
        );
      case 'watch':
        return (
          <button type="button" className={main} onClick={() => void onJump(task.videoId, task.from)}>
            {done ? 'Watch again' : task.from > 0 ? 'Resume' : 'Watch'}
          </button>
        );
      case 'revise':
        return (
          <>
            {saved.has(task.videoId) && (
              <button
                type="button"
                className={main}
                data-open-revision={task.videoId}
                onClick={() =>
                  onOpenLecture(
                    task.videoId,
                    'flashcards',
                    done ? undefined : {examId: exam!.id, title: exam!.title, round: task.round},
                  )
                }
              >
                Open
              </button>
            )}
            <button
              type="button"
              className="pl-button"
              data-mark-revised={task.videoId}
              onClick={() => void markRound(task.videoId, done ? task.round - 1 : task.round)}
            >
              {done ? 'Undo' : 'Mark revised'}
            </button>
          </>
        );
      case 'weak':
        return (
          <button type="button" className={main} onClick={() => onOpenLecture(task.videoId, 'flashcards')}>
            Fix now
          </button>
        );
      case 'mock':
        return (
          <>
            {mockLecture && (
              <button type="button" className={main} onClick={() => onOpenLecture(mockLecture.videoId, 'quiz')}>
                Open quiz
              </button>
            )}
            <button type="button" className="pl-button" data-tick="mock" onClick={() => void tick(task)}>
              {done ? 'Undo' : 'Mark done'}
            </button>
          </>
        );
    }
  }

  return (
    <section className="exam-mode tw:flex tw:flex-col tw:gap-6" aria-labelledby="exam-title">
      <div className="tw:flex tw:flex-wrap tw:items-start tw:justify-between tw:gap-3">
        <div className="tw:flex tw:min-w-0 tw:items-start tw:gap-3">
          <span
            aria-hidden="true"
            className="tw:grid tw:size-11 tw:flex-none tw:place-items-center tw:rounded-2xl tw:bg-lavender tw:text-accent"
          >
            <StudioIcon name="calendar" size={22} />
          </span>
          <div className="tw:min-w-0">
            <h2 id="exam-title" className="tw:m-0 tw:break-words">
              {exam.title}
            </h2>
            <p className="tw:m-0 tw:mt-1 tw:flex tw:flex-wrap tw:items-center tw:gap-x-2 tw:gap-y-1 tw:text-sm tw:text-muted">
              <strong
                data-exam-countdown=""
                className="tw:rounded-full tw:bg-accent tw:px-2.5 tw:py-0.5 tw:text-xs tw:font-extrabold tw:text-on-accent"
              >
                {plan ? countdown(plan) : '…'}
              </strong>
              <span>{formatDay(exam.examDay, {weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'})}</span>
              {plan && plan.daysLeft > 0 && <span>· {PHASE_LABEL[plan.phase]}</span>}
              <span>· {plural(exam.lectureIds.length, 'lecture')}</span>
            </p>
          </div>
        </div>
        <div className="tw:flex tw:flex-wrap tw:items-center tw:gap-2">
          {exams.length > 1 && (
            <select
              aria-label="Choose exam"
              value={exam.id}
              onChange={event => onSelectExam(event.currentTarget.value)}
            >
              {exams.map(item => (
                <option key={item.id} value={item.id}>
                  {item.title} · {formatDay(item.examDay)}
                </option>
              ))}
            </select>
          )}
          <button type="button" className="pl-button" onClick={() => setEditing(true)}>
            Edit
          </button>
          <button type="button" className="pl-button" onClick={() => onSelectExam('new')}>
            New exam
          </button>
          <button type="button" className="pl-button exam-delete" onClick={() => void remove()}>
            Delete
          </button>
          <button type="button" className="pl-button is-primary" onClick={onExit}>
            Back to lecture
          </button>
        </div>
      </div>
      {notice && (
        <p
          role="status"
          className="tw:m-0 tw:rounded-xl tw:border tw:border-solid tw:border-warn-line tw:bg-warn-bg tw:p-3 tw:text-sm tw:text-warn-ink"
        >
          {notice}
        </p>
      )}

      {!plan ? (
        <div className="empty">
          <h3>Building your plan…</h3>
        </div>
      ) : (
        <>
          <div className="tw:flex tw:flex-col tw:gap-3 tw:rounded-3xl tw:border-2 tw:border-solid tw:border-line tw:bg-linear-to-br tw:from-lavender tw:to-surface tw:p-5 tw:anim:animate-pop-in">
            <div className="tw:flex tw:items-end tw:justify-between tw:gap-3">
              <div>
                <strong className="tw:text-xs tw:font-black tw:uppercase tw:tracking-wider tw:text-accent">
                  Readiness
                </strong>
                <p className="tw:m-0 tw:text-sm tw:text-muted">
                  An estimate from watching, revision, memory and weak topics
                </p>
              </div>
              <strong data-exam-readiness="" className="tw:text-3xl tw:font-black tw:leading-none tw:text-ink">
                {plan.readiness}%
              </strong>
            </div>
            <div
              className="tw:h-2.5 tw:overflow-hidden tw:rounded-full tw:bg-canvas"
              role="progressbar"
              aria-label="Exam readiness"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={plan.readiness}
            >
              <div
                className="tw:h-full tw:rounded-full tw:bg-accent tw:transition-[width] tw:duration-500"
                style={{width: plan.readiness + '%'}}
              />
            </div>
            {plan.daysLeft > 0 && (
              <p
                className={
                  'tw:m-0 tw:rounded-xl tw:border tw:border-solid tw:px-3 tw:py-2 tw:text-sm tw:font-semibold ' +
                  STATUS_TONE[plan.status]
                }
                data-exam-status={plan.status}
              >
                {statusLine(plan, exam)}
              </p>
            )}
          </div>

          {plan.daysLeft > 0 && (
            <section aria-labelledby="exam-today-title">
              <div className="tw:mb-3 tw:flex tw:flex-wrap tw:items-baseline tw:justify-between tw:gap-2">
                <h3 id="exam-today-title" className="tw:m-0 tw:text-lg tw:font-extrabold">
                  Today
                </h3>
                {todayMinutes > 0 && (
                  <span className="tw:rounded-full tw:bg-surface-subtle tw:px-3 tw:py-1 tw:text-xs tw:font-bold tw:text-muted">
                    {formatMinutes(doneMinutes)} of {formatMinutes(todayMinutes)} done
                  </span>
                )}
              </div>
              {!checked.length ? (
                <p className="tw:m-0 tw:rounded-2xl tw:border-2 tw:border-dashed tw:border-line tw:p-5 tw:text-center tw:text-sm tw:text-muted">
                  {exam.studyDays.includes(new Date().getDay())
                    ? 'Nothing planned for today.'
                    : 'Not a study day. Rest, or get ahead with Review all.'}
                </p>
              ) : (
                <ul className="tw:m-0 tw:grid tw:list-none tw:gap-2.5 tw:p-0" data-exam-today="">
                  {checked.map(({task, done}) => {
                    const {verb, title, detail} = taskParts(task);
                    return (
                      <li
                        key={taskKey(task)}
                        data-task={taskKey(task)}
                        data-done={done ? 'true' : 'false'}
                        className={
                          'tw:flex tw:flex-wrap tw:items-center tw:gap-3 tw:rounded-2xl tw:border-2 tw:border-solid tw:p-3 tw:transition tw:duration-200 tw:sm:p-4 tw:anim:animate-card-in ' +
                          (done
                            ? 'tw:border-good-line tw:bg-good-bg/40'
                            : 'tw:border-line tw:bg-canvas tw:hover:border-accent/60 tw:hover:shadow-md')
                        }
                      >
                        <span
                          aria-hidden="true"
                          className={
                            'tw:grid tw:size-10 tw:flex-none tw:place-items-center tw:rounded-xl tw:transition tw:duration-300 ' +
                            (done ? 'tw:bg-good tw:text-on-accent' : 'tw:bg-lavender tw:text-accent')
                          }
                        >
                          {done ? <StudioIcon name="check" size={18} /> : TASK_ICON[task.kind]}
                        </span>
                        <span className="tw:flex tw:min-w-0 tw:flex-1 tw:basis-56 tw:flex-col tw:gap-0.5">
                          <span className="tw:text-xs tw:font-black tw:uppercase tw:tracking-wider tw:text-accent">
                            {verb}
                          </span>
                          <span
                            className={
                              'tw:font-bold tw:leading-snug tw:text-ink ' +
                              (done ? 'tw:line-through tw:opacity-70' : '')
                            }
                          >
                            {title}
                          </span>
                          <span className="tw:text-sm tw:text-muted">
                            {detail} · {formatMinutes(task.minutes)}
                          </span>
                          <span className="sr-only">
                            {taskLabel(task)}
                            {done ? ' (done)' : ''}
                          </span>
                        </span>
                        <span className="tw:ml-auto tw:flex tw:flex-wrap tw:gap-2">{action(task, done)}</span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          )}

          {upcoming.length > 0 && (
            <section aria-labelledby="exam-calendar-title">
              <h3 id="exam-calendar-title" className="tw:m-0 tw:mb-3 tw:text-lg tw:font-extrabold">
                Plan to the exam
              </h3>
              <ol
                className="tw:m-0 tw:list-none tw:overflow-hidden tw:rounded-2xl tw:border-2 tw:border-solid tw:border-line tw:bg-canvas tw:p-0"
                data-exam-calendar=""
              >
                {(showAll ? upcoming : upcoming.slice(0, 7)).map(day => (
                  <li
                    key={day.day}
                    data-day={day.day}
                    className="tw:flex tw:flex-wrap tw:items-center tw:justify-between tw:gap-2 tw:border-0 tw:border-b tw:border-solid tw:border-line tw:px-4 tw:py-3 tw:text-sm tw:last:border-b-0"
                  >
                    <span className="tw:flex tw:items-center tw:gap-2">
                      <strong>{formatDay(day.day)}</strong>
                      {day.kind === 'final' && (
                        <span className="tw:rounded-full tw:bg-lavender tw:px-2 tw:py-0.5 tw:text-xs tw:font-bold tw:text-accent">
                          Final day
                        </span>
                      )}
                    </span>
                    <span className="tw:text-muted" title={day.tasks.map(taskLabel).join('\n')}>
                      {daySummary(day)} · {formatMinutes(day.minutes)}
                    </span>
                  </li>
                ))}
              </ol>
              {upcoming.length > 7 && (
                <button type="button" className="pl-link-button tw:mt-2" onClick={() => setShowAll(value => !value)}>
                  {showAll ? 'Show less' : `Show all ${upcoming.length} days`}
                </button>
              )}
            </section>
          )}

          {plan.phase === 'over' && (
            <p>How did it go? Your notes and flashcards stay. Plan the next exam whenever you are ready.</p>
          )}
          {unopened > 0 && plan.daysLeft > 0 && (
            <p className="tw:m-0 tw:text-sm tw:text-muted">
              {plural(unopened, 'lecture')} not opened yet: times are estimates until you open{' '}
              {unopened === 1 ? 'it' : 'them'}.
            </p>
          )}
        </>
      )}
    </section>
  );
}
