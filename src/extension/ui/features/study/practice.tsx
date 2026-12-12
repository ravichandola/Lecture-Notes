import {useEffect, useLayoutEffect, useRef, useState} from 'react';
import type {FormEvent} from 'react';
import type {InterviewQuestion, QuizQuestion as Question, QuizResult} from '../../../backend/domain/lecture.ts';
import type {TimeLinkProps} from '../notes/note-content.tsx';
import {TimeLink} from '../notes/note-content.tsx';
import {getQuizProgress} from '../../../backend/domain/practice.ts';

function ReviewLink({videoId, start, onJump}: TimeLinkProps) {
  return (
    <p className="practice-review tw:m-0 tw:mt-2 tw:inline-flex tw:items-center tw:gap-1.5 tw:text-sm tw:font-semibold tw:text-muted">
      <span aria-hidden="true">🎬</span> Review at <TimeLink videoId={videoId} start={start} onJump={onJump} />
    </p>
  );
}

interface PracticeLinks {
  videoId: string;
  onJump?: TimeLinkProps['onJump'];
}

export function InterviewQuestions({questions, videoId, onJump}: PracticeLinks & {questions: InterviewQuestion[]}) {
  return (
    <div className="interview-list tw:m-0 tw:grid tw:gap-3">
      {questions.map(({question, answer, start}, index) => (
        <details
          key={question + index}
          style={{animationDelay: index * 60 + 'ms'}}
          className="interview-question tw:group tw:overflow-hidden tw:rounded-2xl tw:border-2 tw:border-line tw:bg-canvas tw:p-0 tw:transition tw:duration-200 tw:hover:border-accent/60 tw:hover:shadow-md tw:open:border-accent tw:open:bg-surface tw:open:shadow-lg tw:anim:animate-card-in"
        >
          <summary className="tw:flex tw:cursor-pointer tw:list-none tw:items-start tw:gap-3 tw:p-4 tw:text-base tw:font-bold tw:text-ink tw:[&::-webkit-details-marker]:hidden">
            <span
              aria-hidden="true"
              className="tw:grid tw:size-8 tw:flex-none tw:place-items-center tw:rounded-xl tw:bg-lavender tw:text-sm tw:font-black tw:text-accent tw:transition tw:duration-300 tw:group-open:bg-accent tw:group-open:text-on-accent tw:group-open:rotate-[-6deg]"
            >
              {index + 1}
            </span>
            <span className="tw:min-w-0 tw:flex-1 tw:pt-1 tw:leading-snug">{question}</span>
            <span
              aria-hidden="true"
              className="tw:grid tw:size-8 tw:flex-none tw:place-items-center tw:rounded-full tw:bg-surface-subtle tw:text-muted tw:transition-transform tw:duration-300 tw:group-open:rotate-180"
            >
              ▾
            </span>
          </summary>
          <div className="interview-answer tw:mx-4 tw:mb-4 tw:rounded-xl tw:border tw:border-line tw:bg-canvas tw:p-4 tw:text-ink tw:anim:animate-rise-in">
            <strong className="tw:text-xs tw:font-black tw:uppercase tw:tracking-wider tw:text-accent">
              💡 Sample answer
            </strong>
            <p className="tw:m-0 tw:mt-1.5 tw:leading-relaxed">{answer}</p>
            <ReviewLink videoId={videoId} start={start} onJump={onJump} />
          </div>
        </details>
      ))}
    </div>
  );
}

type QuizAnswer = number | null | undefined;
const LETTERS = 'ABCDEFGH';

