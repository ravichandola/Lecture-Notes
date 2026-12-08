/**
 * Review all: one flashcard session across every lecture and language, plus the settings that size it and the
 * due-count summary for the header. See docs/plans/global-review-and-reminders.md §3.
 */
import {useCallback, useEffect, useRef, useState} from 'react';
import {DAILY_CAP_OPTIONS, NEW_PER_DAY_OPTIONS, isNewCard} from '../../domain/global-review.ts';
import type {ReviewSettings} from '../../domain/global-review.ts';
import {LANGUAGES, isSupportedLanguage} from '../../domain/languages.ts';
import type {Revision, WeakTopic} from '../../domain/lecture.ts';
import type {CardSchedule, Rating} from '../../domain/review-schedule.ts';
import {
  HISTORY_CHANNEL, changeRevision, isOwnHistoryChange, readFrameNear, readLectureParts, readRevision, scanReviewSources,
} from '../../platform/storage/history.ts';
import {loadReviewSettings, noteReviewed, saveReviewSettings} from '../../platform/storage/review-day.ts';
import {recordStudy} from '../../ui/fx/xp-store.ts';
import {TimeLink} from '../notes/note-content.tsx';
import {withAiQuestions} from './ai-questions.ts';
import {answersToGrade, applyGrades, buildScorecard} from '../../domain/recall-grade.ts';
import type {CardOutcome, RecallGrade, Scorecard} from '../../domain/recall-grade.ts';
import {gradeRecallAnswers} from '../../platform/ai/client.ts';
import {Mascot} from './answer-feedback.tsx';
import {FlashcardCard} from './flashcards.tsx';
import type {AttemptOutcome} from './flashcards.tsx';
import {loadTodaysDeck} from './global-deck.ts';
import type {GlobalDeck, GlobalFlashcard} from './global-deck.ts';
import {applyRating, cardKey, deferCard, dropLecture, lectureKey, sessionStats, startSession, syncLecture} from './review-session.ts';
import type {ReviewSession} from './review-session.ts';
import {isRetryDue, listWeakTopics, localMidnight, newlyResolvedTopics, rateRevision} from './revision.ts';
import type {Flashcard} from './revision.ts';
import {StudioIcon} from './studio-art.tsx';
import {useExams} from './exam-mode.tsx';
import {examDayFor} from '../../platform/storage/exams.ts';
import {dayKey} from '../../domain/gamification/days.ts';

type Summary = Pick<GlobalDeck, 'lectures' | 'minutes'> & {count: number};

const loadToday = () => loadTodaysDeck();

const plural = (n: number, word: string) => n + ' ' + word + (n === 1 ? '' : 's');
const languageLabel = (language: string) => isSupportedLanguage(language) ? LANGUAGES[language].label : language;

/**
 * Today's global review size for the header and sidebar. Recomputed when `version` changes, when any page saves
 * study data (debounced), and when the window regains focus.
 */
export function useGlobalReviewSummary(version: number): Summary | null {
  const [summary, setSummary] = useState<Summary | null>(null);
  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const run = () => void loadToday()
      .then(deck => { if (live) setSummary({count: deck.cards.length, lectures: deck.lectures, minutes: deck.minutes}); })
      .catch(() => {});
    const schedule = () => { clearTimeout(timer); timer = setTimeout(run, 800); };
    run();
    const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(HISTORY_CHANNEL) : null;
    if (channel) channel.onmessage = schedule;
    window.addEventListener('focus', schedule);
    return () => {
      live = false;
      clearTimeout(timer);
      channel?.close();
      window.removeEventListener('focus', schedule);
    };
  }, [version]);
  return summary;
}

