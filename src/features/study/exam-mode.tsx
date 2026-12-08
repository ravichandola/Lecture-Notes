/**
 * Exam mode in Study Studio: create an exam from a playlist or picked lectures, then see the countdown, readiness,
 * today's checklist and the plan to the exam. See docs/plans/exam-mode-and-revision-planner.md §1.
 */
import {useEffect, useMemo, useState} from 'react';
import type {FormEvent} from 'react';
import {
  DAILY_MINUTES_OPTIONS, DEFAULT_DAILY_MINUTES, EXAMS_KEY, addDays, checkToday, createExam, markRevised, planExam,
  taskKey, todaysTasks, toggleTick,
} from '../../domain/exam-plan.ts';
import type {Exam, ExamDayLog, ExamPlan, PlanDay, PlanTask, SyllabusLecture} from '../../domain/exam-plan.ts';
import {dayKey} from '../../domain/gamification/days.ts';
import type {Playlist} from '../../domain/playlist.ts';
import {timestamp} from '../../domain/transcript.ts';
import {extensionApi} from '../../platform/extension-api.ts';
import type {StorageListener} from '../../platform/extension-api.ts';
import {HISTORY_CHANNEL} from '../../platform/storage/history.ts';
import type {LectureSummary} from '../../platform/storage/history.ts';
import {deleteExam, loadExamDay, loadExams, saveExam, saveExamDay} from '../../platform/storage/exams.ts';
import {loadSyllabus} from './exam-data.ts';
import {StudioIcon} from './studio-art.tsx';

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
export const formatDay = (day: string, options: Intl.DateTimeFormatOptions = {weekday: 'short', day: 'numeric', month: 'short'}) =>
  dateOf(day).toLocaleDateString('en-IN', options);
export const formatMinutes = (minutes: number) => minutes >= 60
  ? `${Math.floor(minutes / 60)} h${minutes % 60 ? ' ' + (minutes % 60) + ' min' : ''}` : `${minutes} min`;

/** Stored exams, kept fresh when another page changes them. */
export function useExams() {
  const [exams, setExams] = useState<Exam[] | null>(null);
  useEffect(() => {
    let live = true;
    const load = () => void loadExams().then(list => { if (live) setExams(list); });
    load();
    const events = extensionApi()?.storage?.onChanged;
    const listener: StorageListener = (changes, area) => { if (area === 'local' && EXAMS_KEY in changes) load(); };
    events?.addListener(listener);
    return () => { live = false; events?.removeListener(listener); };
  }, []);
  return exams;
}

/** The exam to show: the one asked for, else the nearest upcoming one, else the most recent past one. */
export function pickExam(exams: readonly Exam[], id: string, now = Date.now()) {
  const today = dayKey(new Date(now));
  return exams.find(exam => exam.id === id)
    ?? [...exams].filter(exam => exam.examDay >= today).sort((a, b) => a.examDay.localeCompare(b.examDay))[0]
    ?? [...exams].sort((a, b) => b.examDay.localeCompare(a.examDay))[0];
}

// ---------------------------------------------------------------------------------------------------------
// Form