function QuizQuestion({
  item,
  index,
  answer,
  graded,
  onSelect,
  videoId,
  onJump,
}: PracticeLinks & {
  item: Question;
  index: number;
  answer: QuizAnswer;
  graded: boolean;
  onSelect: (index: number, option: number) => void;
}) {
  const {question, options, correctIndex, explanation, start} = item;
  const answered = Number.isInteger(answer);
  const right = graded && answer === correctIndex;
  const tone = !graded
    ? answered
      ? 'tw:border-accent/50'
      : 'tw:border-line'
    : right
      ? 'tw:border-good-line tw:bg-good-bg/40'
      : 'tw:border-bad-line tw:bg-bad-bg/40';
  return (
    <div
      style={{animationDelay: index * 70 + 'ms'}}
      className={
        'tw:scroll-mt-28 tw:rounded-3xl tw:border-2 tw:bg-canvas tw:p-4 tw:transition-colors tw:duration-300 tw:sm:p-5 tw:anim:animate-card-in ' +
        tone
      }
    >
      <fieldset className="quiz-question tw:m-0 tw:min-w-0 tw:border-0 tw:p-0" disabled={graded}>
        <legend className="tw:float-left tw:mb-4 tw:flex tw:w-full tw:items-start tw:gap-3 tw:p-0 tw:text-base tw:font-bold tw:leading-snug tw:text-ink tw:sm:text-lg">
          <span
            aria-hidden="true"
            className={
              'tw:grid tw:size-9 tw:flex-none tw:place-items-center tw:rounded-xl tw:text-sm tw:font-black tw:shadow-sm tw:transition tw:duration-300 ' +
              (graded
                ? right
                  ? 'tw:bg-good tw:text-on-accent tw:anim:animate-pop-in'
                  : 'tw:bg-bad tw:text-on-accent tw:anim:animate-head-shake'
                : answered
                  ? 'tw:bg-linear-to-br tw:from-accent tw:to-accent-hover tw:text-on-accent'
                  : 'tw:bg-lavender tw:text-accent')
            }
          >
            {graded ? right ? '✓' : '✕' : answered ? <span className="tw:anim:animate-tick">✓</span> : index + 1}
          </span>
          <span className="tw:min-w-0 tw:flex-1 tw:pt-1">
            <span className="tw:sr-only">{index + 1}. </span>
            {question}
          </span>
        </legend>
        <div className="tw:clear-both tw:grid tw:gap-2.5 tw:sm:grid-cols-2">
          {options.map((option, optionIndex) => {
            const isCorrect = graded && optionIndex === correctIndex;
            const isWrong = graded && optionIndex === answer && answer !== correctIndex;
            const picked = answer === optionIndex;
            const look = isCorrect
              ? 'tw:border-good tw:bg-good-bg tw:text-good-ink tw:shadow-md tw:anim:animate-glow'
              : isWrong
                ? 'tw:border-bad tw:bg-bad-bg tw:text-bad-ink tw:anim:animate-shake'
                : graded
                  ? 'tw:border-line tw:bg-surface tw:text-muted tw:opacity-70'
                  : picked
                    ? 'tw:border-accent tw:bg-lavender tw:text-ink tw:shadow-md tw:-translate-y-0.5'
                    : 'tw:border-line tw:bg-surface tw:text-ink tw:hover:-translate-y-0.5 tw:hover:border-accent/60 tw:hover:shadow-md';
            return (
              <label
                key={optionIndex}
                data-correct={isCorrect ? '' : undefined}
                data-incorrect={isWrong ? '' : undefined}
                className={
                  'quiz-option tw:group tw:relative tw:m-0 tw:flex tw:min-h-14 tw:cursor-pointer tw:items-center tw:gap-3 tw:rounded-2xl tw:border-2 tw:px-3 tw:py-2.5 tw:text-[15px] tw:font-semibold tw:leading-snug tw:transition tw:duration-200 tw:active:scale-[.98] tw:has-[:focus-visible]:ring-4 tw:has-[:focus-visible]:ring-accent/30 tw:has-[:disabled]:cursor-default tw:has-[:disabled]:active:scale-100 ' +
                  look
                }
              >
                <span
                  aria-hidden="true"
                  className={
                    'tw:grid tw:size-8 tw:flex-none tw:place-items-center tw:rounded-lg tw:text-sm tw:font-black tw:transition tw:duration-200 ' +
                    (isCorrect
                      ? 'tw:bg-good tw:text-on-accent'
                      : isWrong
                        ? 'tw:bg-bad tw:text-on-accent'
                        : picked
                          ? 'tw:bg-accent tw:text-on-accent tw:scale-110'
                          : 'tw:bg-surface-subtle tw:text-muted tw:group-hover:bg-lavender tw:group-hover:text-accent')
                  }
                >
                  {isCorrect ? '✓' : isWrong ? '✕' : (LETTERS[optionIndex] ?? optionIndex + 1)}
                </span>
                <span className="tw:min-w-0 tw:flex-1">{option}</span>
                <input
                  type="radio"
                  name={'quiz-' + index}
                  value={optionIndex}
                  checked={picked}
                  required={optionIndex === 0}
                  onChange={() => onSelect(index, optionIndex)}
                  className="tw:m-0 tw:size-5 tw:flex-none tw:cursor-pointer tw:appearance-none tw:rounded-full tw:border-2 tw:border-line-strong tw:bg-surface tw:outline-none tw:transition tw:duration-200 tw:checked:border-[6px] tw:checked:border-accent tw:disabled:cursor-default tw:disabled:opacity-0"
                />
                {isCorrect && <span className="quiz-option-mark tw:sr-only">Correct</span>}
                {isWrong && <span className="quiz-option-mark tw:sr-only">Wrong</span>}
              </label>
            );
          })}
        </div>
        {graded && (
          <div
            className={
              'quiz-feedback tw:mt-4 tw:rounded-2xl tw:border tw:p-4 tw:anim:animate-rise-in ' +
              (right
                ? 'tw:border-good-line tw:bg-good-bg tw:text-good-ink'
                : 'tw:border-warn-line tw:bg-warn-bg tw:text-warn-ink')
            }
          >
            <strong className="tw:flex tw:items-center tw:gap-2 tw:text-base tw:font-extrabold">
              <span aria-hidden="true" className="tw:text-xl">
                {right ? '🎉' : '💡'}
              </span>
              {right ? 'Correct' : 'Correct answer: ' + options[correctIndex]}
            </strong>
            <p className="tw:m-0 tw:mt-1.5 tw:leading-relaxed tw:text-ink">{explanation}</p>
            <ReviewLink videoId={videoId} start={start} onJump={onJump} />
          </div>
        )}
      </fieldset>
    </div>
  );
}

