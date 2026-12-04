import {useLayoutEffect, useRef} from 'react';
import type {FormEvent} from 'react';
import type {InterviewQuestion, QuizQuestion as Question, QuizResult} from '../../domain/lecture.ts';
import type {TimeLinkProps} from '../notes/note-content.tsx';
import {TimeLink} from '../notes/note-content.tsx';
import {getQuizProgress} from '../../domain/practice.ts';

function ReviewLink({videoId, start, onJump}: TimeLinkProps) {
  return <p className="practice-review">Review at <TimeLink videoId={videoId} start={start} onJump={onJump} /></p>;
}

interface PracticeLinks {
  videoId: string;
  onJump?: TimeLinkProps['onJump'];
}

export function InterviewQuestions({questions, videoId, onJump}: PracticeLinks & {questions: InterviewQuestion[]}) {
  return <div className="interview-list">
    {questions.map(({question, answer, start}, index) => <details className="interview-question" key={question + index}>
      <summary>{question}</summary>
      <div className="interview-answer">
        <strong>Sample answer</strong><p>{answer}</p><ReviewLink videoId={videoId} start={start} onJump={onJump} />
      </div>
    </details>)}
  </div>;
}

type QuizAnswer = number | null | undefined;

function QuizQuestion({item, index, answer, graded, onSelect, videoId, onJump}: PracticeLinks & {
  item: Question;
  index: number;
  answer: QuizAnswer;
  graded: boolean;
  onSelect: (index: number, option: number) => void;
}) {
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

export function Quiz({result, videoId, onSaveQuiz, onJump}: PracticeLinks & {
  result: QuizResult;
  onSaveQuiz: (answers: QuizAnswer[], graded: boolean, questions: Question[]) => void | Promise<unknown>;
}) {
  const {questions, answers = [], graded = false} = result;
  const form = useRef<HTMLFormElement>(null);
  const focusNext = useRef(false);
  const {answered, score, percent} = getQuizProgress(questions, answers);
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
