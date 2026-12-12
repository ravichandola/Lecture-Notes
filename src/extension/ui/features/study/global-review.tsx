/**
 * Review all: one flashcard session across every lecture and language, plus the settings that size it and the
 * due-count summary for the header. See docs/plans/global-review-and-reminders.md §3.
 */
import {useCallback, useEffect, useRef, useState} from 'react';
import {DAILY_CAP_OPTIONS, NEW_PER_DAY_OPTIONS, isNewCard} from '../../../backend/domain/global-review.ts';
import type {ReviewSettings} from '../../../backend/domain/global-review.ts';
import {LANGUAGES, isSupportedLanguage} from '../../../backend/domain/languages.ts';
import type {Revision, WeakTopic} from '../../../backend/domain/lecture.ts';
import type {CardSchedule, Rating} from '../../../backend/domain/review-schedule.ts';
import {
  HISTORY_CHANNEL,
  changeRevision,
  isOwnHistoryChange,
  readFrameNear,
  readLectureParts,
  readRevision,
  scanReviewSources,
} from '../../../backend/database/history.ts';
import {loadReviewSettings, noteReviewed, saveReviewSettings} from '../../../backend/database/review-day.ts';
import {recordStudy} from '../../common/fx/xp-store.ts';
import {TimeLink} from '../notes/note-content.tsx';
import {withAiQuestions} from './ai-questions.ts';
import {ratingForGrade} from '../../../backend/domain/recall-grade.ts';
import type {CardOutcome, RecallGrade} from '../../../backend/domain/recall-grade.ts';
import {hasStudyAi} from '../../../backend/platform/ai/client.ts';
import {SessionScorecard} from './session-scorecard.tsx';
import {Mascot} from './answer-feedback.tsx';
import {FlashcardCard} from './flashcards.tsx';
import type {AttemptOutcome} from './flashcards.tsx';
import {loadTodaysDeck} from '../../../backend/study/global-deck.ts';
import type {GlobalDeck, GlobalFlashcard} from '../../../backend/study/global-deck.ts';
import {
  applyRating,
  cardKey,
  deferCard,
  dropLecture,
  lectureKey,
  parkCard,
  settleParked,
  sessionStats,
  startSession,
  syncLecture,
} from './review-session.ts';
import type {ReviewSession} from './review-session.ts';
import {
  isRetryDue,
  listWeakTopics,
  localMidnight,
  newlyResolvedTopics,
  rateRevision,
} from '../../../backend/study/revision.ts';
import type {Flashcard} from '../../../backend/study/revision.ts';
import {StudioIcon} from './studio-art.tsx';
import {useExams} from './exam-mode.tsx';
import {examDayFor} from '../../../backend/database/exams.ts';
import {dayKey} from '../../../backend/domain/gamification/days.ts';

type Summary = Pick<GlobalDeck, 'lectures' | 'minutes'> & {count: number};

const loadToday = () => loadTodaysDeck();

const plural = (n: number, word: string) => n + ' ' + word + (n === 1 ? '' : 's');
const languageLabel = (language: string) => (isSupportedLanguage(language) ? LANGUAGES[language].label : language);

/**
 * Today's global review size for the header and sidebar. Recomputed when `version` changes, when any page saves
 * study data (debounced), and when the window regains focus.
 */
