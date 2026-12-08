import {useEffect, useRef, useState} from 'react';
import type {ReactNode} from 'react';
import {FormattedText, TimeLink} from '../notes/note-content.tsx';
import {DAILY_LIMIT, canRateCard, dailyDeck, formatIntervalLabel, isRetryDue, localMidnight, reviewedToday} from './revision.ts';

import type {Screenshot, WeakTopic} from '../../domain/lecture.ts';
import type {CardSchedule, Rating} from '../../domain/review-schedule.ts';
import type {TimeLinkProps} from '../notes/note-content.tsx';
import type {Flashcard} from './revision.ts';

interface DeckProps {
  cards?: Flashcard[];
  states?: Record<string, CardSchedule>;
  weakTopics?: WeakTopic[];
  videoId: string;
  onReview: (card: Flashcard, rating: Rating) => boolean | void | Promise<boolean | void>;
  onResolveWeak?: (key: string) => void | Promise<unknown>;
  /** Explain that only recall (not the Mastered button) fixes a topic for XP and quests. */
  recallHint?: boolean;
  onExportAnki: () => void;
  onJump?: TimeLinkProps['onJump'];
}

type DeckFilter = 'due' | 'weak' | 'all';

const CARD_LABELS = {term: 'Term', concept: 'Concept', diagram: 'Diagram step', 'quiz-miss': 'Quiz review', quiz: 'Quiz', interview: 'Interview'};

export const RATINGS: {id: Rating; label: string; tone: string}[] = [
  {id: 'again', label: 'Again', tone: 'danger-ghost'},
  {id: 'hard', label: 'Hard', tone: ''},
  {id: 'good', label: 'Good', tone: 'primary'},
  {id: 'easy', label: 'Easy', tone: ''},
];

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
  onRate: (rating: Rating) => void;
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

/**
 * One flashcard: the prompt, a typed or multiple-choice attempt, the answer and the rating buttons, with the
 * Space and 1–4 shortcuts. Attempt state lives here, so give it a new `key` to start a fresh attempt.
 */