/** Daily review size, shown in Studio settings. Saves on change and then calls `onSaved`. */
export function ReviewSettingsFields({onSaved}: {onSaved: () => void}) {
  const [settings, setSettings] = useState<ReviewSettings | null>(null);
  useEffect(() => { void loadReviewSettings().then(setSettings); }, []);
  if (!settings) return null;
  async function update(patch: Partial<ReviewSettings>) {
    const next = {...settings!, ...patch};
    setSettings(next);
    await saveReviewSettings(next);
    onSaved();
  }
  return <div className="studio-appearance" data-review-settings="">
    <div>
      <strong>Daily review</strong>
      <p>How much Review all asks of you each day, across every lecture.</p>
    </div>
    <div className="tw:flex tw:flex-wrap tw:items-center tw:gap-3">
      <label className="tw:flex tw:items-center tw:gap-2 tw:text-sm">Reviews
        <select id="review-daily-cap" value={settings.dailyCap ?? 'none'}
          onChange={event => void update({dailyCap: event.currentTarget.value === 'none' ? null : Number(event.currentTarget.value)})}>
          {DAILY_CAP_OPTIONS.map(option => <option key={String(option)} value={option ?? 'none'}>{option ?? 'No limit'}</option>)}
        </select>
      </label>
      <label className="tw:flex tw:items-center tw:gap-2 tw:text-sm">New cards
        <select id="review-new-per-day" value={settings.newPerDay}
          onChange={event => void update({newPerDay: Number(event.currentTarget.value)})}>
          {NEW_PER_DAY_OPTIONS.map(option => <option key={option} value={option}>{option}</option>)}
        </select>
      </label>
      <label className="tw:flex tw:items-center tw:gap-2 tw:text-sm">
        <input id="review-interleave" type="checkbox" checked={settings.interleave}
          onChange={event => void update({interleave: event.currentTarget.checked})} /> Mix lectures
      </label>
    </div>
  </div>;
}

interface FinishedSummary {
  weak: {videoId: string; language: string; title: string; topic: WeakTopic}[];
  tomorrow: number | null;
}