function ExamForm({exam, lectures, playlists, presetPlaylistId, onSaved, onCancel}: {
  exam?: Exam;
  lectures: readonly LectureSummary[];
  playlists: readonly Playlist[];
  presetPlaylistId?: string;
  onSaved: (exam: Exam) => void;
  onCancel?: () => void;
}) {
  const tomorrow = addDays(dayKey(new Date()), 1);
  const preset = playlists.find(item => item.id === (exam ? exam.playlistId : presetPlaylistId));
  const [title, setTitle] = useState(exam?.title ?? preset?.title ?? '');
  const [examDay, setExamDay] = useState(exam?.examDay ?? addDays(tomorrow, 29));
  const [minutes, setMinutes] = useState(exam?.dailyMinutes ?? DEFAULT_DAILY_MINUTES);
  const [days, setDays] = useState<number[]>(exam?.studyDays ?? [0, 1, 2, 3, 4, 5, 6]);
  const [source, setSource] = useState(exam ? exam.playlistId ?? '' : preset?.id ?? playlists[0]?.id ?? '');
  const [picked, setPicked] = useState<string[]>(exam?.lectureIds ?? []);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const playlist = playlists.find(item => item.id === source);
  const lectureIds = playlist ? playlist.items.map(item => item.videoId) : picked;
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
      const fields = {title, examDay, lectureIds, dailyMinutes: minutes, studyDays: days, playlistId: playlist?.id};
      const base = exam ? {...exam, ...fields, playlistId: playlist?.id} : createExam(fields);
      if (!playlist) delete base.playlistId;
      await saveExam(base);
      onSaved(base);
    } catch {
      setError('Could not save the exam. Try again.');
    } finally {
      setSaving(false);
    }
  }

  return <form className="exam-form tw:flex tw:flex-col tw:gap-4 tw:max-w-2xl" onSubmit={submit} noValidate aria-labelledby="exam-form-title">
    <div>
      <h2 id="exam-form-title" className="tw:m-0">{exam ? 'Edit exam' : 'Plan an exam'}</h2>
      <p className="tw:m-0 tw:text-sm tw:text-muted">Pick the date and the syllabus. You get a day-by-day plan that adjusts itself as you study.</p>
    </div>
    <label className="tw:flex tw:flex-col tw:gap-1 tw:text-sm tw:font-semibold">Exam name
      <input id="exam-title" type="text" value={title} maxLength={120} placeholder="Sem 5 · Operating Systems" onChange={event => setTitle(event.currentTarget.value)} />
    </label>
    <div className="tw:flex tw:flex-wrap tw:gap-4">
      <label className="tw:flex tw:flex-col tw:gap-1 tw:text-sm tw:font-semibold">Exam date
        <input id="exam-date" type="date" value={examDay} min={tomorrow} onChange={event => setExamDay(event.currentTarget.value)} />
      </label>
      <label className="tw:flex tw:flex-col tw:gap-1 tw:text-sm tw:font-semibold">Study time per day
        <select id="exam-minutes" value={minutes} onChange={event => setMinutes(Number(event.currentTarget.value))}>
          {minuteOptions.map(option => <option key={option} value={option}>{formatMinutes(option)}</option>)}
        </select>
      </label>
    </div>
    <fieldset className="tw:m-0 tw:border-0 tw:p-0">
      <legend className="tw:mb-1 tw:text-sm tw:font-semibold">Study days</legend>
      <div className="tw:flex tw:gap-1" role="group">
        {WEEKDAYS.map((label, day) => <button key={day} type="button" className="pl-button" aria-pressed={days.includes(day)}
          aria-label={WEEKDAY_NAMES[day]} data-weekday={day}
          style={days.includes(day) ? {background: 'var(--purple)', color: 'var(--skin-on-accent, var(--canvas))'} : undefined}
          onClick={() => setDays(current => current.includes(day) ? current.filter(item => item !== day) : [...current, day].sort())}>{label}</button>)}
      </div>
    </fieldset>
    <label className="tw:flex tw:flex-col tw:gap-1 tw:text-sm tw:font-semibold">Syllabus
      <select id="exam-source" value={source} onChange={event => setSource(event.currentTarget.value)}>
        {playlists.map(item => <option key={item.id} value={item.id}>Playlist: {item.title} ({plural(item.items.length, 'lecture')})</option>)}
        <option value="">Pick lectures from my library</option>
      </select>
    </label>
    {playlist ? <p className="tw:m-0 tw:text-sm tw:text-muted">{plural(playlist.items.length, 'lecture')}, in playlist order. Reorder the playlist to change the study order.</p>
      : <fieldset className="tw:m-0 tw:max-h-64 tw:overflow-auto tw:rounded-lg tw:border tw:border-solid tw:border-line tw:p-2" aria-label="Syllabus lectures">
        {!lectures.length && <p className="tw:m-0 tw:text-sm tw:text-muted">No saved lectures yet.</p>}
        {lectures.map(lecture => <label key={lecture.videoId} className="tw:flex tw:items-center tw:gap-2 tw:py-1 tw:text-sm">
          <input type="checkbox" checked={picked.includes(lecture.videoId)} data-lecture={lecture.videoId}
            onChange={() => setPicked(current => current.includes(lecture.videoId) ? current.filter(id => id !== lecture.videoId) : [...current, lecture.videoId])} />
          {lecture.title || lecture.videoId}
        </label>)}
      </fieldset>}
    {error && <p role="alert" className="tw:m-0">{error}</p>}
    <div className="tw:flex tw:flex-wrap tw:gap-2">
      <button id="exam-save" type="submit" className="pl-button is-primary" disabled={saving}>{exam ? 'Save changes' : 'Create plan'}</button>
      {onCancel && <button type="button" className="pl-button" onClick={onCancel}>Cancel</button>}
    </div>
  </form>;
}