export function FlashcardCard({
  card, videoId, canRate, retry, pending, counter, context, lockedMessage, onRate, onNext, onNextLocked, onDeferRetry, onJump, loadFrame,
}: FlashcardCardProps) {
  const [revealed, setRevealed] = useState<{forgot: boolean} | null>(null);
  const [choice, setChoice] = useState<number | undefined>(undefined);
  const [response, setResponse] = useState('');
  const [loadedFrame, setLoadedFrame] = useState<Screenshot | undefined>(undefined);
  const root = useRef<HTMLDivElement>(null);
  const answerRef = useRef<HTMLDivElement>(null);
  const answerVisible = revealed !== null;
  const multipleChoice = Boolean(card.options?.length);
  const readyToCheck = multipleChoice ? choice !== undefined : Boolean(response.trim());
  const incorrectChoice = multipleChoice && choice !== undefined && choice !== card.correctIndex;
  const retryOnly = answerVisible && (revealed?.forgot || incorrectChoice);
  const frame = card.frame ?? loadedFrame;
  const cardVideo = card.videoId || videoId;

  useEffect(() => {
    if (answerVisible) answerRef.current?.focus();
  }, [answerVisible]);

  useEffect(() => {
    if (!answerVisible || card.frame || !loadFrame) return;
    let live = true;
    void loadFrame(card).then(found => { if (live) setLoadedFrame(found); }).catch(() => {});
    return () => { live = false; };
  }, [answerVisible, card, loadFrame]);

  function revealAnswer(forgot = false) {
    if (answerVisible || (!forgot && !readyToCheck)) return;
    setRevealed({forgot});
  }

  function rate(rating: Rating) {
    if (!answerVisible || !canRate || pending || (retryOnly && rating !== 'again')) return;
    onRate(rating);
  }

  useEffect(() => {
    function keydown(event: KeyboardEvent) {
      const el = event.target;
      if (!(el instanceof Element)) return;
      const workspace = root.current?.closest('.flashcards-workspace');
      if (pending || event.repeat || event.defaultPrevented || event.isComposing ||
          event.ctrlKey || event.altKey || event.metaKey || event.shiftKey ||
          el.closest?.('input,select,textarea,[contenteditable]:not([contenteditable="false"]),dialog,[aria-modal="true"]') ||
          (el !== document.body && !workspace?.contains(el))) return;
      if (event.key === ' ' && readyToCheck && !answerVisible && !el.closest?.('button,a')) {
        event.preventDefault();
        revealAnswer();
      } else if (answerVisible && canRate && /^[1-4]$/.test(event.key)) {
        event.preventDefault();
        rate(RATINGS[Number(event.key) - 1].id);
      }
    }
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  });

  return <div className="flashcard" ref={root}>
    <div className="flashcard-meta">
      {context}
      <span className="flashcard-source" data-source={card.sourceType}>
        {CARD_LABELS[card.sourceType]}
      </span>
      {retry && <span>Retry</span>}
      {card.weak && <span className="flashcard-weak-pill">Weak topic</span>}
      {counter && <span className="flashcard-counter">{counter}</span>}
      <TimeLink videoId={cardVideo} start={card.start} onJump={onJump} />
    </div>

    <div className="flashcard-front">
      <p><FormattedText text={card.front} /></p>
      {(card.chapter || card.topic) && <small className="flashcard-context">
        {[card.chapter, card.topic].filter(Boolean).join(' · ')}
      </small>}
    </div>

    {multipleChoice && <ol className="flashcard-options" type="A">
      {(card.options ?? []).map((option, index) => <li key={index}>
        <button type="button" aria-pressed={choice === index}
          disabled={answerVisible} onClick={() => setChoice(index)}>
          <FormattedText text={option} />
        </button>
      </li>)}
    </ol>}

    {answerVisible ? <div className="flashcard-back">
      {!revealed?.forgot && !multipleChoice && <div className="flashcard-attempt">
        <strong>Your answer</strong>
        <p>{response.trim()}</p>
      </div>}
      <div className="flashcard-answer" ref={answerRef} tabIndex={-1}>
        <span className="callout-badge">{multipleChoice ? 'Correct answer' : 'Reference answer'}</span>
        <p><FormattedText text={card.back} /></p>
        {card.explanation && <p className="flashcard-explanation"><FormattedText text={card.explanation} /></p>}
        {!revealed?.forgot && multipleChoice && <p>{incorrectChoice ? 'Your choice was incorrect.' : 'You chose correctly.'}</p>}
        {card.yourAnswer && <p className="flashcard-missed">
          Your choice in the original quiz <span><FormattedText text={card.yourAnswer} /></span>
        </p>}
        {card.hint && card.sourceType === 'term' && <p className="flashcard-hint">
          Example: <FormattedText text={card.hint} />
        </p>}
      </div>
      {frame && <figure className="flashcard-reference">
        <img src={frame.image} alt="Saved lecture frame for this explanation" />
        <figcaption>Lecture screenshot <TimeLink videoId={cardVideo}
          start={frame.start} onJump={onJump} /></figcaption>
      </figure>}
      {canRate ? <div className="flashcard-ratings" role="group" aria-label="Rate recall difficulty">
        {(retryOnly ? RATINGS.slice(0, 1) : RATINGS).map(rating => <button key={rating.id} type="button" className={retryOnly ? 'primary' : rating.tone}
          disabled={pending} onClick={() => rate(rating.id)}>
          <span>{rating.label}</span>
          <small>{rating.id === 'again' ? 'Retry today' : formatIntervalLabel(card.state, rating.id)}</small>
        </button>)}
      </div> : <p>{lockedMessage} {onNextLocked && <button onClick={onNextLocked}>Next card</button>}</p>}
    </div> : <form className="flashcard-recall" onSubmit={event => {
      event.preventDefault();
      revealAnswer();
    }}>
      {!multipleChoice && <label className="flashcard-draft">
        Your answer
        <textarea rows={3} value={response} placeholder="Write what you remember…"
          onChange={event => setResponse(event.target.value)}
          onKeyDown={event => {
            if ((event.ctrlKey || event.metaKey) && event.key === 'Enter' && !event.nativeEvent.isComposing) {
              event.preventDefault();
              revealAnswer();
            }
          }} />
      </label>}
      <div className="flashcard-reveal">
        <button type="submit" className="primary" disabled={!readyToCheck || pending}>Check my answer</button>
        <button type="button" disabled={pending} onClick={() => revealAnswer(true)}>
          {canRate ? 'I don’t remember' : 'Read answer'}
        </button>
        {onNext &&
          <button type="button" disabled={pending} onClick={onNext}>Next card</button>}
      </div>
    </form>}
    {retry && onDeferRetry && <button type="button" disabled={pending} onClick={onDeferRetry}>Review tomorrow</button>}
  </div>;
}

