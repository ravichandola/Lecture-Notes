import {useEffect, useMemo, useState} from 'react';
import {FormattedText, TimeLink} from './notes.jsx';
import {formatIntervalLabel, isCardDue} from './revision.js';

const RATINGS = [
  {id: 'again', label: 'Again', tone: 'danger-ghost'},
  {id: 'hard', label: 'Hard', tone: ''},
  {id: 'good', label: 'Good', tone: 'primary'},
  {id: 'easy', label: 'Easy', tone: ''},
];

export function FlashcardsDeck({
  cards = [],
  weakTopics = [],
  videoId,
  onReview,
  onResolveWeak,
  onExportAnki,
  onJump,
}) {
  const [filter, setFilter] = useState('due');
  const [revealed, setRevealed] = useState(false);
  const [cursor, setCursor] = useState(0);

  const dueCards = useMemo(() => cards.filter(card => isCardDue(card)), [cards]);
  const weakCards = useMemo(() => cards.filter(card => card.weak), [cards]);

  const deck = filter === 'due' ? dueCards : filter === 'weak' ? weakCards : cards;
  const activeCard = deck[cursor] ?? deck[0];

  useEffect(() => {
    setRevealed(false);
    if (cursor >= deck.length) setCursor(0);
  }, [deck.length, cursor, activeCard?.id]);

  function selectFilter(next) {
    setFilter(next);
    setCursor(0);
    setRevealed(false);
  }

  function handleRate(rating) {
    if (!activeCard) return;
    setRevealed(false);
    onReview?.(activeCard, rating);
    if (filter !== 'due' && deck.length > 1) {
      setCursor(prev => (prev + 1) % deck.length);
    }
  }

  if (!cards.length && !weakTopics.length) {
    return <div className="flashcards-empty">
      <p>Flashcards build automatically from note <strong>terms</strong> and <strong>wrong quiz answers</strong>.</p>
    </div>;
  }

  return <div className="flashcards-workspace">
    <div className="flashcards-toolbar">
      <div className="flashcards-filters" role="group" aria-label="Flashcard deck filter">
        <button type="button" className={filter === 'due' ? 'is-active' : undefined}
          onClick={() => selectFilter('due')}>
          Due ({dueCards.length})
        </button>
        {weakCards.length > 0 && <button type="button" className={filter === 'weak' ? 'is-active' : undefined}
          onClick={() => selectFilter('weak')}>
          Weak ({weakCards.length})
        </button>}
        <button type="button" className={filter === 'all' ? 'is-active' : undefined}
          onClick={() => selectFilter('all')}>
          All ({cards.length})
        </button>
      </div>
      <button type="button" className="flashcards-anki-btn" onClick={onExportAnki} disabled={!cards.length}
        title="Download tab-separated deck for Anki import">
        Export Anki (.txt)
      </button>
    </div>

    {activeCard ? <div key={activeCard.id} className="flashcard">
      <div className="flashcard-meta">
        <span className="flashcard-source" data-source={activeCard.sourceType}>
          {activeCard.sourceType === 'quiz-miss' ? 'Quiz review' : 'Term'}
        </span>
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

      {revealed ? <div className="flashcard-back">
        <div className="flashcard-answer">
          <span className="callout-badge">Answer</span>
          <p><FormattedText text={activeCard.back} /></p>
          {activeCard.explanation && <p className="flashcard-explanation"><FormattedText text={activeCard.explanation} /></p>}
          {activeCard.yourAnswer && <p className="flashcard-missed">
            Your quiz choice: <span><FormattedText text={activeCard.yourAnswer} /></span>
          </p>}
          {activeCard.hint && activeCard.sourceType === 'term' && <p className="flashcard-hint">
            Example: <FormattedText text={activeCard.hint} />
          </p>}
        </div>
        <div className="flashcard-ratings" role="group" aria-label="Rate recall difficulty">
          {RATINGS.map(rating => <button key={rating.id} type="button" className={rating.tone}
            onClick={() => handleRate(rating.id)}>
            <span>{rating.label}</span>
            <small>{formatIntervalLabel(activeCard.state, rating.id)}</small>
          </button>)}
        </div>
      </div> : <div className="flashcard-reveal">
        <button type="button" className="primary" onClick={() => setRevealed(true)}>Show answer</button>
        {deck.length > 1 && <button type="button" onClick={() => setCursor(prev => (prev + 1) % deck.length)}>Skip</button>}
      </div>}
    </div> : <div className="flashcards-caught-up">
      <p><strong>All caught up!</strong> No flashcards are due right now.</p>
      {cards.length > 0 && <button type="button" onClick={() => selectFilter('all')}>Practice all {cards.length} cards</button>}
    </div>}

    {weakTopics.length > 0 && <section className="weak-topics" aria-label="Weak topics to review">
      <h4>Weak topics ({weakTopics.length})</h4>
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
                onClick={() => onResolveWeak(item.key)}>Mastered</button>}
            </div>
          </li>;
        })}
      </ul>
    </section>}
  </div>;
}
