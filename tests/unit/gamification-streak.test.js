import test from 'node:test';
import assert from 'node:assert/strict';
import {
  award,
  currentStreak,
  emptyDay,
  emptyProgress,
  goalProgress,
  isGoalMet,
} from '../../src/extension/backend/domain/gamification/index.ts';

const day = (d, h = 12) => new Date(2026, 11, d, h);
const reviewed = {intervalDays: 1, reps: 1, lastReviewedAt: 1};
let uid = 0;
/** n reviews on day d of cards the learner has seen before. */
function review(s, d, n) {
  const outcomes = [];
  for (let i = 0; i < n; i++) {
    const r = award(s, {type: 'card', cardId: 'c' + uid++, rating: 'good', previous: reviewed}, day(d));
    s = r.state;
    outcomes.push(...r.outcomes);
  }
  return {state: s, outcomes};
}
/** A learner who already has cards, with a streak of `current` days ending on `lastDay`. */
function learner(current, lastDay, freezes = 0) {
  const s = emptyProgress();
  return {
    ...s,
    counters: {...s.counters, cards: 50},
    streak: {current, best: current, lastGoalDay: `2026-12-${String(lastDay).padStart(2, '0')}`, freezes, broken: null},
  };
}
const find = (outcomes, kind) => outcomes.find(o => o.kind === kind);

test('daily goal: 10 reviews, all due cleared, or a quiz', () => {
  const counters = {...emptyProgress().counters, cards: 5};
  const log = patch => ({...emptyDay('2026-12-01'), ...patch});
  assert.equal(isGoalMet(log({reviews: 9}), counters), false);
  assert.equal(isGoalMet(log({reviews: 10}), counters), true);
  assert.equal(isGoalMet(log({reviews: 4, dueAtStart: 4}), counters), true, 'cleared everything due');
  assert.equal(isGoalMet(log({reviews: 3, dueAtStart: 4}), counters), false);
  assert.equal(isGoalMet(log({quizzes: 1}), counters), true);
  assert.equal(
    isGoalMet(log({milestones: 3, notes: 20}), counters),
    false,
    'watching is not the goal once cards exist',
  );
  assert.equal(isGoalMet(log({milestones: 1}), {...counters, cards: 0}), true, 'onboarding: no cards yet');
  assert.equal(isGoalMet(log({}), {...counters, cards: 0}), false, 'onboarding still needs some study');
  assert.deepEqual(goalProgress(log({reviews: 3, dueAtStart: 6})), {met: false, reviews: 3, target: 6, remaining: 3});
  assert.deepEqual(goalProgress(log({reviews: 12})), {met: false, reviews: 12, target: 10, remaining: 0});
});

test('the goal is met once a day and grows the streak by one', () => {
  let r = review(learner(4, 1), 2, 9);
  assert.equal(r.state.streak.current, 4, 'not yet');
  assert.equal(find(r.outcomes, 'goal-met'), undefined);
  r = review(r.state, 2, 1);
  assert.deepEqual(
    r.outcomes.filter(o => o.kind.startsWith('goal') || o.kind.startsWith('streak')),
    [{kind: 'goal-met'}, {kind: 'streak-up', current: 5}],
  );
  r = review(r.state, 2, 15);
  assert.equal(find(r.outcomes, 'goal-met'), undefined, 'only once per day');
  assert.equal(r.state.streak.current, 5);
});

test('watching after the first card does not keep the streak', () => {
  let s = learner(4, 1);
  s = award(s, {type: 'milestone', videoId: 'v', milestone: 100}, day(2)).state;
  s = award(s, {type: 'notes', videoId: 'v', language: 'hindi', sectionId: 0}, day(2)).state;
  assert.equal(s.today.goalMet, false);
  assert.equal(currentStreak(s, day(2)), 4, 'still alive today: the goal can be met until midnight');
  assert.equal(currentStreak(s, day(3)), 0, 'gone once the day passed');
});

