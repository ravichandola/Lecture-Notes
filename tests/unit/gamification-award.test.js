import test from 'node:test';
import assert from 'node:assert/strict';
import {
  award,
  currentStreak,
  dayKey,
  emptyProgress,
  quizKey,
} from '../../src/extension/backend/domain/gamification/index.ts';

const day = (d, h = 12) => new Date(2026, 11, d, h);
const kinds = r => r.outcomes.map(o => o.kind);
const card = (cardId, rating, previous = null) => ({type: 'card', cardId, rating, previous});
// A card already sitting in box n (intervals 1, 2, 4, 8, 16 days).
const inBox = n => ({intervalDays: [0, 1, 2, 4, 8, 16][n], reps: n, lastReviewedAt: n ? 1 : 0});
const run = (events, at = day(1), s = emptyProgress()) => {
  for (const e of events) s = award(s, e, at).state;
  return s;
};

test('XP favours recall over watching and generating notes', () => {
  const s = emptyProgress();
  const xp = e => award(s, e, day(1)).state.xp;
  assert.equal(xp({type: 'milestone', videoId: 'v', milestone: 25}), 5);
  assert.equal(xp({type: 'milestone', videoId: 'v', milestone: 100}), 20);
  assert.equal(xp({type: 'notes', videoId: 'v', language: 'hindi', sectionId: 0}), 2);
  assert.equal(xp({type: 'quiz', videoId: 'v', language: 'hindi', key: 'k', correct: 3, total: 6}), 25);
  assert.equal(xp({type: 'quiz', videoId: 'v', language: 'hindi', key: 'k', correct: 0, total: 0}), 10, 'empty quiz');
  assert.deepEqual(
    ['again', 'hard', 'good', 'easy'].map(r => xp(card('c', r))),
    [1, 3, 5, 5],
  );
  assert.equal(xp({type: 'weak-resolved', videoId: 'v', language: 'hindi', topicKey: 't', missedAt: 1}), 20);
});

test('mastery comes only from successful recall, scaled by the box the card lands in', () => {
  const s = emptyProgress();
  const mastery = e => award(s, e, day(1)).state.mastery;
  assert.equal(mastery(card('c', 'good')), 1, 'new → box 1');
  assert.equal(mastery(card('c', 'easy')), 2, 'new → box 2');
  assert.deepEqual(
    [1, 2, 3, 4].map(b => mastery(card('c', 'good', inBox(b)))),
    [2, 4, 6, 10],
  );
  assert.equal(mastery(card('c', 'good', inBox(5))), 10, 'holding a 16-day memory keeps earning');
  assert.equal(mastery(card('c', 'hard', inBox(3))), 0);
  assert.equal(mastery(card('c', 'again', inBox(4))), 0);
  assert.equal(mastery({type: 'quiz', videoId: 'v', language: 'hindi', key: 'k', correct: 4, total: 5}), 12);
  assert.equal(
    mastery({type: 'quiz', videoId: 'v', language: 'hindi', key: 'k', correct: 9, total: 5}),
    15,
    'correct is clamped',
  );
  assert.equal(mastery({type: 'weak-resolved', videoId: 'v', language: 'hindi', topicKey: 't', missedAt: 1}), 15);
  assert.equal(mastery({type: 'milestone', videoId: 'v', milestone: 100}), 0, 'watching earns no mastery');
  assert.equal(mastery({type: 'notes', videoId: 'v', language: 'hindi', sectionId: 0}), 0);
});

test('each action earns once: replays, re-grades and same-day retries do not farm', () => {
  let s = emptyProgress();
  const notes = {type: 'notes', videoId: 'v', language: 'hindi', sectionId: 60};
  s = award(s, notes, day(1)).state;
  const again = award(s, notes, day(1));
  assert.equal(again.state, s, 'unchanged state object when deduped');
  assert.deepEqual(again.outcomes, []);
  assert.equal(award(s, {...notes, language: 'english'}, day(1)).state.xp, s.xp + 2, 'another language is new work');

  const quiz = {type: 'quiz', videoId: 'v', language: 'hindi', key: 'k', correct: 3, total: 6};
  s = award(s, quiz, day(1)).state;
  assert.equal(award(s, {...quiz, correct: 6}, day(1)).state, s, 're-grading the same quiz');

  s = award(s, card('c1', 'again'), day(1)).state;
  assert.equal(award(s, card('c1', 'good', inBox(1)), day(1)).state, s, 'retry after Again earns nothing more today');
  assert.ok(award(s, card('c1', 'good', inBox(1)), day(2)).state.mastery > s.mastery, 'next day the card counts again');

  const weak = {type: 'weak-resolved', videoId: 'v', language: 'hindi', topicKey: 't', missedAt: 1};
  s = award(s, weak, day(1)).state;
  assert.equal(award(s, weak, day(2)).state, s, 'same miss resolved twice');
  assert.equal(
    award(s, {...weak, missedAt: 2}, day(2)).state.counters.weakResolved,
    2,
    'a new miss can be resolved again',
  );
});

test('card XP is capped per day; reviews, mastery and counters still count', () => {
  let s = emptyProgress();
  for (let i = 0; i < 40; i++) s = award(s, card('c' + i, 'good'), day(1)).state;
  assert.equal(s.xp, 150, 'daily cap');
  assert.equal(s.mastery, 40, 'mastery is not capped');
  assert.equal(s.counters.cards, 40);
  assert.equal(s.today.reviews, 40);
  assert.equal(s.today.cardXp, 150);
  s = award(s, card('c0', 'good', inBox(1)), day(2)).state;
  assert.equal(s.xp, 155, 'cap resets the next day');
});