function verdict(percent: number) {
  if (percent === 100)
    return {title: 'Perfect score!', emoji: '🏆', note: 'Every single one. You nailed this lecture.'};
  if (percent >= 75)
    return {title: 'Great job!', emoji: '🌟', note: 'Almost there. Review what you missed and retake it.'};
  if (percent >= 50)
    return {title: 'Good effort!', emoji: '💪', note: 'You know the basics. Check the explanations below.'};
  return {
    title: 'Keep going!',
    emoji: '🌱',
    note: 'Every miss is a new card to learn. Read the explanations and try again.',
  };
}

/** The graded quiz's headline: a ring that fills to the score, stars and counts. */
function QuizScore({score, total, percent}: {score: number; total: number; percent: number}) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setShown(percent));
    return () => cancelAnimationFrame(frame);
  }, [percent]);
  const {title, emoji, note} = verdict(percent);
  const stars = percent === 100 ? 3 : percent >= 75 ? 2 : percent >= 50 ? 1 : 0;
  const radius = 46;
  const length = 2 * Math.PI * radius;
  const color = percent >= 75 ? 'var(--teal)' : percent >= 50 ? 'var(--amber)' : 'var(--rose)';
  return (
    <div className="tw:relative tw:flex tw:flex-wrap tw:items-center tw:gap-5 tw:overflow-hidden tw:rounded-3xl tw:border-2 tw:border-line tw:bg-linear-to-br tw:from-lavender tw:to-surface tw:p-5 tw:sm:p-6 tw:anim:animate-pop-in">
      <span
        aria-hidden="true"
        className="tw:pointer-events-none tw:absolute tw:-right-4 tw:-top-6 tw:text-[110px] tw:opacity-10 tw:anim:animate-float"
      >
        {emoji}
      </span>
      <div className="tw:relative tw:grid tw:size-28 tw:flex-none tw:place-items-center" aria-hidden="true">
        <svg width="112" height="112" viewBox="0 0 112 112" className="tw:absolute tw:inset-0 tw:-rotate-90">
          <circle cx="56" cy="56" r={radius} fill="none" stroke="var(--line)" strokeWidth="11" />
          <circle
            cx="56"
            cy="56"
            r={radius}
            fill="none"
            stroke={color}
            strokeWidth="11"
            strokeLinecap="round"
            strokeDasharray={length}
            strokeDashoffset={length * (1 - shown / 100)}
            className="tw:transition-[stroke-dashoffset] tw:duration-[1400ms] tw:ease-out"
          />
        </svg>
        <span className="tw:text-center">
          <span className="tw:block tw:text-2xl tw:font-black tw:tabular-nums tw:text-ink">{percent}%</span>
        </span>
      </div>
      <div className="tw:relative tw:grid tw:min-w-0 tw:flex-1 tw:gap-1.5">
        <span aria-hidden="true" className="tw:flex tw:gap-1 tw:text-2xl">
          {[0, 1, 2].map(i => (
            <span
              key={i}
              style={{animationDelay: 300 + i * 180 + 'ms'}}
              className={'tw:inline-block tw:anim:animate-pop-in ' + (i < stars ? '' : 'tw:opacity-25 tw:grayscale')}
            >
              ⭐
            </span>
          ))}
        </span>
        <strong className="tw:text-2xl tw:font-black tw:text-ink">{title}</strong>
        <span className="tw:w-fit tw:rounded-full tw:bg-surface tw:px-3 tw:py-1 tw:text-sm tw:font-extrabold tw:tabular-nums tw:text-accent tw:shadow-sm">
          Score {score}/{total}
        </span>
        <span className="tw:text-sm tw:text-muted">{note}</span>
      </div>
    </div>
  );
}