test('a freeze is earned every 7th day, capped at 2', () => {
  let r = review(learner(6, 1), 2, 10);
  assert.equal(r.state.streak.current, 7);
  assert.deepEqual(find(r.outcomes, 'freeze-earned'), {kind: 'freeze-earned', freezes: 1});
  r = review({...r.state, streak: {...r.state.streak, current: 13, lastGoalDay: '2026-12-02', freezes: 2}}, 3, 10);
  assert.equal(r.state.streak.current, 14);
  assert.equal(r.state.streak.freezes, 2, 'cap');
  assert.equal(find(r.outcomes, 'freeze-earned'), undefined);
});

test('freezes cover missed days, one each', () => {
  let r = review(learner(10, 1, 1), 3, 10);
  assert.equal(r.state.streak.current, 11, 'one missed day, one freeze');
  assert.equal(r.state.streak.freezes, 0);
  assert.deepEqual(find(r.outcomes, 'streak-saved'), {kind: 'streak-saved', freezesUsed: 1});
  assert.equal(r.state.counters.freezeSaves, 1);
  assert.ok(r.outcomes.some(o => o.kind === 'achievement' && o.id === 'saved-by-freeze'));

  r = review(learner(10, 1, 2), 4, 10);
  assert.equal(r.state.streak.current, 11, 'two missed days, two freezes');
  assert.equal(r.state.streak.freezes, 0);

  r = review(learner(10, 1, 1), 4, 10);
  assert.equal(r.state.streak.current, 1, 'two missed days, one freeze: broken');
  assert.equal(r.state.streak.freezes, 1, 'a freeze is not spent on a streak it cannot save');
  assert.deepEqual(find(r.outcomes, 'streak-broken'), {kind: 'streak-broken', lost: 10});
  assert.equal(r.state.streak.best, 10);
});

test('a broken streak can be repaired with 20 reviews on the day it is found or the next', () => {
  let r = review(learner(14, 1), 4, 10);
  assert.deepEqual(r.state.streak.broken, {value: 14, day: '2026-12-04'});
  r = review(r.state, 4, 10);
  assert.deepEqual(find(r.outcomes, 'streak-repaired'), {kind: 'streak-repaired', current: 15});
  assert.equal(r.state.streak.current, 15);
  assert.equal(r.state.streak.broken, null);
  assert.equal(r.state.streak.freezes, 0, 'a repair restores days, not freezes (no break-and-repair farming)');
  assert.equal(r.state.counters.repairs, 1);
  assert.ok(r.outcomes.some(o => o.kind === 'achievement' && o.id === 'comeback'));

  r = review(learner(14, 1), 4, 10);
  r = review(r.state, 5, 20);
  assert.equal(r.state.streak.current, 16, 'next day: 14 restored + 2 new days');

  r = review(learner(14, 1), 4, 10);
  r = review(r.state, 6, 20);
  assert.equal(r.state.streak.current, 1, 'window closed');
  assert.equal(r.state.streak.broken, null, 'expired offer is dropped');
});

test('short streaks are not offered a repair', () => {
  const r = review(learner(2, 1), 4, 25);
  assert.equal(r.state.streak.current, 1);
  assert.equal(r.state.streak.broken, null);
  assert.deepEqual(find(r.outcomes, 'streak-broken'), {kind: 'streak-broken', lost: 2});
});

test('a first goal ever starts at 1 with no break reported', () => {
  const r = review(learner(0, 1), 9, 10);
  assert.equal(r.state.streak.current, 1);
  assert.equal(find(r.outcomes, 'streak-broken'), undefined);
  const fresh = award(
    emptyProgress(),
    {type: 'quiz', videoId: 'v', language: 'hindi', key: 'k', correct: 1, total: 1},
    day(1),
  );
  assert.equal(fresh.state.streak.current, 1);
  assert.equal(find(fresh.outcomes, 'streak-broken'), undefined);
});
