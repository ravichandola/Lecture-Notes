import {useEffect, useMemo, useRef, useState, useEffectEvent} from 'react';
import type {ReactNode} from 'react';
import {FormattedText, TimeLink} from '../notes/note-content.tsx';
import {showAnswerReaction} from './answer-feedback.tsx';
import {contentSignature, verdictForRating} from '../../../backend/domain/recall-grade.ts';
import {withAiQuestions} from './ai-questions.ts';
import {SessionScorecard} from './session-scorecard.tsx';
import type {CardOutcome} from '../../../backend/domain/recall-grade.ts';
import {
  DAILY_LIMIT,
  canRateCard,
  dailyDeck,
  formatIntervalLabel,
  isRetryDue,
  localMidnight,
  reviewedToday,
} from '../../../backend/study/revision.ts';

import type {Screenshot, WeakTopic} from '../../../backend/domain/lecture.ts';
import type {CardSchedule, Rating} from '../../../backend/domain/review-schedule.ts';
import type {TimeLinkProps} from '../notes/note-content.tsx';
import type {Flashcard} from '../../../backend/study/revision.ts';

interface DeckProps {
  cards?: Flashcard[];
  states?: Record<string, CardSchedule>;
  weakTopics?: WeakTopic[];
  videoId: string;
  onReview: (card: Flashcard, rating: Rating) => boolean | void | Promise<boolean | void>;
  onResolveWeak?: (key: string) => void | Promise<unknown>;
  /** Explain that only recall (not the Mastered button) fixes a topic for XP and quests. */
  recallHint?: boolean;
  onExportAnki?: () => void;
  onJump?: TimeLinkProps['onJump'];
}

type DeckFilter = 'due' | 'weak' | 'all';

const CARD_LABELS = {
  term: 'Term',
  concept: 'Concept',
  diagram: 'Diagram step',
  'quiz-miss': 'Quiz review',
  quiz: 'Quiz',
  interview: 'Interview',
};

export const RATINGS: {id: Rating; label: string; tone: string}[] = [
  {id: 'again', label: 'Again', tone: 'danger-ghost'},
  {id: 'hard', label: 'Hard', tone: ''},
  {id: 'good', label: 'Good', tone: 'primary'},
  {id: 'easy', label: 'Easy', tone: ''},
];

/** Look of each rating tile in the card: emoji, colours and the stagger delay of its entrance. */
const RATING_STYLE: Record<Rating, {emoji: string; className: string}> = {
  again: {
    emoji: '😵',
    className:
      'tw:border-bad-line tw:bg-bad-bg tw:text-bad-ink tw:hover:shadow-[0_10px_24px_-10px_var(--rose)] tw:anim:animate-[rise-in_380ms_cubic-bezier(.2,.8,.2,1)_0ms_both]',
  },
  hard: {
    emoji: '😬',
    className:
      'tw:border-warn-line tw:bg-warn-bg tw:text-warn-ink tw:hover:shadow-[0_10px_24px_-10px_var(--amber)] tw:anim:animate-[rise-in_380ms_cubic-bezier(.2,.8,.2,1)_60ms_both]',
  },
  good: {
    emoji: '😊',
    className:
      'tw:border-accent tw:bg-accent tw:text-on-accent tw:hover:shadow-[0_10px_24px_-8px_var(--purple)] tw:anim:animate-[rise-in_380ms_cubic-bezier(.2,.8,.2,1)_120ms_both]',
  },
  easy: {
    emoji: '🚀',
    className:
      'tw:border-good-line tw:bg-good-bg tw:text-good-ink tw:hover:shadow-[0_10px_24px_-10px_var(--teal)] tw:anim:animate-[rise-in_380ms_cubic-bezier(.2,.8,.2,1)_180ms_both]',
  },
};

const PILL =
  'tw:inline-flex tw:items-center tw:gap-1 tw:rounded-full tw:px-2.5 tw:py-1 tw:text-xs tw:font-bold tw:leading-none';
const BUTTON =
  'tw:inline-flex tw:min-h-11 tw:cursor-pointer tw:items-center tw:justify-center tw:gap-2 tw:rounded-xl tw:border tw:px-5 tw:text-sm tw:font-bold ' +
  'tw:transition tw:duration-200 tw:hover:-translate-y-0.5 tw:active:translate-y-0 tw:active:scale-95 tw:disabled:cursor-not-allowed tw:disabled:opacity-45 tw:disabled:hover:translate-y-0';