// ---------------------------------------------------------------------------------------------------------
// Plan view

function taskLabel(task: PlanTask) {
  switch (task.kind) {
    case 'review': return 'Review all';
    case 'watch': return `Watch ${task.title} · ${timestamp(task.from)}–${timestamp(task.to)}`;
    case 'revise': return `Revise ${task.title} · round ${task.round}`;
    case 'weak': return `Fix ${plural(task.count, 'weak topic')} · ${task.title}`;
    case 'mock': return 'Mock test';
  }
}

function daySummary(day: PlanDay) {
  const count = (kind: PlanTask['kind']) => new Set(day.tasks.filter(task => task.kind === kind).map(task => 'videoId' in task ? task.videoId : kind)).size;
  const parts = [
    count('watch') && `Watch ${count('watch')}`,
    count('revise') && `Revise ${count('revise')}`,
    count('weak') && `Weak topics ${count('weak')}`,
    count('mock') && 'Mock test',
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : 'Review only';
}

function statusLine(plan: ExamPlan, exam: Exam) {
  if (plan.status === 'overloaded') return `Needs about ${formatMinutes(plan.minutesPerDay)} a day; you set ${formatMinutes(exam.dailyMinutes)}. Add time or study days, or trim the syllabus.`;
  if (plan.status === 'tight') return `Tight: about ${formatMinutes(plan.minutesPerDay)} a day, with little room for a missed day.`;
  return `On track: about ${formatMinutes(plan.minutesPerDay)} a day.`;
}

function countdown(plan: ExamPlan) {
  if (plan.phase === 'over') return 'Exam is over';
  if (plan.phase === 'exam-day') return 'Exam today. All the best!';
  return plan.daysLeft === 1 ? 'Exam tomorrow' : `${plan.daysLeft} days to go`;
}

const PHASE_LABEL: Record<ExamPlan['phase'], string> = {
  learn: 'Learning', revise: 'Revision', final: 'Final day', 'exam-day': 'Exam day', over: 'Done',
};

export function ExamMode({examId, lectures, playlists, presetPlaylistId, reviewLeft, onSelectExam, onExit, onOpenReview, onOpenLecture, onJump}: {
  /** '' picks the nearest exam, 'new' opens the form. */
  examId: string;
  lectures: readonly LectureSummary[];
  playlists: readonly Playlist[];
  presetPlaylistId?: string;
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
    const bump = () => { clearTimeout(timer); timer = setTimeout(() => setDataVersion(value => value + 1), 800); };
    if (channel) channel.onmessage = bump;
    window.addEventListener('focus', bump);
    return () => { clearTimeout(timer); channel?.close(); window.removeEventListener('focus', bump); };
  }, []);

  const syllabusKey = exam ? exam.id + '|' + exam.lectureIds.join(',') : '';
  useEffect(() => {
    if (!exam) return;
    let live = true;
    void loadSyllabus(exam, lectures, playlists).then(list => { if (live) setSyllabus(list); }).catch(() => { if (live) setSyllabus([]); });
    return () => { live = false; };
    // The exam object changes on every revision tick; only its syllabus matters here.
  }, [syllabusKey, lectures, playlists, dataVersion]);

  const plan = useMemo(() => exam && syllabus ? planExam(exam, syllabus) : null, [exam, syllabus]);

  useEffect(() => {
    if (!plan) return;
    let live = true;
    void loadExamDay(plan.examId).then(stored => {
      if (!live) return;
      const today = todaysTasks(stored, plan);
      setLog(today);
      if (JSON.stringify(stored) !== JSON.stringify(today)) void saveExamDay(today);
    });
    return () => { live = false; };
  }, [plan]);

  if (!exams) return <div className="empty"><h3>Loading your exams…</h3></div>;
  if (examId === 'new' || !exam || editing) {
    return <section className="exam-mode" aria-label="Exam plan">
      <ExamForm key={editing ? exam?.id : 'new'} exam={editing ? exam : undefined} lectures={lectures} playlists={playlists}
        presetPlaylistId={presetPlaylistId}
        onSaved={saved => { setEditing(false); onSelectExam(saved.id); }}
        onCancel={editing ? () => setEditing(false) : exams.length ? () => onSelectExam('') : onExit} />
    </section>;
  }

  const checked = plan && log && syllabus ? checkToday(log.tasks, exam, syllabus, {reviewLeft, ticked: log.ticked}) : [];
  const doneMinutes = checked.filter(item => item.done).reduce((sum, item) => sum + item.task.minutes, 0);
  const todayMinutes = checked.reduce((sum, item) => sum + item.task.minutes, 0);
  const today = dayKey(new Date());
  const upcoming = plan?.days.filter(day => day.day > today) ?? [];
  const saved = new Set(lectures.map(item => item.videoId));
  const unopened = (syllabus ?? []).filter(item => !saved.has(item.videoId)).length;
  const mockLecture = [...(syllabus ?? [])].filter(item => saved.has(item.videoId) && item.noteSections > 0)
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
    if (!confirm(`Delete the exam “${exam!.title}”? Your notes and reviews stay.`)) return;
    await deleteExam(exam!.id);
    onSelectExam('');
  }

  function action(task: PlanTask, done: boolean) {
    switch (task.kind) {
      case 'review': return <button type="button" className="pl-button" onClick={onOpenReview}>Open review</button>;
      case 'watch': return <button type="button" className="pl-button" onClick={() => void onJump(task.videoId, task.from)}>{done ? 'Watch again' : task.from > 0 ? 'Resume' : 'Watch'}</button>;
      case 'revise': return <>
        {saved.has(task.videoId) && <button type="button" className="pl-button" data-open-revision={task.videoId}
          onClick={() => onOpenLecture(task.videoId, 'flashcards', done ? undefined : {examId: exam!.id, title: exam!.title, round: task.round})}>Open</button>}
        <button type="button" className="pl-button" data-mark-revised={task.videoId}
          onClick={() => void markRound(task.videoId, done ? task.round - 1 : task.round)}>{done ? 'Undo' : 'Mark revised'}</button>
      </>;
      case 'weak': return <button type="button" className="pl-button" onClick={() => onOpenLecture(task.videoId, 'flashcards')}>Fix now</button>;
      case 'mock': return <>
        {mockLecture && <button type="button" className="pl-button" onClick={() => onOpenLecture(mockLecture.videoId, 'quiz')}>Open quiz</button>}
        <button type="button" className="pl-button" data-tick="mock" onClick={() => void tick(task)}>{done ? 'Undo' : 'Mark done'}</button>
      </>;
    }
  }

  return <section className="exam-mode tw:flex tw:flex-col tw:gap-4" aria-labelledby="exam-title">
    <div className="tw:flex tw:flex-wrap tw:items-start tw:justify-between tw:gap-3">
      <div>
        <h2 id="exam-title" className="tw:m-0">{exam.title}</h2>
        <p className="tw:m-0 tw:text-sm tw:text-muted">
          <strong data-exam-countdown="">{plan ? countdown(plan) : '…'}</strong> · {formatDay(exam.examDay, {weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'})}
          {plan && plan.daysLeft > 0 && <> · {PHASE_LABEL[plan.phase]}</>} · {plural(exam.lectureIds.length, 'lecture')}
        </p>
      </div>
      <div className="tw:flex tw:flex-wrap tw:gap-2">
        {exams.length > 1 && <select aria-label="Choose exam" value={exam.id} onChange={event => onSelectExam(event.currentTarget.value)}>
          {exams.map(item => <option key={item.id} value={item.id}>{item.title} · {formatDay(item.examDay)}</option>)}
        </select>}
        <button type="button" className="pl-button" onClick={() => setEditing(true)}>Edit</button>
        <button type="button" className="pl-button" onClick={() => onSelectExam('new')}>New exam</button>
        <button type="button" className="pl-button" onClick={() => void remove()}>Delete</button>
        <button type="button" onClick={onExit}>Back to lecture</button>
      </div>
    </div>
    {notice && <p role="status">{notice}</p>}

    {!plan ? <div className="empty"><h3>Building your plan…</h3></div> : <>
      <div className="tw:flex tw:flex-col tw:gap-1">
        <div className="tw:flex tw:items-center tw:justify-between tw:text-sm">
          <span><strong>Readiness</strong> <span className="tw:text-muted">(an estimate from watching, revision, memory and weak topics)</span></span>
          <strong data-exam-readiness="">{plan.readiness}%</strong>
        </div>
        <div className="tw:h-2 tw:overflow-hidden tw:rounded-full tw:bg-line" role="progressbar" aria-label="Exam readiness"
          aria-valuemin={0} aria-valuemax={100} aria-valuenow={plan.readiness}>
          <div className="tw:h-full tw:bg-accent" style={{width: plan.readiness + '%'}} />
        </div>
        {plan.daysLeft > 0 && <p className="tw:m-0 tw:text-sm" data-exam-status={plan.status}>{statusLine(plan, exam)}</p>}
      </div>

      {plan.daysLeft > 0 && <section aria-labelledby="exam-today-title">
        <div className="tw:flex tw:items-baseline tw:justify-between tw:gap-2">
          <h3 id="exam-today-title" className="tw:my-2">Today</h3>
          {todayMinutes > 0 && <span className="tw:text-sm tw:text-muted">{formatMinutes(doneMinutes)} of {formatMinutes(todayMinutes)} done</span>}
        </div>
        {!checked.length ? <p className="tw:text-sm tw:text-muted">{exam.studyDays.includes(new Date().getDay()) ? 'Nothing planned for today.' : 'Not a study day. Rest, or get ahead with Review all.'}</p>
          : <ul className="tw:m-0 tw:flex tw:list-none tw:flex-col tw:gap-2 tw:p-0" data-exam-today="">
            {checked.map(({task, done}) => <li key={taskKey(task)} data-task={taskKey(task)} data-done={done ? 'true' : 'false'}
              className="tw:flex tw:flex-wrap tw:items-center tw:justify-between tw:gap-2 tw:rounded-lg tw:border tw:border-solid tw:border-line tw:p-3 tw:text-sm">
              <span className="tw:flex tw:items-center tw:gap-2">
                <span aria-hidden="true" className={done ? 'tw:text-accent' : 'tw:text-muted'}>{done ? <StudioIcon name="check" size={16} /> : '○'}</span>
                <span style={done ? {textDecoration: 'line-through', opacity: 0.7} : undefined}>{taskLabel(task)}</span>
                <span className="tw:text-sm tw:text-muted">· {formatMinutes(task.minutes)}</span>
                {done && <span className="sr-only">(done)</span>}
              </span>
              <span className="tw:flex tw:gap-2">{action(task, done)}</span>
            </li>)}
          </ul>}
      </section>}

      {upcoming.length > 0 && <section aria-labelledby="exam-calendar-title">
        <h3 id="exam-calendar-title" className="tw:my-2">Plan to the exam</h3>
        <ol className="tw:m-0 tw:flex tw:list-none tw:flex-col tw:gap-1 tw:p-0" data-exam-calendar="">
          {(showAll ? upcoming : upcoming.slice(0, 7)).map(day => <li key={day.day} data-day={day.day}
            className="tw:flex tw:flex-wrap tw:justify-between tw:gap-2 tw:border-0 tw:border-b tw:border-solid tw:border-line tw:py-2 tw:text-sm">
            <span><strong>{formatDay(day.day)}</strong>{day.kind === 'final' && <> · <em>Final day</em></>}</span>
            <span className="tw:text-muted" title={day.tasks.map(taskLabel).join('\n')}>{daySummary(day)} · {formatMinutes(day.minutes)}</span>
          </li>)}
        </ol>
        {upcoming.length > 7 && <button type="button" className="pl-link-button" onClick={() => setShowAll(value => !value)}>
          {showAll ? 'Show less' : `Show all ${upcoming.length} days`}</button>}
      </section>}

      {plan.phase === 'over' && <p>How did it go? Your notes and flashcards stay. Plan the next exam whenever you are ready.</p>}
      {unopened > 0 && plan.daysLeft > 0 && <p className="tw:m-0 tw:text-sm tw:text-muted">
        {plural(unopened, 'lecture')} not opened yet: times are estimates until you open {unopened === 1 ? 'it' : 'them'}.</p>}
    </>}
  </section>;
}
