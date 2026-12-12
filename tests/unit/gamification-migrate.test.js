import test from 'node:test';
import assert from 'node:assert/strict';
import {
  award,
  emptyProgress,
  migrateV1,
  normalizeProgress,
  storedVersion,
} from '../../src/extension/backend/domain/gamification/index.ts';

const v1 = {
  version: 1,
  xp: 430,
  lastDay: '2026-12-07',
  streak: 6,
  best: 9,
  counters: {lectures: 3, notes: 120, quizzes: 4, cards: 88},
  cardsToday: {day: '2026-12-07', xp: 24},
  achievements: {'first-finish': 111, 'notes-50': 222, bogus: 3},
  seen: ['m:v:25', 'c:card:2026-12-07', 7],
};

test('v1 progress migrates without losing XP, streak, counters, achievements or dedupe keys', () => {
  const s = migrateV1(v1);
  assert.equal(s.version, 2);
  assert.equal(s.xp, 430);
  assert.equal(s.mastery, 0);
  assert.equal(s.backfilled, false, 'mastery backfill runs later, from the review load');
  assert.deepEqual(s.streak, {current: 6, best: 9, lastGoalDay: '2026-12-07', freezes: 0, broken: null});
  assert.deepEqual(
    {lectures: s.counters.lectures, notes: s.counters.notes, quizzes: s.counters.quizzes, cards: s.counters.cards},
    {lectures: 3, notes: 120, quizzes: 4, cards: 88},
  );
  assert.equal(s.counters.recalls, 0);
  assert.deepEqual(s.achievements, {'first-finish': 111, 'notes-50': 222});
  assert.deepEqual(s.seen, ['m:v:25', 'c:card:2026-12-07']);
  assert.equal(s.today.day, '2026-12-07');
  assert.equal(s.today.cardXp, 24);
});

test('migrated state keeps working: grandfathered streak continues and old dedupe keys still block', () => {
  const s = migrateV1(v1);
  const at = new Date(2026, 11, 8, 9);
  const oneCard = award(s, {type: 'card', cardId: 'other', rating: 'good', previous: null}, at);
  assert.equal(oneCard.state.streak.current, 6, 'one review is not the goal for a learner who has cards');
  const quiz = award(
    oneCard.state,
    {type: 'quiz', videoId: 'v', language: 'hindi', key: 'k', correct: 2, total: 4},
    at,
  );
  assert.equal(quiz.state.streak.current, 7, 'yesterday counted as a met goal');
  assert.equal(award(s, {type: 'flashcard', cardId: 'card'}, new Date(2026, 11, 7, 20)).state, s);
});

test('junk and other versions decode to safe defaults', () => {
  assert.deepEqual(migrateV1(null), emptyProgress());
  assert.deepEqual(migrateV1({version: 2, xp: 9}), emptyProgress());
  assert.deepEqual(normalizeProgress(null), emptyProgress());
  assert.deepEqual(normalizeProgress(v1), emptyProgress(), 'v1 is not read as v2');
  assert.deepEqual(normalizeProgress({version: 3, xp: 1}), emptyProgress());
  const s = normalizeProgress({
    version: 2,
    xp: -5,
    mastery: 'lots',
    streak: {current: 4, lastGoalDay: 'yesterday', freezes: 9, broken: {value: 3, day: 'nope'}},
    counters: {cards: 2, bogus: 1},
    today: {day: '2026-12-01', reviews: 'x', goalMet: 'yes'},
    quests: {
      day: '2026-12-01',
      items: [
        {id: 'recall', kind: 'review-due', target: 0, progress: 2},
        {id: 'x', kind: 'quiz'},
      ],
    },
    days: [{day: '2026-11-30', reviews: 4}, {day: 'bad'}],
    achievements: {'quiz-ace': 1, bogus: 2},
    seen: [1, 'a'],
  });
  assert.equal(s.xp, 0);
  assert.equal(s.mastery, 0);
  assert.deepEqual(s.streak, {current: 4, best: 0, lastGoalDay: null, freezes: 2, broken: null});
  assert.equal(s.counters.cards, 2);
  assert.equal('bogus' in s.counters, false);
  assert.equal(s.today.reviews, 0);
  assert.equal(s.today.goalMet, false);
  assert.deepEqual(s.quests.items, [{id: 'recall', kind: 'review-due', target: 1, progress: 2, doneAt: null}]);
  assert.deepEqual(s.days, [{day: '2026-11-30', reviews: 4, recalls: 0, masteryGained: 0, goalMet: false}]);
  assert.deepEqual(s.achievements, {'quiz-ace': 1});
  assert.deepEqual(s.seen, ['a']);
});

test('a v2 state round-trips through storage decoding', () => {
  let s = emptyProgress();
  s = award(
    s,
    {type: 'card', cardId: 'c', rating: 'good', previous: {intervalDays: 8, reps: 4, lastReviewedAt: 1}},
    new Date(2026, 11, 1),
  ).state;
  s = award(s, {type: 'milestone', videoId: 'v', milestone: 100}, new Date(2026, 11, 2)).state;
  assert.deepEqual(normalizeProgress(JSON.parse(JSON.stringify(s))), s);
});

test('storedVersion protects newer data', () => {
  assert.equal(storedVersion({version: 3}), 3);
  assert.equal(storedVersion(undefined), 0);
  assert.equal(storedVersion({version: 'x'}), 0);
});
