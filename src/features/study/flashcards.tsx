import {useEffect, useRef, useState} from 'react';
import {FormattedText, TimeLink} from '../notes/note-content.tsx';
import {DAILY_LIMIT, canRateCard, dailyDeck, formatIntervalLabel, isRetryDue, localMidnight, reviewedToday} from './revision.ts';

import type {WeakTopic} from '../../domain/lecture.ts';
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

const RATINGS: {id: Rating; label: string; tone: string}[] = [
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
  const [revealed, setRevealed] = useState<{id: string; forgot: boolean} | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [choice, setChoice] = useState<{id: string; index: number} | null>(null);
  const [draft, setDraft] = useState<{id: string; text: string} | null>(null);
  const [outcomes, setOutcomes] = useState<Record<string, 'pending' | 'recalled'>>({});
  const [deferred, setDeferred] = useState<Record<string, number>>({});
  const saving = useRef(false);
  const workspace = useRef<HTMLDivElement>(null);
  const answerRef = useRef<HTMLDivElement>(null);
  const now = useReviewClock();
  const count = reviewedToday(states, now);
  const dueCards = dailyDeck(cards, count, now).filter(card => deferred[card.id] !== localMidnight(now));
  const weakCards = cards.filter(card => card.weak);
  const deck = filter === 'due' ? dueCards : filter === 'weak' ? weakCards : cards;
  const activeCard = deck.find(card => card.id === selectedId) ?? deck[0];
  const cursor = deck.indexOf(activeCard);
  const retry = isRetryDue(activeCard?.state, now);
  const canRate = activeCard && canRateCard(activeCard, count, now);
  const retryOutcomes = Object.values(outcomes);
  const recalled = retryOutcomes.filter(outcome => outcome === 'recalled').length;
  const answerVisible = Boolean(activeCard && revealed?.id === activeCard.id);
  const multipleChoice = Boolean(activeCard?.options?.length);
  const selectedOption = choice?.id === activeCard?.id ? choice?.index : undefined;
  const response = draft?.id === activeCard?.id ? draft?.text ?? '' : '';
  const readyToCheck = multipleChoice ? selectedOption !== undefined : Boolean(response.trim());
  const incorrectChoice = multipleChoice && selectedOption !== undefined && selectedOption !== activeCard.correctIndex;
  const retryOnly = answerVisible && (revealed?.forgot || incorrectChoice);

  useEffect(() => {
    if (answerVisible) answerRef.current?.focus();
  }, [answerVisible]);

  function revealAnswer(forgot = false) {
    if (!activeCard || answerVisible || (!forgot && !readyToCheck)) return;
    setRevealed({id: activeCard.id, forgot});
  }

  function resetAttempt() {
    setRevealed(null);
    setChoice(null);
    setDraft(null);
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
    if (!activeCard || !answerVisible || !canRate || saving.current || (retryOnly && rating !== 'again')) return;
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

  useEffect(() => {
    function keydown(event: KeyboardEvent) {
      const el = event.target;
      if (!(el instanceof Element)) return;
      if (!activeCard || pending || event.repeat || event.defaultPrevented || event.isComposing ||
          event.ctrlKey || event.altKey || event.metaKey || event.shiftKey ||
          el.closest?.('input,select,textarea,[contenteditable]:not([contenteditable="false"]),dialog,[aria-modal="true"]') ||
          (el !== document.body && !workspace.current?.contains(el))) return;
      if (event.key === ' ' && readyToCheck && !answerVisible && !el.closest?.('button,a')) {
        event.preventDefault();
        revealAnswer();
      } else if (answerVisible && canRate && /^[1-4]$/.test(event.key)) {
        event.preventDefault();
        void handleRate(RATINGS[Number(event.key) - 1].id);
      }
    }
    window.addEventListener('keydown', keydown);
    return () => window.removeEventListener('keydown', keydown);
  });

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

    {activeCard ? <div key={activeCard.id} className="flashcard">
      <div className="flashcard-meta">
        <span className="flashcard-source" data-source={activeCard.sourceType}>
          {CARD_LABELS[activeCard.sourceType]}
        </span>
        {retry && <span>Retry</span>}
        {activeCard.weak && <span className="flashcard-weak-pill">Weak topic</span>}
        <span className="flashcard-counter">{Math.min(cursor + 1, deck.length)} / {deck.length}</span>
        <TimeLink videoId={activeCard.videoId || videoId} start={activeCard.start} onJump={onJump} />
      </div>

      <div className="flashcard-front">
        <p><FormattedText text={activeCard.front} /></p>
        {(activeCard.chapter || activeCard.topic) && <small className="flashcard-context">
          {[activeCard.chapter, activeCard.topic].filter(Boolean).join(' · ')}
        </small>}
      </div>

      {multipleChoice && <ol className="flashcard-options" type="A">
        {(activeCard.options ?? []).map((option, index) => <li key={index}>
          <button type="button" aria-pressed={selectedOption === index}
            disabled={answerVisible} onClick={() => setChoice({id: activeCard.id, index})}>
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
          <p><FormattedText text={activeCard.back} /></p>
          {activeCard.explanation && <p className="flashcard-explanation"><FormattedText text={activeCard.explanation} /></p>}
          {!revealed?.forgot && multipleChoice && <p>{incorrectChoice ? 'Your choice was incorrect.' : 'You chose correctly.'}</p>}
          {activeCard.yourAnswer && <p className="flashcard-missed">
            Your choice in the original quiz <span><FormattedText text={activeCard.yourAnswer} /></span>
          </p>}
          {activeCard.hint && activeCard.sourceType === 'term' && <p className="flashcard-hint">
            Example: <FormattedText text={activeCard.hint} />
          </p>}
        </div>
        {activeCard.frame && <figure className="flashcard-reference">
          <img src={activeCard.frame.image} alt="Saved lecture frame for this explanation" />
          <figcaption>Lecture screenshot <TimeLink videoId={activeCard.videoId || videoId}
            start={activeCard.frame.start} onJump={onJump} /></figcaption>
        </figure>}
        {canRate ? <div className="flashcard-ratings" role="group" aria-label="Rate recall difficulty">
          {(retryOnly ? RATINGS.slice(0, 1) : RATINGS).map(rating => <button key={rating.id} type="button" className={retryOnly ? 'primary' : rating.tone}
            disabled={pending} onClick={() => handleRate(rating.id)}>
            <span>{rating.label}</span>
            <small>{rating.id === 'again' ? 'Retry today' : formatIntervalLabel(activeCard.state, rating.id)}</small>
          </button>)}
        </div> : <p>{count >= DAILY_LIMIT ? "Daily limit reached." : "Reviewed today."} {deck.length > 1 && <button onClick={advance}>Next card</button>}</p>}
      </div> : <form className="flashcard-recall" onSubmit={event => {
        event.preventDefault();
        revealAnswer();
      }}>
        {!multipleChoice && <label className="flashcard-draft">
          Your answer
          <textarea rows={3} value={response} placeholder="Write what you remember…"
            onChange={event => setDraft({id: activeCard.id, text: event.target.value})}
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
          {filter === 'all' && deck.length > 1 &&
            <button type="button" disabled={pending} onClick={advance}>Next card</button>}
        </div>
      </form>}
      {retry && filter === 'due' && <button type="button" disabled={pending} onClick={deferRetry}>Review tomorrow</button>}
    </div> : <div className="flashcards-caught-up">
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
