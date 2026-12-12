/**
 * End-of-session scorecard. When a session ends, every typed answer (first attempts) goes to the AI in one
 * request; the scorecard then shows accuracy, counts and each question with its feedback. Without AI, or when
 * the request fails, it uses the learner's own ratings. Used by Today's review and a lecture's Flashcards tab.
 */
import {useEffect, useState, useEffectEvent} from 'react';
import {answersToGrade, applyGrades, buildScorecard} from '../../../backend/domain/recall-grade.ts';
import type {CardOutcome, RecallGrade, Scorecard} from '../../../backend/domain/recall-grade.ts';
import {gradeRecallAnswers} from '../../../backend/platform/ai/client.ts';

type ScoringState = 'scoring' | 'done' | 'unavailable' | 'failed';

/** Gives up on the AI scoring after this long. */
const SCORING_TIMEOUT_MS = 60000;

const BUTTON =
  'tw:inline-flex tw:min-h-10 tw:cursor-pointer tw:items-center tw:gap-2 tw:rounded-xl tw:border tw:border-line tw:bg-surface tw:px-4 tw:text-sm tw:font-bold tw:text-ink tw:transition tw:duration-200 tw:hover:-translate-y-0.5 tw:hover:border-line-strong tw:hover:bg-lavender tw:active:scale-95';

const plural = (n: number, word: string) => n + ' ' + word + (n === 1 ? '' : 's');

/** The language most of the session's cards are in, for the language of the AI feedback. */
function mainLanguage(outcomes: readonly CardOutcome[]) {
  const counts = new Map<string, number>();
  for (const {language} of outcomes) if (language) counts.set(language, (counts.get(language) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
}

/**
 * Scores `outcomes` once when mounted (and on "Try again"), then shows the scorecard. Mount it only when the
 * session is over: outcomes added later are not scored. `onGraded` gets the AI grades by outcome index, for
 * saving the ratings of answers the learner did not rate themselves.
 */
export function SessionScorecard({
  outcomes,
  onGraded,
}: {
  outcomes: readonly CardOutcome[];
  onGraded?: (grades: ReadonlyMap<number, RecallGrade>) => void | Promise<void>;
}) {
  const [state, setState] = useState<ScoringState>('scoring');
  const [graded, setGraded] = useState<CardOutcome[] | null>(null);
  const [attempt, setAttempt] = useState(0);
  const pending = answersToGrade(outcomes);

  const finishedSession = useEffectEvent(() => ({outcomes, onGraded}));
  // Scored once per mount and per "Try again": the session is over, so its outcomes are final.
  useEffect(() => {
    const {outcomes, onGraded} = finishedSession();
    const answers = answersToGrade(outcomes);
    if (!answers.length) {
      setState('done');
      return;
    }
    let live = true;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), SCORING_TIMEOUT_MS);
    setState('scoring');
    void gradeRecallAnswers(
      answers.map(({item}, id) => ({id, ...item})),
      mainLanguage(outcomes),
      controller.signal,
    )
      .then(byId => {
        if (!live) return;
        if (!byId) {
          setState('unavailable');
          return;
        }
        const grades = new Map<number, RecallGrade>();
        for (const [id, grade] of byId) grades.set(answers[id].index, grade);
        setGraded(applyGrades(outcomes, grades));
        setState('done');
        void onGraded?.(grades);
      })
      .catch(() => {
        if (live) setState('failed');
      })
      .finally(() => clearTimeout(timer));
    return () => {
      live = false;
      controller.abort();
      clearTimeout(timer);
    };
  }, [attempt]);

  if (!outcomes.length) return null;
  if (state === 'scoring') {
    return (
      <div
        className="tw:grid tw:w-full tw:justify-items-center tw:gap-3 tw:rounded-3xl tw:border tw:border-line tw:bg-surface tw:p-6"
        role="status"
        data-scoring=""
      >
        <span
          aria-hidden="true"
          className="tw:h-8 tw:w-8 tw:animate-spin tw:rounded-full tw:border-4 tw:border-accent tw:border-t-transparent"
        />
        <p className="tw:m-0 tw:font-bold tw:text-ink">✨ AI is scoring your {plural(pending.length, 'answer')}…</p>
        <p className="tw:m-0 tw:text-sm tw:text-muted">
          All answers go together in one check. Your scorecard appears here.
        </p>
      </div>
    );
  }
  return (
    <>
      {state === 'unavailable' && (
        <p className="tw:m-0 tw:text-sm tw:text-muted">
          Connect Gemini (or turn on Chrome built-in AI) in Settings for AI scores. This scorecard uses your own
          ratings.
        </p>
      )}
      {state === 'failed' && (
        <p className="tw:m-0 tw:flex tw:flex-wrap tw:items-center tw:justify-center tw:gap-2 tw:text-sm tw:text-bad-ink">
          {outcomes.some(outcome => outcome.unscored)
            ? 'Could not score your answers with AI. Unscored cards stay due, so they come back in your next review.'
            : 'Could not score your answers with AI, so this uses your own ratings.'}
          <button type="button" className={BUTTON} onClick={() => setAttempt(value => value + 1)}>
            Try AI scoring again
          </button>
        </p>
      )}
      <ScorecardView scorecard={buildScorecard(graded ?? outcomes)} />
    </>
  );
}

const VERDICT_ROW = {
  correct: {icon: '✅', label: 'Correct', tone: 'tw:border-good-line tw:bg-good-bg tw:text-good-ink'},
  partial: {icon: '🤏', label: 'Partly right', tone: 'tw:border-warn-line tw:bg-warn-bg tw:text-warn-ink'},
  incorrect: {icon: '❌', label: 'Incorrect', tone: 'tw:border-bad-line tw:bg-bad-bg tw:text-bad-ink'},
} as const;