test('day log counts the day and rolls into the bounded history', () => {
  let s = run([
    card('a', 'good'),
    card('b', 'again', inBox(2)),
    card('c', 'easy', inBox(1)),
    {type: 'quiz', videoId: 'v', language: 'hindi', key: 'k', correct: 1, total: 2},
    {type: 'milestone', videoId: 'v', milestone: 50},
    {type: 'notes', videoId: 'v', language: 'hindi', sectionId: 0},
  ]);
  assert.deepEqual(
    {...s.today, cardXp: undefined},
    {
      day: '2026-12-01',
      cardXp: undefined,
      reviews: 3,
      newCards: 1,
      recalls: 2,
      quizzes: 1,
      milestones: 1,
      notes: 1,
      weakResolved: 0,
      masteryGained: 1 + 4 + 3,
      dueAtStart: 0,
      knownCards: 0,
      goalMet: true,
    },
    'the quiz met the goal',
  );
  s = award(s, card('a', 'good', inBox(1)), day(2)).state;
  assert.equal(s.today.day, '2026-12-02');
  assert.deepEqual(s.days, [{day: '2026-12-01', reviews: 3, recalls: 2, masteryGained: 8, goalMet: true}]);
  for (let d = 3; d < 80; d++) s = award(s, card('a', 'good', inBox(1)), new Date(2027, 0, d)).state;
  assert.equal(s.days.length, 60);
});

test('box-5 arrivals are counted once per arrival and unlock Deep memory', () => {
  let r = award(emptyProgress(), card('c', 'good', inBox(4)), day(1));
  assert.equal(r.state.counters.deepCards, 1);
  assert.ok(r.outcomes.some(o => o.kind === 'achievement' && o.id === 'deep-memory'));
  r = award(r.state, card('c', 'good', inBox(5)), day(2));
  assert.equal(r.state.counters.deepCards, 1, 'staying in box 5 is not a new arrival');
});

test('a v1 flashcard event from an older page counts as a Good review of a new card', () => {
  const r = award(emptyProgress(), {type: 'flashcard', cardId: 'x'}, day(1));
  assert.equal(r.state.xp, 5);
  assert.equal(r.state.mastery, 1);
  assert.equal(r.state.today.newCards, 1);
  assert.equal(award(r.state, card('x', 'easy'), day(1)).state, r.state, 'same dedupe key as a v2 card event');
});

test('outcomes report xp, mastery, streak, level, rank and achievements once', () => {
  let r = award(emptyProgress(), {type: 'milestone', videoId: 'a', milestone: 100}, day(1));
  assert.deepEqual(kinds(r), ['xp', 'goal-met', 'streak-up', 'achievement'], 'no cards yet: watching meets the goal');
  r = award(r.state, {type: 'milestone', videoId: 'b', milestone: 100}, day(1));
  assert.deepEqual(kinds(r), ['xp'], 'no second first-finish, no second streak-up today');
  r = award(r.state, {type: 'quiz', videoId: 'a', language: 'english', key: 'q', correct: 5, total: 5}, day(2));
  assert.deepEqual(
    r.outcomes.filter(o => o.kind !== 'achievement'),
    [
      {kind: 'xp', amount: 40},
      {kind: 'mastery', amount: 15},
      {kind: 'goal-met'},
      {kind: 'streak-up', current: 2},
      {kind: 'level-up', level: 2},
    ],
  );
  assert.ok(r.outcomes.some(o => o.kind === 'achievement' && o.id === 'quiz-ace'));
  assert.equal(
    award(
      emptyProgress(),
      {type: 'quiz', videoId: 'a', language: 'english', key: 'q', correct: 3, total: 3},
      day(2),
    ).outcomes.some(o => o.id === 'quiz-ace'),
    false,
    'needs 5+ questions',
  );

  let s = emptyProgress();
  const rankUps = [];
  for (let i = 0; i < 60; i++) {
    const res = award(s, card('c' + i, 'good'), day(3));
    s = res.state;
    rankUps.push(...res.outcomes.filter(o => o.kind === 'rank-up'));
  }
  assert.deepEqual(rankUps, [{kind: 'rank-up', rank: 'r1'}], 'crossing 50 mastery once');
});

test('onboarding streak (no cards yet): consecutive study days grow it, a gap resets it, and it reads 0 once broken', () => {
  let s = emptyProgress();
  for (const [d, expected] of [
    [1, 1],
    [2, 2],
    [2, 2],
    [3, 3],
    [5, 1],
  ]) {
    s = award(s, {type: 'notes', videoId: 'v', language: 'english', sectionId: d * 100 + s.seen.length}, day(d)).state;
    assert.equal(s.streak.current, expected, 'day ' + d);
  }
  assert.equal(s.streak.best, 3);
  assert.equal(currentStreak(s, day(6)), 1);
  assert.equal(currentStreak(s, day(8)), 0);
  assert.equal(dayKey(day(3, 23)), '2026-12-03', 'local calendar day');
});

test('dedupe keys are bounded and quiz keys are stable', () => {
  let s = emptyProgress();
  for (let i = 0; i < 3100; i++)
    s = award(s, {type: 'notes', videoId: 'v', language: 'english', sectionId: i}, day(1)).state;
  assert.equal(s.seen.length, 3000);
  assert.equal(quizKey([{question: 'a'}, {question: 'b'}]), quizKey([{question: 'a'}, {question: 'b'}]));
  assert.notEqual(quizKey([{question: 'a'}]), quizKey([{question: 'b'}]));
});