export function useGlobalReviewSummary(version: number): Summary | null {
  const [summary, setSummary] = useState<Summary | null>(null);
  useEffect(() => {
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const run = () =>
      void loadToday()
        .then(deck => {
          if (live) setSummary({count: deck.cards.length, lectures: deck.lectures, minutes: deck.minutes});
        })
        .catch(() => {});
    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(run, 800);
    };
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
  useEffect(() => {
    void loadReviewSettings().then(setSettings);
  }, []);
  if (!settings) return null;
  async function update(patch: Partial<ReviewSettings>) {
    const next = {...settings!, ...patch};
    setSettings(next);
    await saveReviewSettings(next);
    onSaved();
  }
  return (
    <div className="studio-appearance" data-review-settings="">
      <div>
        <strong>Daily review</strong>
        <p>How much Review all asks of you each day, across every lecture.</p>
      </div>
      <div className="tw:flex tw:flex-wrap tw:items-center tw:gap-3">
        <label className="tw:flex tw:items-center tw:gap-2 tw:text-sm">
          Reviews
          <select
            id="review-daily-cap"
            value={settings.dailyCap ?? 'none'}
            onChange={event =>
              void update({dailyCap: event.currentTarget.value === 'none' ? null : Number(event.currentTarget.value)})
            }
          >
            {DAILY_CAP_OPTIONS.map(option => (
              <option key={String(option)} value={option ?? 'none'}>
                {option ?? 'No limit'}
              </option>
            ))}
          </select>
        </label>
        <label className="tw:flex tw:items-center tw:gap-2 tw:text-sm">
          New cards
          <select
            id="review-new-per-day"
            value={settings.newPerDay}
            onChange={event => void update({newPerDay: Number(event.currentTarget.value)})}
          >
            {NEW_PER_DAY_OPTIONS.map(option => (
              <option key={option} value={option}>
                {option}
              </option>
            ))}
          </select>
        </label>
        <label className="tw:flex tw:items-center tw:gap-2 tw:text-sm">
          <input
            id="review-interleave"
            type="checkbox"
            checked={settings.interleave}
            onChange={event => void update({interleave: event.currentTarget.checked})}
          />{' '}
          Mix lectures
        </label>
      </div>
    </div>
  );
}

interface FinishedSummary {
  weak: {videoId: string; language: string; title: string; topic: WeakTopic}[];
  tomorrow: number | null;
}

export function GlobalReview({
  version,
  examOnly: initialExamOnly = false,
  onExit,
  onJump,
  onOpenLecture,
}: {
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
  /** With AI ready, cards are answered hands-free: typed answers are scored, and rated, at the session's end. */
  const [handsFree, setHandsFree] = useState(false);
  const outcomesRef = useRef(outcomes);
  outcomesRef.current = outcomes;
  /** Typed answers waiting for their AI score, with their index in `outcomes`. */
  const parked = useRef<{card: GlobalFlashcard; index: number}[]>([]);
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
    parked.current = [];
    void hasStudyAi()
      .catch(() => false)
      .then(ready => {
        if (live) setHandsFree(ready);
      });
    void loadTodaysDeck(Date.now(), {examOnly})
      .then(async deck => {
        // Sharper AI-written questions; cached ones are instant, and any failure keeps the template questions.
        const cards = await withAiQuestions(deck.cards, 'english', {
          signal: controller.signal,
          onProgress: (done, total) => {
            if (live) setWriting({done, total});
          },
        }).catch(() => deck.cards);
        return {...deck, cards};
      })
      .then(deck => {
        if (!live) return;
        for (const card of deck.cards) titles.current.set(card.videoId, card.lectureTitle);
        revisions.current.clear();
        setSession(startSession(deck.cards));
        setPlanned({count: deck.cards.length, lectures: deck.lectures, minutes: deck.minutes});
        setStatus('ready');
      })
      .catch(() => {
        if (live) setStatus('error');
      });
    return () => {
      live = false;
      controller.abort();
    };
  }, [version, reload, examOnly]);

  // Ratings saved in another tab: drop or refresh the affected cards.
  useEffect(() => {
    const channel = typeof BroadcastChannel === 'function' ? new BroadcastChannel(HISTORY_CHANNEL) : null;
    if (!channel) return;
    channel.onmessage = ({data}) => {
      if (isOwnHistoryChange(data) || typeof data?.videoId !== 'string') return;
      const videoId: string = data.videoId;
      if (data.type === 'deleted') {
        setSession(current => dropLecture(current, videoId));
        return;
      }
      if (data.type !== 'revision-updated') return;
      const languages = new Set(
        sessionRef.current.queue.filter(card => card.videoId === videoId).map(card => card.language),
      );
      for (const language of languages) {
        void readLectureParts(videoId, language)
          .then(parts => {
            const revision = readRevision(parts.find(part => part.part === 'revision:' + language)?.value);
            setSession(current => syncLecture(current, videoId, language, revision));
          })
          .catch(() => {});
      }
    };
    return () => channel.close();
  }, []);

  const card = session.queue[0];

  // When the queue empties after some ratings: weak topics left in the lectures studied, and tomorrow's load.
  useEffect(() => {
    if (status !== 'ready' || card || !(session.done || session.parked) || finished) return;
    const weak = session.touched
      .flatMap(key => {
        const revision = revisions.current.get(key);
        const [videoId, language] = key.split('|');
        return revision
          ? listWeakTopics(revision)
              .slice(0, 3)
              .map(topic => ({videoId, language, title: titles.current.get(videoId) || videoId, topic}))
          : [];
      })
      .slice(0, 6);
    setFinished({weak, tomorrow: null});
    void scanReviewSources(localMidnight(Date.now(), 1) + 1)
      .then(sources =>
        setFinished(
          current => current && {...current, tomorrow: sources.reduce((sum, item) => sum + item.reviewedDue, 0)},
        ),
      )
      .catch(() => {});
  }, [status, card, session, finished]);

  /** Saves one rating to its lecture, with the day log and XP. Throws when it cannot be saved. */
  async function persistRating(rated: GlobalFlashcard, rating: Rating) {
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
      void recordStudy({
        type: 'card',
        cardId: rated.videoId + ':' + rated.id,
        rating,
        previous: previous
          ? {intervalDays: previous.intervalDays, reps: previous.reps, lastReviewedAt: previous.lastReviewedAt}
          : null,
      });
      for (const {topicKey, missedAt} of resolved)
        void recordStudy({type: 'weak-resolved', videoId: rated.videoId, language: rated.language, topicKey, missedAt});
    } else {
      setNotice('Skipped a card that was already reviewed elsewhere or reached its lecture’s daily limit.');
    }
    return {revision, accepted};
  }

  function recordOutcome(rated: GlobalFlashcard, outcome: AttemptOutcome) {
    const index = outcomesRef.current.length;
    const next = [
      ...outcomesRef.current,
      {...outcome, key: cardKey(rated), lectureTitle: rated.lectureTitle, language: rated.language},
    ];
    outcomesRef.current = next;
    setOutcomes(next);
    return index;
  }

  async function rate(rated: GlobalFlashcard, rating: Rating, outcome: AttemptOutcome) {
    if (saving.current) return;
    saving.current = true;
    setPending(true);
    setNotice('');
    try {
      const {revision, accepted} = await persistRating(rated, rating);
      setSession(current => applyRating(current, rated, rating, revision, accepted));
      recordOutcome(rated, outcome);
      setAttempt(value => value + 1);
      workspace.current?.focus();
    } catch {
      setNotice('Could not save this review. Try again.');
    } finally {
      saving.current = false;
      setPending(false);
    }
  }

  /** Hands-free "Next card": a known rating is saved now; a typed answer waits for the end-of-session AI score. */
  function advance(rated: GlobalFlashcard, rating: Rating | null, outcome: AttemptOutcome) {
    if (rating) {
      void rate(rated, rating, outcome);
      return;
    }
    if (saving.current) return;
    parked.current.push({card: rated, index: recordOutcome(rated, outcome)});
    setSession(current => parkCard(current, rated));
    setAttempt(value => value + 1);
    workspace.current?.focus();
  }

  /** The AI scores arrived: save each parked card's rating from its score. Unscored cards stay due. */
  async function settleParkedCards(grades: ReadonlyMap<number, RecallGrade>) {
    const waiting = parked.current;
    parked.current = [];
    for (const entry of waiting) {
      const grade = grades.get(entry.index);
      if (!grade) {
        parked.current.push(entry);
        continue;
      }
      const rating = ratingForGrade(grade);
      try {
        const {accepted} = await persistRating(entry.card, rating);
        setSession(current => settleParked(current, entry.card, rating, accepted));
      } catch {
        parked.current.push(entry);
      }
    }
    // Weak topics and tomorrow's load are read again now that the ratings are saved.
    setFinished(null);
  }

  const loadFrame = useCallback((item: Flashcard) => readFrameNear(item.videoId ?? '', item.start), []);
  const answered = session.done + session.parked;
  const total = answered + session.queue.length;
  const stats = sessionStats(session);
  const percent = total ? Math.round((answered / total) * 100) : 0;
  const chip =
    'tw:inline-flex tw:items-center tw:gap-1.5 tw:rounded-full tw:border tw:border-line tw:bg-surface tw:px-3 tw:py-1.5 tw:text-xs tw:font-bold tw:text-body';
  const button =
    'tw:inline-flex tw:min-h-10 tw:cursor-pointer tw:items-center tw:gap-2 tw:rounded-xl tw:border tw:border-line tw:bg-surface tw:px-4 tw:text-sm tw:font-bold tw:text-ink tw:transition tw:duration-200 tw:hover:-translate-y-0.5 tw:hover:border-line-strong tw:hover:bg-lavender tw:active:scale-95';

  return (
    <section className="global-review tw:mx-auto tw:grid tw:max-w-4xl tw:gap-5" aria-labelledby="global-review-title">
      <header className="tw:relative tw:overflow-hidden tw:rounded-3xl tw:border tw:border-line tw:bg-[linear-gradient(135deg,color-mix(in_srgb,var(--purple)_14%,var(--surface)),var(--surface)_55%,color-mix(in_srgb,#ec4899_10%,var(--surface)))] tw:p-5 tw:sm:p-6 tw:anim:animate-rise-in">
        <span
          aria-hidden="true"
          className="tw:pointer-events-none tw:absolute tw:-top-16 tw:-right-10 tw:h-48 tw:w-48 tw:rounded-full tw:bg-[radial-gradient(circle,color-mix(in_srgb,var(--purple)_28%,transparent),transparent_70%)] tw:anim:animate-float"
        />
        <div className="tw:relative tw:flex tw:flex-wrap tw:items-start tw:justify-between tw:gap-4">
          <div className="tw:flex tw:items-center tw:gap-4">
            <Mascot mood="happy" size={56} className="tw:hidden tw:flex-none tw:sm:block tw:anim:animate-float" />
            <div>
              <h2
                id="global-review-title"
                className="tw:m-0 tw:text-3xl tw:font-extrabold tw:tracking-tight tw:text-ink"
              >
                Today’s review
              </h2>
              <p className="tw:mt-1 tw:mb-0 tw:text-sm tw:text-muted" data-review-plan="">
                {status === 'ready' && planned.count
                  ? `${plural(planned.count, 'card')} from ${plural(planned.lectures, 'lecture')} · about ${planned.minutes} min`
                  : examOnly
                    ? 'Due cards from your exam syllabus.'
                    : 'Every lecture’s due cards in one session.'}
              </p>
            </div>
          </div>
          <div className="tw:flex tw:flex-wrap tw:gap-2">
            {(examsAhead.length > 0 || examOnly) && (
              <button
                type="button"
                id="review-exam-only"
                className={
                  button + ' tw:aria-pressed:border-accent tw:aria-pressed:bg-lavender tw:aria-pressed:text-accent'
                }
                aria-pressed={examOnly}
                title={
                  examsAhead.length === 1
                    ? `Only cards from ${examsAhead[0].title}`
                    : 'Only cards from your upcoming exams’ lectures'
                }
                onClick={() => setExamOnly(value => !value)}
              >
                <StudioIcon name="calendar" size={14} />{' '}
                {examsAhead.length === 1 ? 'Only ' + examsAhead[0].title : 'Exam only'}
              </button>
            )}
            <button type="button" className={button} onClick={onExit}>
              ← Back to lecture
            </button>
          </div>
        </div>

        {status === 'ready' && total > 0 && (
          <div className="tw:relative tw:mt-5 tw:grid tw:gap-3">
            <div className="tw:flex tw:items-center tw:gap-3">
              <div
                className="tw:h-3 tw:flex-1 tw:overflow-hidden tw:rounded-full tw:bg-[color-mix(in_srgb,var(--line)_80%,transparent)]"
                role="progressbar"
                aria-label="Review progress"
                aria-valuemin={0}
                aria-valuemax={total}
                aria-valuenow={answered}
              >
                <div
                  className="tw:relative tw:h-full tw:rounded-full tw:bg-[linear-gradient(90deg,var(--purple),#ec4899,#f59e0b)] tw:transition-[width] tw:duration-700 tw:ease-out"
                  style={{width: Math.max(percent, answered ? 4 : 0) + '%'}}
                >
                  <span
                    aria-hidden="true"
                    className="tw:absolute tw:inset-0 tw:bg-[linear-gradient(90deg,transparent,rgba(255,255,255,.45),transparent)] tw:bg-[length:200%_100%] tw:anim:animate-shine"
                  />
                </div>
              </div>
              <span className="tw:text-sm tw:font-extrabold tw:tabular-nums tw:text-accent">{percent}%</span>
            </div>
            {card && (
              <div className="tw:flex tw:flex-wrap tw:gap-2" aria-hidden="true">
                <span className={chip}>✅ {answered} answered</span>
                <span className={chip}>📚 {plural(session.queue.length, 'card')} left</span>
                <span className={chip + ' tw:hidden tw:sm:inline-flex'}>
                  {handsFree ? '✨ AI scores your answers at the end' : '⌨️ Space to check · 1–4 to rate'}
                </span>
              </div>
            )}
          </div>
        )}
      </header>

      {notice && (
        <p
          role="status"
          className="tw:m-0 tw:rounded-xl tw:border tw:border-warn-line tw:bg-warn-bg tw:px-4 tw:py-2.5 tw:text-sm tw:text-warn-ink"
        >
          {notice}
        </p>
      )}

      {status === 'loading' ? (
        <div className="empty tw:grid tw:justify-items-center tw:gap-3 tw:rounded-3xl tw:border tw:border-dashed tw:border-line tw:p-10 tw:text-center">
          <Mascot mood="calm" size={72} className="tw:anim:animate-float" />
          <h3 className="tw:m-0 tw:text-lg tw:font-bold tw:text-muted">
            {writing?.total
              ? `✨ AI is writing sharper questions… ${writing.done} / ${writing.total}`
              : 'Building today’s review…'}
          </h3>
          {!!writing?.total && (
            <div className="tw:h-2 tw:w-56 tw:overflow-hidden tw:rounded-full tw:bg-line">
              <div
                className="tw:h-full tw:rounded-full tw:bg-accent tw:transition-[width] tw:duration-500"
                style={{width: (writing.done / writing.total) * 100 + '%'}}
              />
            </div>
          )}
        </div>
      ) : status === 'error' ? (
        <div
          className="studio-load-error tw:grid tw:justify-items-start tw:gap-3 tw:rounded-2xl tw:border tw:border-bad-line tw:bg-bad-bg tw:p-5 tw:text-bad-ink"
          role="alert"
        >
          <p className="tw:m-0">Could not build today’s review.</p>
          <button type="button" className={button} onClick={() => setReload(value => value + 1)}>
            Try again
          </button>
        </div>
      ) : (
        <div className="flashcards-workspace tw:grid tw:gap-4 tw:outline-none" ref={workspace} tabIndex={-1}>
          {card ? (
            <>
              <p className="tw:sr-only">
                {answered} answered · {plural(session.queue.length, 'card')} left ·{' '}
                {handsFree ? 'Enter for the next card' : '1–4 to rate after checking'}
              </p>
              <FlashcardCard
                key={cardKey(card) + ':' + attempt}
                card={card}
                videoId={card.videoId}
                canRate
                retry={isRetryDue(card.state, Date.now())}
                pending={pending}
                counter={answered + 1 + ' / ' + total}
                context={
                  <span
                    className="flashcard-lecture tw:max-w-full tw:truncate tw:font-bold tw:text-ink tw:sm:max-w-[60%]"
                    data-lecture={card.videoId}
                    title={card.lectureTitle}
                  >
                    📖 {card.lectureTitle} · {languageLabel(card.language)}
                  </span>
                }
                onRate={(rating, outcome) => void rate(card, rating, outcome)}
                onAdvance={handsFree ? (rating, outcome) => advance(card, rating, outcome) : undefined}
                onDeferRetry={() => {
                  setSession(current => deferCard(current, card));
                  setAttempt(value => value + 1);
                }}
                onJump={start => onJump(card.videoId, start)}
                loadFrame={loadFrame}
              />
            </>
          ) : (
            <div
              className="flashcards-caught-up tw:grid tw:justify-items-center tw:gap-4 tw:rounded-3xl tw:border tw:border-good-line tw:bg-[linear-gradient(160deg,var(--teal-bg),var(--surface))] tw:p-8 tw:text-center tw:anim:animate-card-in"
              data-review-done=""
            >
              <Mascot mood="happy" size={104} className="tw:anim:animate-float" />
              {answered > 0 ? (
                <>
                  <p role="status" className="tw:m-0 tw:text-base tw:text-body">
                    <strong className="tw:block tw:text-2xl tw:font-extrabold tw:text-ink">Session complete.</strong>{' '}
                    {plural(session.done, 'review')} saved
                    {session.parked > 0 && ` · ${plural(session.parked, 'answer')} waiting for the AI score`}
                    {stats.missed > 0 &&
                      ` · Missed ${stats.missed} · Recalled on retry ${stats.recalled} · To review tomorrow ${stats.tomorrow}`}
                  </p>
                  <SessionScorecard outcomes={outcomes} onGraded={settleParkedCards} />
                  {finished?.tomorrow != null && (
                    <p className="tw:m-0 tw:text-sm tw:text-muted">
                      {finished.tomorrow
                        ? `Tomorrow: about ${plural(finished.tomorrow, 'card')} due.`
                        : 'Nothing is scheduled for tomorrow yet.'}
                    </p>
                  )}
                  {!!finished?.weak.length && (
                    <section
                      className="weak-topics tw:w-full tw:text-left"
                      aria-label="Weak topics in today’s lectures"
                    >
                      <h4>Weak topics to revisit</h4>
                      <ul>
                        {finished.weak.map(item => (
                          <li key={item.videoId + item.language + item.topic.key}>
                            <div className="weak-topic-info">
                              <strong>{item.topic.topic}</strong>
                              <small>
                                {item.title} · {languageLabel(item.language)}
                              </small>
                            </div>
                            <div className="weak-topic-actions">
                              <TimeLink
                                videoId={item.videoId}
                                start={item.topic.start}
                                onJump={start => onJump(item.videoId, start)}
                              />
                              <button type="button" onClick={() => onOpenLecture(item.videoId, item.language)}>
                                Open flashcards
                              </button>
                            </div>
                          </li>
                        ))}
                      </ul>
                    </section>
                  )}
                </>
              ) : (
                <p className="tw:m-0 tw:text-lg tw:font-semibold tw:text-ink">
                  {examOnly
                    ? 'All caught up on your exam syllabus. Turn off the exam filter to review other lectures.'
                    : 'All caught up! No cards are due across your lectures right now.'}
                </p>
              )}
              <button type="button" className={button} onClick={onExit}>
                <StudioIcon name="library" size={15} /> Back to lecture
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