const UNSCORED_ROW = {icon: '⏳', label: 'Not scored yet', tone: 'tw:border-line tw:bg-surface-subtle tw:text-muted'};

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
    ...(scorecard.averageScore !== null
      ? [{label: 'Avg AI score', value: scorecard.averageScore, tone: 'tw:text-accent tw:bg-lavender tw:border-line'}]
      : []),
    ...(scorecard.unscored
      ? [{label: 'Not scored', value: scorecard.unscored, tone: 'tw:text-muted tw:bg-surface-subtle tw:border-line'}]
      : []),
  ];
  return (
    <section
      className="review-scorecard tw:grid tw:w-full tw:gap-5 tw:rounded-3xl tw:border tw:border-line tw:bg-surface tw:p-5 tw:text-left tw:sm:p-6 tw:anim:animate-rise-in"
      aria-label="Scorecard"
      data-scorecard=""
    >
      <div className="tw:flex tw:flex-wrap tw:items-center tw:gap-6">
        <div
          className="tw:relative tw:grid tw:h-32 tw:w-32 tw:flex-none tw:place-items-center"
          role="img"
          aria-label={`Accuracy ${scorecard.accuracy}%`}
        >
          <svg
            width="128"
            height="128"
            viewBox="0 0 128 128"
            className="tw:absolute tw:inset-0 tw:-rotate-90"
            aria-hidden="true"
          >
            <circle cx="64" cy="64" r={radius} fill="none" stroke="var(--line)" strokeWidth="12" />
            <circle
              cx="64"
              cy="64"
              r={radius}
              fill="none"
              stroke={color}
              strokeWidth="12"
              strokeLinecap="round"
              strokeDasharray={length}
              strokeDashoffset={length * (1 - shown / 100)}
              className="tw:transition-[stroke-dashoffset] tw:duration-[1400ms] tw:ease-out"
            />
          </svg>
          <div className="tw:text-center">
            <div className="tw:text-3xl tw:font-extrabold tw:tabular-nums tw:text-ink">{scorecard.accuracy}%</div>
            <div className="tw:text-[11px] tw:font-bold tw:uppercase tw:tracking-wider tw:text-muted">accuracy</div>
          </div>
        </div>
        <div className="tw:grid tw:min-w-0 tw:flex-1 tw:gap-3">
          <h3 className="tw:m-0 tw:text-2xl tw:font-extrabold tw:text-ink">
            {scorecard.total > scorecard.unscored ? headline(scorecard.accuracy) : 'Waiting for your score ⏳'}
          </h3>
          <div className="tw:grid tw:grid-cols-2 tw:gap-2 tw:sm:grid-cols-4">
            {tiles.map((tile, index) => (
              <div
                key={tile.label}
                className={'tw:rounded-2xl tw:border tw:px-3 tw:py-2.5 tw:anim:animate-pop-in ' + tile.tone}
                style={{animationDelay: index * 80 + 'ms'}}
              >
                <div className="tw:text-2xl tw:font-extrabold tw:tabular-nums">{tile.value}</div>
                <div className="tw:text-xs tw:font-bold">{tile.label}</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="tw:grid tw:gap-2">
        <h4 className="tw:m-0 tw:text-xs tw:font-bold tw:uppercase tw:tracking-wider tw:text-muted">
          Question by question
        </h4>
        <ol className="tw:m-0 tw:grid tw:list-none tw:gap-2 tw:p-0">
          {scorecard.items.map((item, index) => {
            const row = item.unscored ? UNSCORED_ROW : VERDICT_ROW[item.verdict];
            return (
              <li key={item.key} data-verdict={item.verdict}>
                <details className={'tw:group tw:rounded-2xl tw:border tw:px-4 tw:py-3 ' + row.tone}>
                  <summary className="tw:flex tw:cursor-pointer tw:list-none tw:items-start tw:gap-3">
                    <span aria-hidden="true" className="tw:text-lg tw:leading-6">
                      {row.icon}
                    </span>
                    <span className="tw:min-w-0 tw:flex-1">
                      <span className="tw:block tw:font-bold tw:text-ink">
                        {index + 1}. {item.question}
                      </span>
                      <span className="tw:mt-0.5 tw:flex tw:flex-wrap tw:gap-x-2 tw:text-xs tw:font-semibold">
                        <span>
                          {row.label}
                          {typeof item.score === 'number' ? ` · ${item.score}/100` : ''}
                        </span>
                        {item.source === 'ai' && <span>· ✨ AI checked</span>}
                        {item.forgot && <span>· Didn’t remember</span>}
                        {item.recovered && <span>· 🔁 Got it on retry</span>}
                      </span>
                    </span>
                    <span aria-hidden="true" className="tw:text-xs tw:transition-transform tw:group-open:rotate-180">
                      ▾
                    </span>
                  </summary>
                  <div className="tw:mt-3 tw:grid tw:gap-1.5 tw:border-t tw:border-current/15 tw:pt-3 tw:text-sm tw:text-ink">
                    {item.lectureTitle && <p className="tw:m-0 tw:text-xs tw:text-muted">📖 {item.lectureTitle}</p>}
                    {item.answer && (
                      <p className="tw:m-0">
                        <strong>Your answer:</strong> {item.answer}
                      </p>
                    )}
                    {item.feedback && (
                      <p className="tw:m-0">
                        <strong>Feedback:</strong> {item.feedback}
                      </p>
                    )}
                    {item.missing && item.verdict !== 'correct' && (
                      <p className="tw:m-0">
                        <strong>Missed:</strong> {item.missing}
                      </p>
                    )}
                    {!item.answer && !item.feedback && <p className="tw:m-0 tw:text-muted">No answer written.</p>}
                  </div>
                </details>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}
