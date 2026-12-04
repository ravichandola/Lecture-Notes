import {useLayoutEffect, useRef} from 'react';
import {TimeLink} from './notes.jsx';
import {FlashcardsDeck} from './flashcards.jsx';
import {AskLecture} from './ask.jsx';
import {
  askQuestion, clearChat, exportAnkiDeck, jumpTo, jumpToNoteSection, resolveWeakTopic, reviewFlashcard, saveQuiz,
  startPractice, togglePractice,
} from './panel-store.js';

function ReviewLink({videoId, start, onJump = jumpTo}) {
  return <p className="practice-review">Review at <TimeLink videoId={videoId} start={start} onJump={onJump} /></p>;
}

export function InterviewQuestions({questions, videoId, onJump = jumpTo}) {
  return <div className="interview-list">
    {questions.map(({question, answer, start}, index) => <details className="interview-question" key={question + index}>
      <summary>{question}</summary>
      <div className="interview-answer">
        <strong>Sample answer</strong><p>{answer}</p><ReviewLink videoId={videoId} start={start} onJump={onJump} />
      </div>
    </details>)}
  </div>;
}

function QuizQuestion({item, index, answer, graded, onSelect, videoId, onJump = jumpTo}) {
  const {question, options, correctIndex, explanation, start} = item;
  return <fieldset className="quiz-question" disabled={graded}>
    <legend>{index + 1}. {question}</legend>
    {options.map((option, optionIndex) => {
      const isCorrect = graded && optionIndex === correctIndex;
      const isWrong = graded && optionIndex === answer && answer !== correctIndex;
      return <label key={optionIndex} className="quiz-option"
        data-correct={isCorrect ? '' : undefined}
        data-incorrect={isWrong ? '' : undefined}>
        <input type="radio" name={'quiz-' + index} value={optionIndex} checked={answer === optionIndex}
          required={optionIndex === 0} onChange={() => onSelect(index, optionIndex)} />
        <span>{option}</span>
        {isCorrect && <span className="quiz-option-mark">✓ Correct</span>}
        {isWrong && <span className="quiz-option-mark">✕ Wrong</span>}
      </label>;
    })}
    {graded && <div className="quiz-feedback">
      <strong>
        <span aria-hidden="true">{answer === correctIndex ? '✓ ' : '✕ '}</span>
        {answer === correctIndex ? 'Correct' : 'Correct answer: ' + options[correctIndex]}
      </strong>
      <p>{explanation}</p>
      <ReviewLink videoId={videoId} start={start} onJump={onJump} />
    </div>}
  </fieldset>;
}

export function Quiz({result, videoId, onSaveQuiz = saveQuiz, onJump = jumpTo}) {
  const {questions, answers, graded} = result;
  const form = useRef(null);
  const focusNext = useRef(false);
  const answered = answers.filter(Number.isInteger).length;
  const score = questions.filter(({correctIndex}, index) => correctIndex === answers[index]).length;
  const percent = Math.round(score / questions.length * 100);
  useLayoutEffect(() => {
    if (!focusNext.current) return;
    focusNext.current = false;
    form.current.querySelector(graded ? '.quiz-score' : 'input')?.focus();
  }, [graded]);

  function select(index, option) {
    const next = [...answers];
    next[index] = option;
    onSaveQuiz(next, false, questions);
  }

  function grade(event) {
    event.preventDefault();
    if (graded || answered !== questions.length) return;
    focusNext.current = true;
    onSaveQuiz(answers, true, questions);
  }

  function retake() {
    focusNext.current = true;
    onSaveQuiz(Array(questions.length).fill(undefined), false, questions);
  }

  return <form ref={form} className="quiz" onSubmit={grade}>
    {graded ? <p className="quiz-score" tabIndex={-1}>Score {score}/{questions.length} ({percent}%)</p> :
      <div className="quiz-progress">
        <progress aria-label="Quiz progress" value={answered} max={questions.length} />
        <span>{answered}/{questions.length} answered</span>
      </div>}
    {questions.map((item, index) => <QuizQuestion key={index} {...{item, index, graded, videoId, onJump}}
      answer={answers[index]} onSelect={select} />)}
    {graded ? <button type="button" className="primary quiz-submit" onClick={retake}>Retake quiz</button> :
      <button type="submit" className="primary quiz-submit">Check answers</button>}
  </form>;
}

export function Practice({activity, flashcards, ask, videoId}) {
  const dueCount = flashcards?.dueCount ?? 0;
  const totalCards = flashcards?.cards?.length ?? 0;
  const weakCount = flashcards?.weakTopics?.length ?? 0;
  const chatCount = ask?.turns?.length ?? 0;
  return <section className="practice" aria-label="Practice">
    <div id="practice-actions" className="practice-actions">
      <button type="button" data-practice="ask" aria-expanded={activity?.kind === 'ask'}
        aria-controls="practice-pane" onClick={() => togglePractice('ask')}>
        Ask{chatCount > 0 && <span className="practice-pill muted">{chatCount}</span>}
      </button>
      <button type="button" data-practice="interview" aria-expanded={activity?.kind === 'interview'}
        aria-controls="practice-pane" onClick={() => togglePractice('interview')}>Interview questions</button>
      <button type="button" data-practice="quiz" aria-expanded={activity?.kind === 'quiz'}
        aria-controls="practice-pane" onClick={() => togglePractice('quiz')}>Quiz</button>
      <button type="button" data-practice="flashcards" aria-expanded={activity?.kind === 'flashcards'}
        aria-controls="practice-pane" onClick={() => togglePractice('flashcards')}>
        Flashcards
        {dueCount > 0 ? <span className="practice-pill">{dueCount} due</span> :
          weakCount > 0 ? <span className="practice-pill warn">{weakCount} weak</span> :
          totalCards > 0 ? <span className="practice-pill muted">{totalCards}</span> : null}
      </button>
    </div>
    <div id="practice-pane" className="practice-pane" hidden={!activity}>
      {activity?.kind === 'ask' ? <AskLecture
        ask={ask}
        videoId={videoId}
        onAsk={askQuestion}
        onClear={clearChat}
        onJumpTime={jumpTo}
        onJumpNote={jumpToNoteSection}
      /> : activity?.kind === 'flashcards' ? <FlashcardsDeck
        key={videoId + (flashcards?.cards?.[0]?.language ?? "")} states={flashcards?.states} cards={flashcards?.cards}
        weakTopics={flashcards?.weakTopics}
        videoId={videoId}
        onReview={reviewFlashcard}
        onResolveWeak={resolveWeakTopic}
        onExportAnki={() => exportAnkiDeck(flashcards?.cards)}
        onJump={jumpTo}
      /> : <>
        <p id="practice-status" role="status">{activity?.status}</p>
        {activity?.stale && <p className="practice-stale-banner" role="status">
          Notes were updated — generate a fresh set?
        </p>}
        <div id="practice-content">
          {activity?.result && (activity.kind === 'quiz' ?
            <Quiz result={activity.result} videoId={videoId} /> :
            <InterviewQuestions questions={activity.result.questions} videoId={videoId} />)}
        </div>
        <button id="generate-practice" type="button" hidden={!activity?.canGenerate} onClick={startPractice}>
          {activity?.generateLabel}
        </button>
      </>}
    </div>
  </section>;
}