export function GlobalReview({version, examOnly: initialExamOnly = false, onExit, onJump, onOpenLecture}: {
  version: number;
  /** Start with only upcoming exams' syllabus cards. */
  examOnly?: boolean;
  onExit: () => void;
  onJump: (videoId: string, start: number) => void | Promise<void>;
  onOpenLecture: (videoId: string, language: string) => void;
}) {
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [session, setSession] = useState<ReviewSession>(() => startSession([]));
  const [planned, setPlanned] = useState<Summary>({count: 0, lectures: 0, minutes: 0});
  const [pending, setPending] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [notice, setNotice] = useState('');
  const [finished, setFinished] = useState<FinishedSummary | null>(null);
  const [reload, setReload] = useState(0);
  const [examOnly, setExamOnly] = useState(initialExamOnly);
  const [writing, setWriting] = useState<{done: number; total: number} | null>(null);
  const [outcomes, setOutcomes] = useState<CardOutcome[]>([]);
  /** End-of-session AI scoring of every typed answer, in one request. */
  const [scoring, setScoring] = useState<{state: 'idle' | 'scoring' | 'done' | 'unavailable' | 'failed'; graded?: CardOutcome[]}>({state: 'idle'});
  const [scoreAttempt, setScoreAttempt] = useState(0);
  const exams = useExams();
  const today = dayKey(new Date());
  const examsAhead = exams?.filter(exam => exam.examDay > today) ?? [];
  const saving = useRef(false);
  const workspace = useRef<HTMLDivElement>(null);
  const sessionRef = useRef(session);
  sessionRef.current = session;
  const revisions = useRef(new Map<string, Revision>());
  const titles = useRef(new Map<string, string>());

  useEffect(() => {
    let live = true;
    const controller = new AbortController();
    setStatus('loading');
    setFinished(null);
    setNotice('');
    setWriting(null);
    setOutcomes([]);
    setScoring({state: 'idle'});
    void loadTodaysDeck(Date.now(), {examOnly}).then(async deck => {
      // Sharper AI-written questions; cached ones are instant, and any failure keeps the template questions.
      const cards = await withAiQuestions(deck.cards, 'english', {
        signal: controller.signal,
        onProgress: (done, total) => { if (live) setWriting({done, total}); },
      }).catch(() => deck.cards);
      return {...deck, cards};
    }).then(deck => {
      if (!live) return;
      for (const card of deck.cards) titles.current.set(card.videoId, card.lectureTitle);
      revisions.current.clear();
      setSession(startSession(deck.cards));
      setPlanned({count: deck.cards.length, lectures: deck.lectures, minutes: deck.minutes});
      setStatus('ready');
    }).catch(() => { if (live) setStatus('error'); });
    return () => { live = false; controller.abort(); };
  }, [version, reload, examOnly]);

  // Ratings saved in another tab: drop or refresh the affected cards.
  useEffect(() => {
    const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(HISTORY_CHANNEL) : null;
    if (!channel) return;
    channel.onmessage = ({data}) => {
      if (isOwnHistoryChange(data) || typeof data?.videoId !== 'string') return;
      const videoId: string = data.videoId;
      if (data.type === 'deleted') { setSession(current => dropLecture(current, videoId)); return; }
      if (data.type !== 'revision-updated') return;
      const languages = new Set(sessionRef.current.queue.filter(card => card.videoId === videoId).map(card => card.language));
      for (const language of languages) {
        void readLectureParts(videoId, language).then(parts => {
          const revision = readRevision(parts.find(part => part.part === 'revision:' + language)?.value);
          setSession(current => syncLecture(current, videoId, language, revision));
        }).catch(() => {});
      }
    };
    return () => channel.close();
  }, []);

  const card = session.queue[0];

  // When the queue empties after some ratings: weak topics left in the lectures studied, and tomorrow's load.
  useEffect(() => {
    if (status !== 'ready' || card || !session.done || finished) return;
    const weak = session.touched.flatMap(key => {
      const revision = revisions.current.get(key);
      const [videoId, language] = key.split('|');
      return revision ? listWeakTopics(revision).slice(0, 3).map(topic => ({videoId, language, title: titles.current.get(videoId) || videoId, topic})) : [];
    }).slice(0, 6);
    setFinished({weak, tomorrow: null});
    void scanReviewSources(localMidnight(Date.now(), 1) + 1)
      .then(sources => setFinished(current => current && {...current, tomorrow: sources.reduce((sum, item) => sum + item.reviewedDue, 0)}))
      .catch(() => {});
  }, [status, card, session, finished]);

  // Session over: send every typed answer to the AI together and build the scorecard from its scores.
  const sessionOver = status === 'ready' && !card && session.done > 0;
  useEffect(() => {
    if (!sessionOver) return;
    const pendingAnswers = answersToGrade(outcomes);
    if (!pendingAnswers.length) { setScoring({state: 'done'}); return; }
    let live = true;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 60000);
    setScoring({state: 'scoring'});
    const languages = outcomes.map(outcome => outcome.language).filter(Boolean) as string[];
    const language = languages.sort((a, b) => languages.filter(x => x === b).length - languages.filter(x => x === a).length)[0];
    void gradeRecallAnswers(pendingAnswers.map(({item}, id) => ({id, ...item})), language, controller.signal).then(byId => {
      if (!live) return;
      if (!byId) { setScoring({state: 'unavailable'}); return; }
      const grades = new Map<string, RecallGrade>();
      for (const [id, grade] of byId) grades.set(pendingAnswers[id].key, grade);
      const graded = applyGrades(outcomes, grades);
      setScoring({state: 'done', graded});
    }).catch(() => { if (live) setScoring({state: 'failed'}); }).finally(() => clearTimeout(timer));
    return () => { live = false; controller.abort(); clearTimeout(timer); };
    // Outcomes only change while cards are left, so this runs once per session (and per "Try again").
  }, [sessionOver, scoreAttempt]);

  async function rate(rated: GlobalFlashcard, rating: Rating, outcome: AttemptOutcome) {
    if (saving.current) return;
    saving.current = true;
    setPending(true);
    setNotice('');
    try {
      let prior: CardSchedule | undefined;
      let accepted = false;
      let resolved: ReturnType<typeof newlyResolvedTopics> = [];
      const examDay = await examDayFor(rated.videoId).catch(() => undefined);
      const revision = await changeRevision(rated.videoId, rated.language, current => {
        const next = rateRevision(current, rated, rating, Date.now(), examDay);
        prior = current.cards[rated.id];
        accepted = next !== current;
        resolved = accepted ? newlyResolvedTopics(current.weakTopics, next.weakTopics) : [];
        return next;
      });
      revisions.current.set(lectureKey(rated.videoId, rated.language), revision);
      if (accepted) {
        const previous = prior as CardSchedule | undefined;
        void noteReviewed(isNewCard({sourceType: rated.sourceType, state: previous}));
        void recordStudy({type: 'card', cardId: rated.videoId + ':' + rated.id, rating,
          previous: previous ? {intervalDays: previous.intervalDays, reps: previous.reps, lastReviewedAt: previous.lastReviewedAt} : null});
        for (const {topicKey, missedAt} of resolved)
          void recordStudy({type: 'weak-resolved', videoId: rated.videoId, language: rated.language, topicKey, missedAt});
      } else {
        setNotice('Skipped a card that was already reviewed elsewhere or reached its lecture’s daily limit.');
      }
      setSession(current => applyRating(current, rated, rating, revision, accepted));
      setOutcomes(current => [...current, {...outcome, key: cardKey(rated), lectureTitle: rated.lectureTitle, language: rated.language}]);
      setAttempt(value => value + 1);
      workspace.current?.focus();
    } catch {
      setNotice('Could not save this review. Try again.');
    } finally {
      saving.current = false;
      setPending(false);
    }
  }

  const loadFrame = useCallback((item: Flashcard) => readFrameNear(item.videoId ?? '', item.start), []);
  const total = session.done + session.queue.length;
  const stats = sessionStats(session);
  const percent = total ? Math.round(session.done / total * 100) : 0;
  const scorecard = buildScorecard(scoring.graded ?? outcomes);
  const typedAnswers = answersToGrade(outcomes).length;
  const chip = 'tw:inline-flex tw:items-center tw:gap-1.5 tw:rounded-full tw:border tw:border-line tw:bg-surface tw:px-3 tw:py-1.5 tw:text-xs tw:font-bold tw:text-body';
  const button = 'tw:inline-flex tw:min-h-10 tw:cursor-pointer tw:items-center tw:gap-2 tw:rounded-xl tw:border tw:border-line tw:bg-surface tw:px-4 tw:text-sm tw:font-bold tw:text-ink tw:transition tw:duration-200 tw:hover:-translate-y-0.5 tw:hover:border-line-strong tw:hover:bg-lavender tw:active:scale-95';

  return <section className="global-review tw:mx-auto tw:grid tw:max-w-4xl tw:gap-5" aria-labelledby="global-review-title">
    <header className="tw:relative tw:overflow-hidden tw:rounded-3xl tw:border tw:border-line tw:bg-[linear-gradient(135deg,color-mix(in_srgb,var(--purple)_14%,var(--surface)),var(--surface)_55%,color-mix(in_srgb,#ec4899_10%,var(--surface)))] tw:p-5 tw:sm:p-6 tw:anim:animate-rise-in">
      <span aria-hidden="true" className="tw:pointer-events-none tw:absolute tw:-top-16 tw:-right-10 tw:h-48 tw:w-48 tw:rounded-full tw:bg-[radial-gradient(circle,color-mix(in_srgb,var(--purple)_28%,transparent),transparent_70%)] tw:anim:animate-float" />
      <div className="tw:relative tw:flex tw:flex-wrap tw:items-start tw:justify-between tw:gap-4">
        <div className="tw:flex tw:items-center tw:gap-4">
          <Mascot mood="happy" size={56} className="tw:hidden tw:flex-none tw:sm:block tw:anim:animate-float" />
          <div>
            <h2 id="global-review-title" className="tw:m-0 tw:text-3xl tw:font-extrabold tw:tracking-tight tw:text-ink">Today’s review</h2>
            <p className="tw:mt-1 tw:mb-0 tw:text-sm tw:text-muted" data-review-plan="">
              {status === 'ready' && planned.count
                ? `${plural(planned.count, 'card')} from ${plural(planned.lectures, 'lecture')} · about ${planned.minutes} min`
                : examOnly ? 'Due cards from your exam syllabus.' : 'Every lecture’s due cards in one session.'}
            </p>
          </div>
        </div>
        <div className="tw:flex tw:flex-wrap tw:gap-2">
          {(examsAhead.length > 0 || examOnly) && <button type="button" id="review-exam-only" className={button + ' tw:aria-pressed:border-accent tw:aria-pressed:bg-lavender tw:aria-pressed:text-accent'} aria-pressed={examOnly}
            title={examsAhead.length === 1 ? `Only cards from ${examsAhead[0].title}` : 'Only cards from your upcoming exams’ lectures'}
            onClick={() => setExamOnly(value => !value)}>
            <StudioIcon name="calendar" size={14} /> {examsAhead.length === 1 ? 'Only ' + examsAhead[0].title : 'Exam only'}</button>}
          <button type="button" className={button} onClick={onExit}>← Back to lecture</button>
        </div>
      </div>

      {status === 'ready' && total > 0 && <div className="tw:relative tw:mt-5 tw:grid tw:gap-3">
        <div className="tw:flex tw:items-center tw:gap-3">
          <div className="tw:h-3 tw:flex-1 tw:overflow-hidden tw:rounded-full tw:bg-[color-mix(in_srgb,var(--line)_80%,transparent)]" role="progressbar"
            aria-label="Review progress" aria-valuemin={0} aria-valuemax={total} aria-valuenow={session.done}>
            <div className="tw:relative tw:h-full tw:rounded-full tw:bg-[linear-gradient(90deg,var(--purple),#ec4899,#f59e0b)] tw:transition-[width] tw:duration-700 tw:ease-out"
              style={{width: Math.max(percent, session.done ? 4 : 0) + '%'}}>
              <span aria-hidden="true" className="tw:absolute tw:inset-0 tw:bg-[linear-gradient(90deg,transparent,rgba(255,255,255,.45),transparent)] tw:bg-[length:200%_100%] tw:anim:animate-shine" />
            </div>
          </div>
          <span className="tw:text-sm tw:font-extrabold tw:tabular-nums tw:text-accent">{percent}%</span>
        </div>
        {card && <div className="tw:flex tw:flex-wrap tw:gap-2" aria-hidden="true">
          <span className={chip}>✅ {session.done} reviewed</span>
          <span className={chip}>📚 {plural(session.queue.length, 'card')} left</span>
          <span className={chip + ' tw:hidden tw:sm:inline-flex'}>⌨️ Space to check · 1–4 to rate</span>
        </div>}
      </div>}
    </header>

    {notice && <p role="status" className="tw:m-0 tw:rounded-xl tw:border tw:border-warn-line tw:bg-warn-bg tw:px-4 tw:py-2.5 tw:text-sm tw:text-warn-ink">{notice}</p>}

    {status === 'loading' ? <div className="empty tw:grid tw:justify-items-center tw:gap-3 tw:rounded-3xl tw:border tw:border-dashed tw:border-line tw:p-10 tw:text-center">
      <Mascot mood="calm" size={72} className="tw:anim:animate-float" />
      <h3 className="tw:m-0 tw:text-lg tw:font-bold tw:text-muted">{writing?.total
        ? `✨ AI is writing sharper questions… ${writing.done} / ${writing.total}` : 'Building today’s review…'}</h3>
      {!!writing?.total && <div className="tw:h-2 tw:w-56 tw:overflow-hidden tw:rounded-full tw:bg-line">
        <div className="tw:h-full tw:rounded-full tw:bg-accent tw:transition-[width] tw:duration-500" style={{width: writing.done / writing.total * 100 + '%'}} />
      </div>}
    </div>
      : status === 'error' ? <div className="studio-load-error tw:grid tw:justify-items-start tw:gap-3 tw:rounded-2xl tw:border tw:border-bad-line tw:bg-bad-bg tw:p-5 tw:text-bad-ink" role="alert"><p className="tw:m-0">Could not build today’s review.</p>
        <button type="button" className={button} onClick={() => setReload(value => value + 1)}>Try again</button></div>
      : <div className="flashcards-workspace tw:grid tw:gap-4 tw:outline-none" ref={workspace} tabIndex={-1}>
        {card ? <>
          <p className="tw:sr-only">{session.done} reviewed · {plural(session.queue.length, 'card')} left · 1–4 to rate after checking</p>
          <FlashcardCard key={cardKey(card) + ':' + attempt} card={card} videoId={card.videoId}
            canRate retry={isRetryDue(card.state, Date.now())} pending={pending}
            counter={(session.done + 1) + ' / ' + total}
            context={<span className="flashcard-lecture tw:max-w-full tw:truncate tw:font-bold tw:text-ink tw:sm:max-w-[60%]" data-lecture={card.videoId}
              title={card.lectureTitle}>📖 {card.lectureTitle} · {languageLabel(card.language)}</span>}
            onRate={(rating, outcome) => void rate(card, rating, outcome)}
            onDeferRetry={() => { setSession(current => deferCard(current, card)); setAttempt(value => value + 1); }}
            onJump={start => onJump(card.videoId, start)}
            loadFrame={loadFrame} />
        </> : <div className="flashcards-caught-up tw:grid tw:justify-items-center tw:gap-4 tw:rounded-3xl tw:border tw:border-good-line tw:bg-[linear-gradient(160deg,var(--teal-bg),var(--surface))] tw:p-8 tw:text-center tw:anim:animate-card-in" data-review-done="">
          <Mascot mood="happy" size={104} className="tw:anim:animate-float" />
          {session.done > 0 ? <>
            <p role="status" className="tw:m-0 tw:text-base tw:text-body"><strong className="tw:block tw:text-2xl tw:font-extrabold tw:text-ink">Session complete.</strong> {plural(session.done, 'review')} saved
              {stats.missed > 0 && ` · Missed ${stats.missed} · Recalled on retry ${stats.recalled} · To review tomorrow ${stats.tomorrow}`}</p>
            {scoring.state === 'scoring' ? <div className="tw:grid tw:w-full tw:justify-items-center tw:gap-3 tw:rounded-3xl tw:border tw:border-line tw:bg-surface tw:p-6" role="status">
              <span aria-hidden="true" className="tw:h-8 tw:w-8 tw:animate-spin tw:rounded-full tw:border-4 tw:border-accent tw:border-t-transparent" />
              <p className="tw:m-0 tw:font-bold tw:text-ink">✨ AI is scoring your {plural(typedAnswers, 'answer')}…</p>
              <p className="tw:m-0 tw:text-sm tw:text-muted">All answers go together in one check. Your scorecard appears here.</p>
            </div> : scorecard.total > 0 && <>
              {scoring.state === 'unavailable' && <p className="tw:m-0 tw:text-sm tw:text-muted">Connect Gemini (or turn on Chrome built-in AI) in Settings for AI scores. This scorecard uses your own ratings.</p>}
              {scoring.state === 'failed' && <p className="tw:m-0 tw:flex tw:flex-wrap tw:items-center tw:justify-center tw:gap-2 tw:text-sm tw:text-bad-ink">Could not score your answers with AI, so this uses your own ratings.
                <button type="button" className={button} onClick={() => setScoreAttempt(value => value + 1)}>Try AI scoring again</button></p>}
              <ScorecardView scorecard={scorecard} />
            </>}
            {finished?.tomorrow != null && <p className="tw:m-0 tw:text-sm tw:text-muted">{finished.tomorrow
              ? `Tomorrow: about ${plural(finished.tomorrow, 'card')} due.` : 'Nothing is scheduled for tomorrow yet.'}</p>}
            {!!finished?.weak.length && <section className="weak-topics tw:w-full tw:text-left" aria-label="Weak topics in today’s lectures">
              <h4>Weak topics to revisit</h4>
              <ul>{finished.weak.map(item => <li key={item.videoId + item.language + item.topic.key}>
                <div className="weak-topic-info"><strong>{item.topic.topic}</strong><small>{item.title} · {languageLabel(item.language)}</small></div>
                <div className="weak-topic-actions">
                  <TimeLink videoId={item.videoId} start={item.topic.start} onJump={start => onJump(item.videoId, start)} />
                  <button type="button" onClick={() => onOpenLecture(item.videoId, item.language)}>Open flashcards</button>
                </div>
              </li>)}</ul>
            </section>}
          </> : <p className="tw:m-0 tw:text-lg tw:font-semibold tw:text-ink">{examOnly ? 'All caught up on your exam syllabus. Turn off the exam filter to review other lectures.'
            : 'All caught up! No cards are due across your lectures right now.'}</p>}
          <button type="button" className={button} onClick={onExit}><StudioIcon name="library" size={15} /> Back to lecture</button>
        </div>}
      </div>}
  </section>;
}