export function FlashcardsDeck({
  cards = [],
  states,
  weakTopics = [],
  videoId,
  onReview,
  onResolveWeak,
  recallHint = false,
  onExportAnki,
  onJump,
}: DeckProps) {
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

  async function handleRate(rating: Rating) {
    if (!activeCard || saving.current) return;
    saving.current = true;
    setPending(true);
    setError('');
    try {
      if (await onReview(activeCard, rating) === false) return;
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
    return <div className="flashcards-empty">
      <p>Save lecture notes or complete a quiz to build your flashcards.</p>
    </div>;
  }

  return <div className="flashcards-workspace" ref={workspace} tabIndex={-1}>
    <p>{count} / {DAILY_LIMIT} reviewed today · 1–4 to rate after checking</p>
    {error && <p role="alert">{error}</p>}
    <div className="flashcards-toolbar">
      <div className="flashcards-filters" role="group" aria-label="Flashcard deck filter">
        <button type="button" disabled={pending} className={filter === 'due' ? 'is-active' : undefined}
          onClick={() => selectFilter('due')}>
          Due ({dueCards.length})
        </button>
        {weakCards.length > 0 && <button type="button" disabled={pending} className={filter === 'weak' ? 'is-active' : undefined}
          onClick={() => selectFilter('weak')}>
          Weak ({weakCards.length})
        </button>}
        <button type="button" disabled={pending} className={filter === 'all' ? 'is-active' : undefined}
          onClick={() => selectFilter('all')}>
          All ({cards.length})
        </button>
      </div>
      <button type="button" className="flashcards-anki-btn" onClick={onExportAnki} disabled={!cards.length}
        title="Download tab-separated deck for Anki import">
        Export Anki (.tsv)
      </button>
    </div>

    {activeCard ? <FlashcardCard key={activeCard.id + ':' + attempt} card={activeCard} videoId={videoId}
      canRate={canRate} retry={retry} pending={pending}
      counter={Math.min(cursor + 1, deck.length) + ' / ' + deck.length}
      lockedMessage={count >= DAILY_LIMIT ? 'Daily limit reached.' : 'Reviewed today.'}
      onRate={rating => void handleRate(rating)}
      onNext={filter === 'all' && deck.length > 1 ? advance : undefined}
      onNextLocked={deck.length > 1 ? advance : undefined}
      onDeferRetry={filter === 'due' ? deferRetry : undefined}
      onJump={onJump} /> : <div className="flashcards-caught-up">
      {filter === 'due' && retryOutcomes.length > 0 && <p role="status">
        Missed this session {retryOutcomes.length} · Recalled on retry {recalled} · To review tomorrow {retryOutcomes.length - recalled}
      </p>}
      <p>{count >= DAILY_LIMIT ? 'Daily limit reached. Review resumes tomorrow.' : filter === 'weak' ? 'No weak cards to review.' : 'All caught up! No flashcards are due right now.'}</p>
      {cards.length > 0 && <button type="button" onClick={() => selectFilter('all')}>Practice all {cards.length} cards</button>}
    </div>}

    {weakTopics.length > 0 && <section className="weak-topics" aria-label="Weak topics to review">
      <h4>Weak topics ({weakTopics.length})</h4>
      {recallHint && onResolveWeak && <p className="weak-topics-hint">Rate a topic’s cards Good to fix it and earn XP. Mastered just hides it.</p>}
      <ul>
        {weakTopics.map(item => {
          const misses = (item.quizMisses ?? 0) + (item.reviewMisses ?? 0);
          return <li key={item.key}>
            <div className="weak-topic-info">
              <strong>{item.topic}</strong>
              <small>
                {misses} {misses === 1 ? 'miss' : 'misses'}
                {item.chapter ? ' · ' + item.chapter : ''}
              </small>
            </div>
            <div className="weak-topic-actions">
              <TimeLink videoId={videoId} start={item.start} onJump={onJump} />
              {onResolveWeak && <button type="button" className="weak-resolve-btn"
                onClick={() => void onResolveWeak(item.key)}>Mastered</button>}
            </div>
          </li>;
        })}
      </ul>
    </section>}
  </div>;
}