const PRIMARY =
  BUTTON +
  ' tw:border-transparent tw:bg-[linear-gradient(135deg,var(--purple),color-mix(in_srgb,var(--purple)_60%,#ec4899))] tw:text-on-accent ' +
  'tw:shadow-[0_8px_20px_-8px_var(--purple)] tw:hover:shadow-[0_12px_26px_-8px_var(--purple)]';
const GHOST = BUTTON + ' tw:border-line tw:bg-surface tw:text-ink tw:hover:border-line-strong tw:hover:bg-lavender';

export function useReviewClock() {
  const [day, setDay] = useState(() => localMidnight(Date.now()));
  useEffect(() => {
    const timer = setTimeout(() => setDay(localMidnight(Date.now())), localMidnight(Date.now(), 1) - Date.now() + 10);
    return () => clearTimeout(timer);
  }, [day]);

  return Date.now();
}

export interface FlashcardCardProps {
  card: Flashcard;
  /** Fallback video for the timestamp when the card has none. */
  videoId: string;
  canRate: boolean;
  retry: boolean;
  pending: boolean;
  /** Shown at the end of the meta row, for example "3 / 12". */
  counter?: string;
  /** Shown first in the meta row, for example the lecture a global card comes from. */
  context?: ReactNode;
  /** Message when the card cannot be rated, for example "Daily limit reached." */
  lockedMessage?: string;
  /** The rating, and how the attempt went (for the session scorecard). */
  onRate: (rating: Rating, outcome: AttemptOutcome) => void;
  /**
   * Hands-free session (Review all with AI): no rating buttons. After the answer shows, "Next card" calls this with
   * the rating already known (multiple choice, "I don't remember") or null for a typed answer, which the AI scores
   * at the end of the session.
   */
  onAdvance?: (rating: Rating | null, outcome: AttemptOutcome) => void;
  /** Offers "Next card" while answering (browse mode). */
  onNext?: () => void;
  /** Offers "Next card" when the card cannot be rated. */
  onNextLocked?: () => void;
  /** Offers "Review tomorrow" on a retry. */
  onDeferRetry?: () => void;
  onJump?: TimeLinkProps['onJump'];
  /** Loads a nearby screenshot when the card has none, once its answer is shown. */
  loadFrame?: (card: Flashcard) => Promise<Screenshot | undefined>;
}

/** How one attempt went, without the session's card key. */
export type AttemptOutcome = Omit<CardOutcome, 'key' | 'lectureTitle' | 'language'>;

/**
 * One flashcard: the prompt, a typed or multiple-choice attempt, the answer and the rating buttons, with the
 * Space and 1–4 shortcuts. Attempt state lives here, so give it a new `key` to start a fresh attempt.
 */