const VERDICT_ROW = {
  correct: {icon: '✅', label: 'Correct', tone: 'tw:border-good-line tw:bg-good-bg tw:text-good-ink'},
  partial: {icon: '🤏', label: 'Partly right', tone: 'tw:border-warn-line tw:bg-warn-bg tw:text-warn-ink'},
  incorrect: {icon: '❌', label: 'Incorrect', tone: 'tw:border-bad-line tw:bg-bad-bg tw:text-bad-ink'},
} as const;

function headline(accuracy: number) {
  if (accuracy >= 90) return 'Outstanding! 🏆';
  if (accuracy >= 70) return 'Great job! 🌟';
  if (accuracy >= 50) return 'Good effort! 💪';
  return 'Keep practising 🌱';
}

/** End-of-session scorecard: accuracy, counts and every question with how it went. */
function ScorecardView({scorecard}: {scorecard: Scorecard}) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setShown(scorecard.accuracy));
    return () => cancelAnimationFrame(frame);
  }, [scorecard.accuracy]);
  const radius = 52;
  const length = 2 * Math.PI * radius;
  const color = scorecard.accuracy >= 70 ? 'var(--teal)' : scorecard.accuracy >= 50 ? 'var(--amber)' : 'var(--rose)';
  const tiles = [
    {label: 'Correct', value: scorecard.correct, tone: 'tw:text-good-ink tw:bg-good-bg tw:border-good-line'},
    {label: 'Partly right', value: scorecard.partial, tone: 'tw:text-warn-ink tw:bg-warn-bg tw:border-warn-line'},
    {label: 'Incorrect', value: scorecard.incorrect, tone: 'tw:text-bad-ink tw:bg-bad-bg tw:border-bad-line'},
    ...scorecard.averageScore !== null ? [{label: 'Avg AI score', value: scorecard.averageScore, tone: 'tw:text-accent tw:bg-lavender tw:border-line'}] : [],
  ];
  return <section className="review-scorecard tw:grid tw:w-full tw:gap-5 tw:rounded-3xl tw:border tw:border-line tw:bg-surface tw:p-5 tw:text-left tw:sm:p-6 tw:anim:animate-rise-in"
    aria-label="Scorecard" data-scorecard="">
    <div className="tw:flex tw:flex-wrap tw:items-center tw:gap-6">
      <div className="tw:relative tw:grid tw:h-32 tw:w-32 tw:flex-none tw:place-items-center" role="img" aria-label={`Accuracy ${scorecard.accuracy}%`}>
        <svg width="128" height="128" viewBox="0 0 128 128" className="tw:absolute tw:inset-0 tw:-rotate-90" aria-hidden="true">
          <circle cx="64" cy="64" r={radius} fill="none" stroke="var(--line)" strokeWidth="12" />
          <circle cx="64" cy="64" r={radius} fill="none" stroke={color} strokeWidth="12" strokeLinecap="round"
            strokeDasharray={length} strokeDashoffset={length * (1 - shown / 100)}
            className="tw:transition-[stroke-dashoffset] tw:duration-[1400ms] tw:ease-out" />
        </svg>
        <div className="tw:text-center">
          <div className="tw:text-3xl tw:font-extrabold tw:tabular-nums tw:text-ink">{scorecard.accuracy}%</div>
          <div className="tw:text-[11px] tw:font-bold tw:uppercase tw:tracking-wider tw:text-muted">accuracy</div>
        </div>
      </div>
      <div className="tw:grid tw:min-w-0 tw:flex-1 tw:gap-3">
        <h3 className="tw:m-0 tw:text-2xl tw:font-extrabold tw:text-ink">{headline(scorecard.accuracy)}</h3>
        <div className="tw:grid tw:grid-cols-2 tw:gap-2 tw:sm:grid-cols-4">
          {tiles.map((tile, index) => <div key={tile.label}
            className={'tw:rounded-2xl tw:border tw:px-3 tw:py-2.5 tw:anim:animate-pop-in ' + tile.tone}
            style={{animationDelay: index * 80 + 'ms'}}>
            <div className="tw:text-2xl tw:font-extrabold tw:tabular-nums">{tile.value}</div>
            <div className="tw:text-xs tw:font-bold">{tile.label}</div>
          </div>)}
        </div>
      </div>
    </div>

    <div className="tw:grid tw:gap-2">
      <h4 className="tw:m-0 tw:text-xs tw:font-bold tw:uppercase tw:tracking-wider tw:text-muted">Question by question</h4>
      <ol className="tw:m-0 tw:grid tw:list-none tw:gap-2 tw:p-0">
        {scorecard.items.map((item, index) => {
          const row = VERDICT_ROW[item.verdict];
          return <li key={item.key} data-verdict={item.verdict}>
            <details className={'tw:group tw:rounded-2xl tw:border tw:px-4 tw:py-3 ' + row.tone}>
              <summary className="tw:flex tw:cursor-pointer tw:list-none tw:items-start tw:gap-3">
                <span aria-hidden="true" className="tw:text-lg tw:leading-6">{row.icon}</span>
                <span className="tw:min-w-0 tw:flex-1">
                  <span className="tw:block tw:font-bold tw:text-ink">{index + 1}. {item.question}</span>
                  <span className="tw:mt-0.5 tw:flex tw:flex-wrap tw:gap-x-2 tw:text-xs tw:font-semibold">
                    <span>{row.label}{typeof item.score === 'number' ? ` · ${item.score}/100` : ''}</span>
                    {item.source === 'ai' && <span>· ✨ AI checked</span>}
                    {item.forgot && <span>· Didn’t remember</span>}
                    {item.recovered && <span>· 🔁 Got it on retry</span>}
                  </span>
                </span>
                <span aria-hidden="true" className="tw:text-xs tw:transition-transform tw:group-open:rotate-180">▾</span>
              </summary>
              <div className="tw:mt-3 tw:grid tw:gap-1.5 tw:border-t tw:border-current/15 tw:pt-3 tw:text-sm tw:text-ink">
                {item.lectureTitle && <p className="tw:m-0 tw:text-xs tw:text-muted">📖 {item.lectureTitle}</p>}
                {item.answer && <p className="tw:m-0"><strong>Your answer:</strong> {item.answer}</p>}
                {item.feedback && <p className="tw:m-0"><strong>Feedback:</strong> {item.feedback}</p>}
                {item.missing && item.verdict !== 'correct' && <p className="tw:m-0"><strong>Missed:</strong> {item.missing}</p>}
                {!item.answer && !item.feedback && <p className="tw:m-0 tw:text-muted">No answer written.</p>}
              </div>
            </details>
          </li>;
        })}
      </ol>
    </div>
  </section>;
}
