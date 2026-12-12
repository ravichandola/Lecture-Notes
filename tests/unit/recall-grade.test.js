import test from 'node:test';
import assert from 'node:assert/strict';
import {
  answersToGrade,
  applyGrades,
  buildScorecard,
  contentSignature,
  normalizeRecallGrade,
  normalizeRecallGrades,
  normalizeReviewQuestions,
  ratingForGrade,
  verdictForRating,
} from '../../src/extension/backend/domain/recall-grade.ts';

const outcome = (key, verdict, extra = {}) => ({
  key,
  question: 'Q ' + key,
  reference: 'Ref ' + key,
  verdict,
  source: 'self',
  answer: 'A ' + key,
  ...extra,
});

test('a grade keeps its score inside its verdict band and drops unknown verdicts', () => {
  assert.deepEqual(normalizeRecallGrade({verdict: 'correct', score: 40, feedback: ' Nice  work ', missing: ''}), {
    verdict: 'correct',
    score: 75,
    feedback: 'Nice work',
    missing: '',
  });
  assert.equal(normalizeRecallGrade({verdict: 'incorrect', score: 'x'}).score, 10);
  assert.equal(normalizeRecallGrade({verdict: 'maybe', score: 50}), null);
  assert.equal(normalizeRecallGrade(null), null);
});

test('a batch of grades keeps only requested ids, once each', () => {
  const items = [{id: 0}, {id: 1}];
  const grades = normalizeRecallGrades(
    {
      results: [
        {id: 0, verdict: 'correct', score: 90, feedback: 'a', missing: ''},
        {id: 0, verdict: 'incorrect', score: 0, feedback: 'dupe', missing: ''},
        {id: 7, verdict: 'correct', score: 90, feedback: 'not asked', missing: ''},
        {id: 1, verdict: 'nope'},
      ],
    },
    items,
  );
  assert.deepEqual([...grades.keys()], [0]);
  assert.equal(grades.get(0).feedback, 'a');
  assert.equal(normalizeRecallGrades({}, items).size, 0);
});

test('the score follows the key points the answer covers, not the model’s impression', () => {
  const grade = (covered, verdict, extra = {}) =>
    normalizeRecallGrade({
      keyPoints: ['one', 'two', 'three', 'four'].slice(0, covered.length),
      covered,
      verdict,
      score: 99,
      feedback: '',
      missing: '',
      ...extra,
    });
  assert.deepEqual(
    [grade([true, true], 'partial').verdict, grade([true, true], 'partial').score],
    ['partial', 74],
    'the model may lower a full match (something stated was wrong)',
  );
  assert.deepEqual([grade([true, true], 'correct').verdict, grade([true, true], 'correct').score], ['correct', 100]);
  assert.deepEqual(
    [grade([true, false, false, false], 'correct').verdict, grade([true, false, false, false], 'correct').score],
    ['partial', 35],
    'calling one point of four correct is overruled',
  );
  assert.deepEqual(
    [grade([false, false], 'correct').verdict, grade([false, false], 'correct').score],
    ['incorrect', 0],
  );
  assert.equal(grade([true, false], 'partial').score, 50);
  // Mismatched lists fall back to the verdict bands.
  assert.equal(normalizeRecallGrade({keyPoints: ['a', 'b'], covered: [true], verdict: 'correct', score: 80}).score, 80);
});

test('typed answers are scored by index: every unrated attempt, and the first attempt of self-rated cards', () => {
  const list = answersToGrade([
    outcome('a', 'incorrect'),
    outcome('a', 'correct'),
    outcome('b', 'correct', {source: 'choice'}),
    outcome('c', 'incorrect', {forgot: true, answer: undefined}),
    outcome('c', 'partial', {unscored: true}),
    outcome('d', 'partial'),
  ]);
  assert.deepEqual(
    list.map(entry => entry.index),
    [0, 4, 5],
  );
  assert.deepEqual(list[0].item, {question: 'Q a', reference: 'Ref a', answer: 'A a'});
});

test('AI grades apply by index, and the scorecard counts each card once', () => {
  const outcomes = [
    outcome('a', 'correct'),
    outcome('b', 'incorrect', {source: 'choice'}),
    outcome('b', 'correct', {source: 'choice'}),
    outcome('c', 'correct'),
  ];
  const graded = applyGrades(
    outcomes,
    new Map([
      [0, {verdict: 'partial', score: 60, feedback: 'close', missing: 'the why'}],
      [3, {verdict: 'correct', score: 100, feedback: 'great', missing: ''}],
    ]),
  );
  assert.equal(graded[0].source, 'ai');
  assert.equal(graded[0].verdict, 'partial');
  const card = buildScorecard(graded);
  assert.equal(card.total, 3);
  assert.deepEqual([card.correct, card.partial, card.incorrect, card.unscored], [1, 1, 1, 0]);
  assert.equal(card.accuracy, 50);
  assert.equal(card.averageScore, 80);
  assert.equal(card.items.find(item => item.key === 'b').recovered, true);
  assert.equal(buildScorecard([]).accuracy, 0);
});

test('answers the AI never scored stay out of the counts and accuracy', () => {
  const card = buildScorecard([outcome('a', 'correct', {source: 'choice'}), outcome('b', 'partial', {unscored: true})]);
  assert.deepEqual([card.total, card.correct, card.unscored, card.accuracy], [2, 1, 1, 100]);
  assert.equal(ratingForGrade({verdict: 'incorrect'}), 'again');
  assert.equal(ratingForGrade({verdict: 'partial'}), 'hard');
  assert.equal(ratingForGrade({verdict: 'correct'}), 'good');
});

test('self ratings stand for verdicts when no AI scored the session', () => {
  assert.equal(verdictForRating('again'), 'incorrect');
  assert.equal(verdictForRating('hard'), 'partial');
  assert.equal(verdictForRating('good'), 'correct');
  assert.equal(verdictForRating('easy'), 'correct');
});

test('AI-written questions that give the answer away or are empty are dropped', () => {
  const sources = [
    {
      id: 0,
      kind: 'term',
      topic: 'Decoding',
      chapter: '',
      current: 'What does “Autoregressive” mean?',
      answer: 'Predicting each token from the previous ones',
    },
    {
      id: 1,
      kind: 'concept',
      topic: 'Caching',
      chapter: '',
      current: 'x',
      answer: 'Stores keys and values to reuse them',
    },
    {id: 2, kind: 'concept', topic: 'Y', chapter: '', current: 'y', answer: 'z'},
  ];
  const map = normalizeReviewQuestions(
    {
      questions: [
        {id: 0, question: '1. Why does autoregressive decoding generate text one token at a time?'},
        {id: 1, question: 'Why does it help that the cache stores keys and values to reuse them?'},
        {id: 2, question: 'short'},
        {id: 9, question: 'Unknown card question here?'},
      ],
    },
    sources,
  );
  assert.deepEqual([...map.keys()], [0]);
  assert.equal(map.get(0), 'Why does autoregressive decoding generate text one token at a time?');
});

test('the content signature changes when the notes change', () => {
  assert.equal(contentSignature('a', 'b'), contentSignature('a', 'b'));
  assert.notEqual(contentSignature('a', 'b'), contentSignature('a', 'c'));
  assert.notEqual(contentSignature('ab', ''), contentSignature('a', 'b'));
});