export function FlashcardCard({
  card,
  videoId,
  canRate,
  retry,
  pending,
  counter,
  context,
  lockedMessage,
  onRate,
  onAdvance,
  onNext,
  onNextLocked,
  onDeferRetry,
  onJump,
  loadFrame,
}: FlashcardCardProps) {
  const [revealed, setRevealed] = useState<{forgot: boolean} | null>(null);
  const [choice, setChoice] = useState<number | undefined>(undefined);
  const [response, setResponse] = useState('');
  const [loadedFrame, setLoadedFrame] = useState<Screenshot | undefined>(undefined);

  const root = useRef<HTMLDivElement>(null);
  const answerRef = useRef<HTMLDivElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  const handsFree = Boolean(onAdvance) && canRate;
  const answerVisible = revealed !== null;
  const multipleChoice = Boolean(card.options?.length);
  const readyToCheck = multipleChoice ? choice !== undefined : Boolean(response.trim());
  const incorrectChoice = multipleChoice && choice !== undefined && choice !== card.correctIndex;
  const retryOnly = answerVisible && (revealed?.forgot || incorrectChoice);
  const frame = card.frame ?? loadedFrame;
  const cardVideo = card.videoId || videoId;

  const focusAfterReveal = useEffectEvent(() => (handsFree ? nextRef.current : answerRef.current)?.focus());
  useEffect(() => {
    if (answerVisible) focusAfterReveal();
  }, [answerVisible]);

  useEffect(() => {
    if (!answerVisible || card.frame || !loadFrame) return;
    let live = true;
    void loadFrame(card)
      .then(found => {
        if (live) setLoadedFrame(found);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [answerVisible, card, loadFrame]);

  function revealAnswer(forgot = false) {
    if (answerVisible || (!forgot && !readyToCheck)) return;
    setRevealed({forgot});
    // A playful reaction, never right or wrong: answers are judged together at the end of the session.
    if (canRate) showAnswerReaction();
  }

  /** Hands-free: the rating when it is already known, or null for a typed answer the AI scores later. */
  function advance() {
    if (!answerVisible || !onAdvance || pending) return;
    const known: Rating | null = revealed?.forgot || incorrectChoice ? 'again' : multipleChoice ? 'good' : null;
    const outcome = outcomeFor(known ?? 'good');
    onAdvance(known, known ? outcome : {...outcome, unscored: true});
  }

  function outcomeFor(rating: Rating): AttemptOutcome {
    const answer = multipleChoice ? card.options?.[choice ?? -1] : response.trim();
    const base = {
      question: card.front,
      reference: [card.back, card.explanation].filter(Boolean).join('\n'),
      answer: revealed?.forgot ? undefined : answer || undefined,
    };
    if (revealed?.forgot) return {...base, verdict: 'incorrect', source: 'self', forgot: true};
    if (multipleChoice) return {...base, verdict: incorrectChoice ? 'incorrect' : 'correct', source: 'choice'};
    return {...base, verdict: verdictForRating(rating), source: 'self'};
  }

  function rate(rating: Rating) {
    if (!answerVisible || !canRate || handsFree || pending || (retryOnly && rating !== 'again')) return;
    onRate(rating, outcomeFor(rating));
  }

  useEffect(() => {
    function keydown(event: KeyboardEvent) {
      const el = event.target;
      if (!(el instanceof Element)) return;
      const workspace = root.current?.closest('.flashcards-workspace');
      if (
        pending ||
        event.repeat ||
        event.defaultPrevented ||
        event.isComposing ||
        event.ctrlKey ||
        event.altKey ||
        event.metaKey ||
        event.shiftKey ||
        el.closest?.(
          'input,select,textarea,[contenteditable]:not([contenteditable="false"]),dialog,[aria-modal="true"]',
        ) ||
        (el !== document.body && !workspace?.contains(el))
      )
        return;
      if (event.key === ' ' && readyToCheck && !answerVisible && !el.closest?.('button,a')) {
        event.preventDefault();
        revealAnswer();
      } else if (
        handsFree &&
        answerVisible &&
        (event.key === 'Enter' || event.key === ' ') &&
        !el.closest?.('button,a')
      ) {
        event.preventDefault();
        advance();
      } else if (answerVisible && canRate && !handsFree && /^[1-4]$/.test(event.key)) {
        event.preventDefault();
        rate(RATINGS[Number(event.key) - 1].id);
      }
    }
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  });

  return (
    <div
      ref={root}
      className={
        'flashcard tw:relative tw:grid tw:gap-5 tw:overflow-hidden tw:rounded-3xl tw:border tw:border-line tw:bg-surface tw:p-5 tw:sm:p-7 tw:anim:animate-card-in ' +
        'tw:shadow-[0_1px_2px_rgba(0,0,0,.04),0_18px_40px_-24px_color-mix(in_srgb,var(--purple)_45%,transparent)]'
      }
    >
      <span
        aria-hidden="true"
        className="tw:pointer-events-none tw:absolute tw:inset-x-0 tw:top-0 tw:h-1.5 tw:bg-[length:200%_100%] tw:bg-[linear-gradient(90deg,var(--purple),#ec4899,#f59e0b,var(--purple))] tw:anim:animate-shine"
      />

      <div className="flashcard-meta tw:flex tw:flex-wrap tw:items-center tw:gap-2 tw:text-xs">
        {context}
        <span className={'flashcard-source ' + PILL + ' tw:bg-lavender tw:text-accent'} data-source={card.sourceType}>
          {CARD_LABELS[card.sourceType]}
        </span>
        {retry && <span className={PILL + ' tw:bg-warn-bg tw:text-warn-ink'}>↻ Retry</span>}
        {card.weak && (
          <span className={'flashcard-weak-pill ' + PILL + ' tw:bg-bad-bg tw:text-bad-ink'}>Weak topic</span>
        )}
        <span className="tw:ml-auto tw:flex tw:items-center tw:gap-2">
          {counter && (
            <span className={'flashcard-counter ' + PILL + ' tw:bg-surface-subtle tw:text-muted tw:tabular-nums'}>
              {counter}
            </span>
          )}
          <TimeLink videoId={cardVideo} start={card.start} onJump={onJump} />
        </span>
      </div>

      <div className="flashcard-front tw:anim:animate-rise-in">
        <p className="tw:m-0 tw:text-2xl tw:font-extrabold tw:leading-snug tw:tracking-tight tw:text-ink tw:sm:text-[1.7rem]">
          <FormattedText text={card.front} />
        </p>
        {(card.chapter || card.topic) && (
          <small className="flashcard-context tw:mt-2 tw:flex tw:flex-wrap tw:gap-1.5 tw:text-sm tw:text-muted">
            {[card.chapter, card.topic].filter(Boolean).map((part, index) => (
              <span key={index} className="tw:rounded-md tw:bg-surface-subtle tw:px-2 tw:py-0.5">
                # {part}
              </span>
            ))}
          </small>
        )}
      </div>

      {multipleChoice && (
        <ol className="flashcard-options tw:m-0 tw:grid tw:list-none tw:gap-2.5 tw:p-0 tw:sm:grid-cols-2" type="A">
          {(card.options ?? []).map((option, index) => {
            const chosen = choice === index;
            const isCorrect = answerVisible && index === card.correctIndex;
            const isWrong = answerVisible && chosen && index !== card.correctIndex;
            return (
              <li key={index} className="tw:anim:animate-rise-in">
                <button
                  type="button"
                  aria-pressed={chosen}
                  disabled={answerVisible}
                  onClick={() => setChoice(index)}
                  className={
                    'tw:group tw:flex tw:w-full tw:cursor-pointer tw:items-center tw:gap-3 tw:rounded-2xl tw:border-2 tw:p-3.5 tw:text-left tw:text-base tw:font-semibold tw:transition tw:duration-200 tw:disabled:cursor-default ' +
                    (isCorrect
                      ? 'tw:border-good tw:bg-good-bg tw:text-good-ink'
                      : isWrong
                        ? 'tw:border-bad tw:bg-bad-bg tw:text-bad-ink'
                        : chosen
                          ? 'tw:border-accent tw:bg-lavender tw:text-ink tw:shadow-[0_6px_16px_-8px_var(--purple)]'
                          : 'tw:border-line tw:bg-surface tw:text-ink tw:enabled:hover:-translate-y-0.5 tw:enabled:hover:border-line-strong')
                  }
                >
                  <span
                    aria-hidden="true"
                    className={
                      'tw:grid tw:h-8 tw:w-8 tw:flex-none tw:place-items-center tw:rounded-lg tw:text-sm tw:font-extrabold ' +
                      (isCorrect
                        ? 'tw:bg-good tw:text-white'
                        : isWrong
                          ? 'tw:bg-bad tw:text-white'
                          : chosen
                            ? 'tw:bg-accent tw:text-on-accent'
                            : 'tw:bg-surface-subtle tw:text-muted')
                    }
                  >
                    {isCorrect ? '✓' : isWrong ? '✕' : String.fromCharCode(65 + index)}
                  </span>
                  <span className="tw:min-w-0">
                    <FormattedText text={option} />
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      )}

      {answerVisible ? (
        <div className="flashcard-back tw:grid tw:gap-4 tw:anim:animate-rise-in">
          <div className={'tw:grid tw:gap-3 ' + (!revealed?.forgot && !multipleChoice ? 'tw:md:grid-cols-2' : '')}>
            {!revealed?.forgot && !multipleChoice && (
              <div className="flashcard-attempt tw:rounded-2xl tw:border tw:border-dashed tw:border-line-strong tw:bg-surface-subtle tw:p-4">
                <strong className="tw:text-xs tw:font-bold tw:uppercase tw:tracking-wider tw:text-muted">
                  Your answer
                </strong>
                <p className="tw:mt-1.5 tw:mb-0 tw:text-base tw:text-ink">{response.trim()}</p>
              </div>
            )}
            <div
              className="flashcard-answer tw:rounded-2xl tw:border tw:border-good-line tw:border-l-4 tw:border-l-good tw:bg-good-bg tw:p-4 tw:text-base tw:text-ink tw:outline-none"
              ref={answerRef}
              tabIndex={-1}
            >
              <span className="callout-badge tw:text-xs tw:font-bold tw:uppercase tw:tracking-wider tw:text-good-ink">
                ✓ {multipleChoice ? 'Correct answer' : 'Reference answer'}
              </span>
              <p className="tw:mt-1.5 tw:mb-0">
                <FormattedText text={card.back} />
              </p>
              {card.explanation && (
                <p className="flashcard-explanation tw:mt-2 tw:mb-0 tw:text-sm tw:text-body">
                  <FormattedText text={card.explanation} />
                </p>
              )}
              {!revealed?.forgot && multipleChoice && (
                <p
                  className={
                    'tw:mt-2 tw:mb-0 tw:text-sm tw:font-bold ' +
                    (incorrectChoice ? 'tw:text-bad-ink' : 'tw:text-good-ink')
                  }
                >
                  {incorrectChoice ? 'Your choice was incorrect.' : 'You chose correctly.'}
                </p>
              )}
              {card.yourAnswer && (
                <p className="flashcard-missed tw:mt-2 tw:mb-0 tw:text-sm tw:text-muted">
                  Your choice in the original quiz{' '}
                  <span className="tw:line-through">
                    <FormattedText text={card.yourAnswer} />
                  </span>
                </p>
              )}
              {card.hint && card.sourceType === 'term' && (
                <p className="flashcard-hint tw:mt-2 tw:mb-0 tw:text-sm tw:text-body">
                  Example: <FormattedText text={card.hint} />
                </p>
              )}
            </div>
          </div>
          {frame && (
            <figure className="flashcard-reference tw:m-0 tw:overflow-hidden tw:rounded-2xl tw:border tw:border-line">
              <img src={frame.image} alt="Saved lecture frame for this explanation" className="tw:block tw:w-full" />
              <figcaption className="tw:flex tw:items-center tw:gap-2 tw:px-3 tw:py-2 tw:text-xs tw:text-muted">
                Lecture screenshot <TimeLink videoId={cardVideo} start={frame.start} onJump={onJump} />
              </figcaption>
            </figure>
          )}
          {handsFree ? (
            <div className="tw:flex tw:flex-wrap tw:items-center tw:justify-between tw:gap-3 tw:anim:animate-rise-in">
              <p className="tw:m-0 tw:text-sm tw:font-semibold tw:text-muted">
                📝 Saved. Your score comes at the end of the session.
              </p>
              <button
                ref={nextRef}
                type="button"
                data-next-card=""
                className={PRIMARY}
                disabled={pending}
                onClick={advance}
              >
                Next card <span aria-hidden="true">→</span>
              </button>
            </div>
          ) : canRate ? (
            <div className="tw:grid tw:gap-2">
              <p className="tw:m-0 tw:text-sm tw:font-semibold tw:text-muted">
                {retryOnly ? 'Let’s see this one again soon.' : 'How well did you remember?'}
              </p>
              <div
                className={
                  'flashcard-ratings tw:grid tw:gap-2.5 ' +
                  (retryOnly ? 'tw:grid-cols-1' : 'tw:grid-cols-2 tw:sm:grid-cols-4')
                }
                role="group"
                aria-label="Rate recall difficulty"
              >
                {(retryOnly ? RATINGS.slice(0, 1) : RATINGS).map((rating, index) => (
                  <button
                    key={rating.id}
                    type="button"
                    disabled={pending}
                    onClick={() => rate(rating.id)}
                    className={
                      'tw:relative tw:grid tw:min-h-20 tw:cursor-pointer tw:justify-items-center tw:gap-0.5 tw:rounded-2xl tw:border-2 tw:px-2 tw:py-3 tw:transition tw:duration-200 ' +
                      'tw:hover:-translate-y-1 tw:active:translate-y-0 tw:active:scale-95 tw:disabled:cursor-wait tw:disabled:opacity-50 ' +
                      (retryOnly ? RATING_STYLE.good.className : RATING_STYLE[rating.id].className)
                    }
                  >
                    <kbd
                      aria-hidden="true"
                      className="tw:absolute tw:top-1.5 tw:left-2 tw:font-mono tw:text-[10px] tw:font-bold tw:opacity-60"
                    >
                      {index + 1}
                    </kbd>
                    <span aria-hidden="true" className="tw:text-2xl tw:leading-none">
                      {RATING_STYLE[rating.id].emoji}
                    </span>
                    <span className="tw:text-sm tw:font-extrabold">{rating.label}</span>
                    <small className="tw:text-[11px] tw:font-semibold tw:opacity-80">
                      {rating.id === 'again' ? 'Retry today' : formatIntervalLabel(card.state, rating.id)}
                    </small>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <p className="tw:m-0 tw:flex tw:flex-wrap tw:items-center tw:gap-3 tw:text-sm tw:text-muted">
              {lockedMessage}{' '}
              {onNextLocked && (
                <button type="button" className={GHOST} onClick={onNextLocked}>
                  Next card →
                </button>
              )}
            </p>
          )}
        </div>
      ) : (
        <form
          className="flashcard-recall tw:grid tw:gap-4"
          onSubmit={event => {
            event.preventDefault();
            revealAnswer();
          }}
        >
          {!multipleChoice && (
            <div className="tw:grid tw:gap-2">
              <label className="flashcard-draft tw:grid tw:gap-2 tw:text-sm tw:font-bold tw:text-ink">
                Your answer
                <textarea
                  rows={3}
                  value={response}
                  placeholder="Type what you remember — even a rough idea counts…"
                  className="tw:w-full tw:min-w-0 tw:resize-y tw:rounded-2xl tw:border-2 tw:border-line tw:bg-canvas tw:px-4 tw:py-3 tw:text-base tw:font-normal tw:text-ink tw:outline-none tw:transition tw:duration-200 tw:placeholder:text-muted tw:focus:border-accent tw:focus:bg-surface tw:focus:shadow-[0_0_0_4px_color-mix(in_srgb,var(--purple)_18%,transparent)]"
                  onChange={event => setResponse(event.target.value)}
                  onKeyDown={event => {
                    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && !event.nativeEvent.isComposing) {
                      event.preventDefault();
                      revealAnswer();
                    }
                  }}
                />
              </label>
              <span aria-hidden="true" className="tw:text-xs tw:text-muted">
                <kbd className="tw:rounded tw:border tw:border-line tw:bg-surface-subtle tw:px-1.5 tw:py-0.5 tw:font-mono">
                  ⌘/Ctrl + Enter
                </kbd>{' '}
                to check
              </span>
            </div>
          )}
          <div className="flashcard-reveal tw:flex tw:flex-wrap tw:items-center tw:gap-2.5">
            <button type="submit" className={PRIMARY} disabled={!readyToCheck || pending}>
              Check my answer
            </button>
            <button type="button" className={GHOST} disabled={pending} onClick={() => revealAnswer(true)}>
              {canRate ? 'I don’t remember' : 'Read answer'}
            </button>
            {onNext && (
              <button type="button" className={GHOST} disabled={pending} onClick={onNext}>
                Next card
              </button>
            )}
          </div>
        </form>
      )}
      {retry && onDeferRetry && (
        <button
          type="button"
          disabled={pending}
          onClick={onDeferRetry}
          className="tw:justify-self-start tw:cursor-pointer tw:rounded-lg tw:border-0 tw:bg-transparent tw:px-1 tw:py-1 tw:text-sm tw:font-semibold tw:text-muted tw:underline tw:decoration-dotted tw:underline-offset-4 tw:transition tw:hover:text-accent tw:disabled:opacity-50"
        >
          Review tomorrow
        </button>
      )}
    </div>
  );
}

/**
 * Cards this page has already put through the AI question writer: the AI question, or null when the card keeps
 * its template (not rewritable, or the model failed). The deck remounts on every visit to the Flashcards tab;
 * without this each visit waited on the writer again and, while Gemini was failing, asked it again every time.
 */
const triedCards = new Map<string, {front: string; template: string} | null>();

function triedKey(card: Flashcard) {
  return [card.videoId ?? '', card.language ?? '', card.id, contentSignature(card.front, card.back)].join('\u0000');
}

/**
 * The deck's cards with AI-written questions. Cards never tried on this page are written first (waited for, with
 * progress, when nothing is ready yet); later changes to the deck are written in the background.
 */
function useAiQuestions(source: readonly Flashcard[]) {
  const pending = source.filter(card => !triedCards.has(triedKey(card)));
  const identity = pending.map(triedKey).join('|');
  const [ready, setReady] = useState(() => pending.length === 0);
  /** Bumped when `triedCards` gains entries, so the cards below pick them up. */
  const [version, setVersion] = useState(0);
  const [progress, setProgress] = useState<{done: number; total: number} | null>(null);
  const latest = useRef(pending);
  latest.current = pending;
  useEffect(() => {
    const cards = latest.current;
    if (!cards.length) {
      setReady(true);
      return;
    }
    let live = true;
    const controller = new AbortController();
    void withAiQuestions(cards, cards[0]?.language ?? 'english', {
      signal: controller.signal,
      onProgress: (done, total) => {
        if (live) setProgress({done, total});
      },
    })
      .then(result => {
        // Cut short by leaving the tab: keep what was written and try the rest on the next visit.
        const finished = !controller.signal.aborted;
        result.forEach((card, index) => {
          if (card.aiQuestion && card.templateFront)
            triedCards.set(triedKey(cards[index]), {front: card.front, template: card.templateFront});
          else if (finished) triedCards.set(triedKey(cards[index]), null);
        });
      })
      .catch(() => {
        if (!controller.signal.aborted) for (const card of cards) triedCards.set(triedKey(card), null);
      })
      .finally(() => {
        if (!live) return;
        setProgress(null);
        setReady(true);
        setVersion(value => value + 1);
      });
    return () => {
      live = false;
      controller.abort();
    };
  }, [identity]);
  const cards = useMemo(() => {
    void version; // Stands for `triedCards`, which lives outside React.
    return source.map(card => {
      const ai = triedCards.get(triedKey(card));
      return ai && ai.template === card.front ? {...card, front: ai.front} : card;
    });
  }, [source, version]);
  return {cards, ready, progress};
}

export function FlashcardsDeck({
  cards: sourceCards = [],
  states,
  weakTopics = [],
  videoId,
  onReview,
  onResolveWeak,
  recallHint = false,
  onExportAnki,
  onJump,
}: DeckProps) {
  const {cards, ready, progress} = useAiQuestions(sourceCards);
  /** This sitting's answers, for the scorecard; cleared when a new sitting starts. */
  const [sitting, setSitting] = useState<CardOutcome[]>([]);
  const [finished, setFinished] = useState(false);
  useEffect(() => {
    setSitting([]);
    setFinished(false);
  }, [videoId]);
  const [filter, setFilter] = useState<DeckFilter>('due');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [outcomes, setOutcomes] = useState<Record<string, 'pending' | 'recalled'>>({});
  const [deferred, setDeferred] = useState<Record<string, number>>({});
  const saving = useRef(false);
  const workspace = useRef<HTMLDivElement>(null);
  const now = useReviewClock();
  const count = reviewedToday(states, now);
  const dueCards = dailyDeck(cards, count, now).filter(card => deferred[card.id] !== localMidnight(now));
  const weakCards = cards.filter(card => card.weak);
  const deck = filter === 'due' ? dueCards : filter === 'weak' ? weakCards : cards;
  const activeCard = deck.find(card => card.id === selectedId) ?? deck[0];
  const cursor = deck.indexOf(activeCard);
  const retry = isRetryDue(activeCard?.state, now);
  const canRate = Boolean(activeCard && canRateCard(activeCard, count, now));
  const retryOutcomes = Object.values(outcomes);
  const recalled = retryOutcomes.filter(outcome => outcome === 'recalled').length;

  function resetAttempt() {
    setAttempt(value => value + 1);
  }

  function selectFilter(next: DeckFilter) {
    setFilter(next);
    setSelectedId(null);
    resetAttempt();
  }

  function advance() {
    setSelectedId(deck[(cursor + 1) % deck.length]?.id ?? null);
    resetAttempt();
  }

  function newSitting() {
    setSitting([]);
    setFinished(false);
  }

  async function handleRate(rating: Rating, outcome: AttemptOutcome) {
    if (!activeCard || saving.current) return;
    saving.current = true;
    setPending(true);
    setError('');
    try {
      if ((await onReview(activeCard, rating)) === false) return;
      setSitting(previous => [...previous, {...outcome, key: activeCard.id, language: activeCard.language}]);
      if (rating === 'again' || retry) {
        setOutcomes(previous => ({...previous, [activeCard.id]: rating === 'again' ? 'pending' : 'recalled'}));
      }
      if (filter === 'due') {
        setSelectedId(null);
        resetAttempt();
      } else {
        advance();
      }
      workspace.current?.focus();
    } catch {
      setError('Could not save this review. Try again.');
    } finally {
      saving.current = false;
      setPending(false);
    }
  }

  function deferRetry() {
    setDeferred(previous => ({...previous, [activeCard.id]: localMidnight(now)}));
    setOutcomes(previous => ({...previous, [activeCard.id]: 'pending'}));
    advance();
    workspace.current?.focus();
  }

  if (!cards.length && !weakTopics.length) {
    return (
      <div className="flashcards-empty">
        <p>Save lecture notes or complete a quiz to build your flashcards.</p>
      </div>
    );
  }

  return (
    <div className="flashcards-workspace" ref={workspace} tabIndex={-1}>
      <p>
        {count} / {DAILY_LIMIT} reviewed today · 1–4 to rate after checking
      </p>
      {error && <p role="alert">{error}</p>}
      <div className="flashcards-toolbar">
        <div className="flashcards-filters" role="group" aria-label="Flashcard deck filter">
          <button
            type="button"
            disabled={pending}
            className={filter === 'due' ? 'is-active' : undefined}
            onClick={() => selectFilter('due')}
          >
            Due ({dueCards.length})
          </button>
          {weakCards.length > 0 && (
            <button
              type="button"
              disabled={pending}
              className={filter === 'weak' ? 'is-active' : undefined}
              onClick={() => selectFilter('weak')}
            >
              Weak ({weakCards.length})
            </button>
          )}
          <button
            type="button"
            disabled={pending}
            className={filter === 'all' ? 'is-active' : undefined}
            onClick={() => selectFilter('all')}
          >
            All ({cards.length})
          </button>
        </div>
        <button
          type="button"
          className="flashcards-anki-btn"
          onClick={onExportAnki}
          hidden={!onExportAnki}
          disabled={!cards.length}
          title="Download tab-separated deck for Anki import"
        >
          Export Anki (.tsv)
        </button>
      </div>

      {sitting.length > 0 && activeCard && !finished && (
        <button
          type="button"
          data-finish-sitting=""
          className="tw:inline-flex tw:items-center tw:gap-2 tw:justify-self-end tw:rounded-xl tw:border tw:border-accent tw:bg-lavender tw:px-4 tw:py-2 tw:text-sm tw:font-bold tw:text-accent tw:transition tw:hover:-translate-y-0.5 tw:active:scale-95"
          onClick={() => setFinished(true)}
        >
          🏁 Finish &amp; see scorecard ({sitting.length})
        </button>
      )}

      {!ready ? (
        <div
          className="tw:grid tw:justify-items-center tw:gap-3 tw:rounded-3xl tw:border tw:border-dashed tw:border-line tw:p-8 tw:text-center"
          role="status"
        >
          <span
            aria-hidden="true"
            className="tw:h-7 tw:w-7 tw:animate-spin tw:rounded-full tw:border-4 tw:border-accent tw:border-t-transparent"
          />
          <p className="tw:m-0 tw:font-bold tw:text-muted">
            {progress?.total
              ? `✨ AI is writing sharper questions… ${progress.done} / ${progress.total}`
              : 'Preparing your cards…'}
          </p>
        </div>
      ) : finished ? (
        <div className="flashcards-sitting-done tw:grid tw:justify-items-center tw:gap-4" data-sitting-done="">
          <SessionScorecard outcomes={sitting} />
          <button type="button" className={GHOST} onClick={newSitting}>
            Keep practising
          </button>
        </div>
      ) : activeCard ? (
        <FlashcardCard
          key={activeCard.id + ':' + attempt}
          card={activeCard}
          videoId={videoId}
          canRate={canRate}
          retry={retry}
          pending={pending}
          counter={Math.min(cursor + 1, deck.length) + ' / ' + deck.length}
          lockedMessage={count >= DAILY_LIMIT ? 'Daily limit reached.' : 'Reviewed today.'}
          onRate={(rating, outcome) => void handleRate(rating, outcome)}
          onNext={filter === 'all' && deck.length > 1 ? advance : undefined}
          onNextLocked={deck.length > 1 ? advance : undefined}
          onDeferRetry={filter === 'due' ? deferRetry : undefined}
          onJump={onJump}
        />
      ) : (
        <div className="flashcards-caught-up">
          {filter === 'due' && retryOutcomes.length > 0 && (
            <p role="status">
              Missed this session {retryOutcomes.length} · Recalled on retry {recalled} · To review tomorrow{' '}
              {retryOutcomes.length - recalled}
            </p>
          )}
          <p>
            {count >= DAILY_LIMIT
              ? 'Daily limit reached. Review resumes tomorrow.'
              : filter === 'weak'
                ? 'No weak cards to review.'
                : 'All caught up! No flashcards are due right now.'}
          </p>
          {sitting.length > 0 && <SessionScorecard outcomes={sitting} />}
          {cards.length > 0 && (
            <button
              type="button"
              onClick={() => {
                newSitting();
                selectFilter('all');
              }}
            >
              Practice all {cards.length} cards
            </button>
          )}
        </div>
      )}

      {weakTopics.length > 0 && (
        <section className="weak-topics" aria-label="Weak topics to review">
          <h4>Weak topics ({weakTopics.length})</h4>
          {recallHint && onResolveWeak && (
            <p className="weak-topics-hint">Rate a topic’s cards Good to fix it and earn XP. Mastered just hides it.</p>
          )}
          <ul>
            {weakTopics.map(item => {
              const misses = (item.quizMisses ?? 0) + (item.reviewMisses ?? 0);
              return (
                <li key={item.key}>
                  <div className="weak-topic-info">
                    <strong>{item.topic}</strong>
                    <small>
                      {misses} {misses === 1 ? 'miss' : 'misses'}
                      {item.chapter ? ' · ' + item.chapter : ''}
                    </small>
                  </div>
                  <div className="weak-topic-actions">
                    <TimeLink videoId={videoId} start={item.start} onJump={onJump} />
                    {onResolveWeak && (
                      <button type="button" className="weak-resolve-btn" onClick={() => void onResolveWeak(item.key)}>
                        Mastered
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