export function Quiz({
  result,
  videoId,
  onSaveQuiz,
  onJump,
}: PracticeLinks & {
  result: QuizResult;
  onSaveQuiz: (answers: QuizAnswer[], graded: boolean, questions: Question[]) => void | Promise<unknown>;
}) {
  const {questions, answers = [], graded = false} = result;
  const form = useRef<HTMLFormElement>(null);
  const focusNext = useRef(false);
  const {answered, score, percent} = getQuizProgress(questions, answers);
  const left = questions.length - answered;
  const ready = left === 0;
  useLayoutEffect(() => {
    if (!focusNext.current) return;
    focusNext.current = false;
    form.current?.querySelector<HTMLElement>(graded ? '.quiz-score' : 'input')?.focus();
  }, [graded]);

  function select(index: number, option: number) {
    const next = [...answers];
    next[index] = option;
    onSaveQuiz(next, false, questions);
  }

  function grade(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (graded || answered !== questions.length) return;
    focusNext.current = true;
    onSaveQuiz(answers, true, questions);
  }

  function retake() {
    focusNext.current = true;
    onSaveQuiz(Array(questions.length).fill(undefined), false, questions);
  }

  return (
    <form ref={form} className="quiz tw:m-0 tw:grid tw:gap-4" onSubmit={grade}>
      {graded ? (
        <div
          className="quiz-score tw:scroll-mt-28 tw:rounded-3xl tw:bg-transparent tw:p-0 tw:outline-none"
          tabIndex={-1}
        >
          <QuizScore score={score} total={questions.length} percent={percent} />
        </div>
      ) : (
        <div className="quiz-progress tw:flex tw:items-center tw:gap-3 tw:rounded-2xl tw:border tw:border-line tw:bg-canvas tw:p-3">
          <span
            aria-hidden="true"
            className="tw:grid tw:size-9 tw:flex-none tw:place-items-center tw:rounded-xl tw:bg-lavender tw:text-lg"
          >
            🎯
          </span>
          <div
            className="tw:flex tw:min-w-0 tw:flex-1 tw:gap-1.5"
            role="progressbar"
            aria-label="Quiz progress"
            aria-valuemin={0}
            aria-valuemax={questions.length}
            aria-valuenow={answered}
          >
            {questions.map((_, i) => (
              <span key={i} className="tw:relative tw:h-3 tw:flex-1 tw:overflow-hidden tw:rounded-full tw:bg-line">
                <span
                  className={
                    'tw:absolute tw:inset-0 tw:origin-left tw:rounded-full tw:bg-linear-to-r tw:from-accent tw:to-good tw:transition-transform tw:duration-500 tw:ease-out ' +
                    (Number.isInteger(answers[i]) ? 'tw:scale-x-100' : 'tw:scale-x-0')
                  }
                >
                  <span
                    aria-hidden="true"
                    className="tw:absolute tw:inset-y-0 tw:left-0 tw:w-1/2 tw:bg-white/40 tw:anim:animate-sheen"
                  />
                </span>
              </span>
            ))}
          </div>
          <span className="tw:flex-none tw:rounded-full tw:bg-surface tw:px-3 tw:py-1 tw:text-sm tw:font-extrabold tw:tabular-nums tw:text-ink tw:shadow-sm">
            {answered}/{questions.length} answered
          </span>
        </div>
      )}
      {questions.map((item, index) => (
        <QuizQuestion
          key={index}
          {...{item, index, graded, videoId, onJump}}
          answer={answers[index]}
          onSelect={select}
        />
      ))}
      <div className="tw:flex tw:flex-wrap tw:items-center tw:gap-3">
        {graded ? (
          <button
            type="button"
            onClick={retake}
            className="quiz-submit tw:inline-flex tw:min-h-12 tw:cursor-pointer tw:items-center tw:gap-2 tw:rounded-2xl tw:border-0 tw:bg-linear-to-br tw:from-accent tw:to-accent-hover tw:px-6 tw:text-base tw:font-extrabold tw:text-on-accent tw:shadow-lg tw:transition tw:duration-200 tw:hover:-translate-y-0.5 tw:hover:shadow-xl tw:active:translate-y-0 tw:active:scale-95"
          >
            <span aria-hidden="true">🔁</span> Retake quiz
          </button>
        ) : (
          <>
            <button
              type="submit"
              className={
                'quiz-submit tw:relative tw:inline-flex tw:min-h-12 tw:cursor-pointer tw:items-center tw:gap-2 tw:overflow-hidden tw:rounded-2xl tw:border-0 tw:px-6 tw:text-base tw:font-extrabold tw:transition tw:duration-200 tw:active:scale-95 ' +
                (ready
                  ? 'tw:bg-linear-to-br tw:from-accent tw:to-accent-hover tw:text-on-accent tw:shadow-lg tw:hover:-translate-y-0.5 tw:hover:shadow-xl tw:anim:animate-pop-in'
                  : 'tw:bg-surface-subtle tw:text-muted')
              }
            >
              {ready && (
                <span
                  aria-hidden="true"
                  className="tw:absolute tw:inset-y-0 tw:left-0 tw:w-1/3 tw:bg-white/25 tw:anim:animate-sheen"
                />
              )}
              <span aria-hidden="true">{ready ? '🚀' : '🔒'}</span> Check answers
            </button>
            <span className="tw:text-sm tw:font-semibold tw:text-muted" aria-live="polite">
              {ready ? 'All set. Let’s see how you did!' : `Answer ${left} more to unlock`}
            </span>
          </>
        )}
      </div>
    </form>
  );
}
