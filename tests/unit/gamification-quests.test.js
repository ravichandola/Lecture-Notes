import test from 'node:test';
import assert from 'node:assert/strict';
import {
  award,
  backfillMastery,
  emptyProgress,
  emptyReviewLoad,
  isGoalMet,
  needsPlanning,
  planDay,
  planQuests,
  summarizeRevisions,
} from '../../src/extension/backend/domain/gamification/index.ts';

const day = (d, h = 12) => new Date(2026, 11, d, h);
const load = patch => ({...emptyReviewLoad(), ...patch});
const kinds = quests => quests.map(q => `${q.id}:${q.kind}:${q.target}`);
const seen = {intervalDays: 1, reps: 1, lastReviewedAt: 1};
const card = (id, previous = seen, rating = 'good') => ({type: 'card', cardId: id, rating, previous});
const quiz = (key, correct, total) => ({type: 'quiz', videoId: 'v', language: 'hindi', key, correct, total});
const weak = key => ({type: 'weak-resolved', videoId: 'v', language: 'hindi', topicKey: key, missedAt: 1});

test('quests are planned from the real review load', () => {
  assert.deepEqual(kinds(planQuests(load({dueCards: 7, reviewedCards: 40, openWeakTopics: 2, lectures: 3}))), [
    'recall:review-due:7',
    'fix:resolve-weak:1',
    'learn:new-cards:5',
  ]);
  assert.deepEqual(kinds(planQuests(load({dueCards: 90, reviewedCards: 200}))), [
    'recall:review-due:30',
    'fix:quiz:1',
    'learn:new-cards:5',
  ]);
  assert.deepEqual(kinds(planQuests(load({dueCards: 2, reviewedCards: 40}))), [
    'recall:review-any:10',
    'fix:quiz:1',
    'learn:new-cards:5',
  ]);
  assert.deepEqual(kinds(planQuests(load({lectures: 1}))), ['recall:watch:1', 'fix:quiz:1', 'learn:new-cards:5']);
  assert.deepEqual(kinds(planQuests(load({}))), ['recall:watch:1', 'fix:quiz:1', 'learn:notes:5'], 'brand-new learner');
});

test('a day is planned once; its targets do not move', () => {
  const s = planDay(emptyProgress(), load({dueCards: 6, reviewedCards: 20}), day(1));
  assert.equal(s.quests.day, '2026-12-01');
  assert.equal(s.today.dueAtStart, 6);
  assert.equal(s.today.knownCards, 20);
  assert.equal(planDay(s, load({dueCards: 50, reviewedCards: 80}), day(1, 18)), s, 'same object later that day');
  assert.equal(needsPlanning(s, day(1, 18)), false);
  assert.equal(needsPlanning(s, day(2)), true);
  const next = planDay(s, load({dueCards: 12, reviewedCards: 20}), day(2));
  assert.equal(next.quests.items[0].target, 12);
  assert.deepEqual(
    next.days,
    [{day: '2026-12-01', reviews: 0, recalls: 0, masteryGained: 0, goalMet: false}],
    'a day opened without study is kept: it is retention data',
  );
});

test('a day planned without storage is re-planned only while untouched', () => {
  let s = planDay(emptyProgress(), null, day(1));
  assert.equal(s.quests.planned, false);
  assert.deepEqual(kinds(s.quests.items), ['recall:watch:1', 'fix:quiz:1', 'learn:notes:5']);
  assert.equal(needsPlanning(s, day(1)), true);
  const real = load({dueCards: 8, reviewedCards: 30, openWeakTopics: 1});
  assert.equal(planDay(s, real, day(1)).quests.items[0].kind, 'review-due');
  s = award(s, quiz('k', 3, 4), day(1)).state;
  const kept = planDay(s, real, day(1));
  assert.equal(kept.quests.items[1].kind, 'quiz', 'progress is never thrown away');
  assert.equal(kept.backfilled, true, 'the backfill still runs');
});

test('mastery is backfilled once from the Leitner boxes, never lowering it', () => {
  const boxes = load({reviewedCards: 111, boxCounts: [10, 0, 100, 0, 1]});
  assert.equal(backfillMastery(boxes), 10 * 1 + 100 * 4 + 1 * 10);
  let s = planDay(emptyProgress(), boxes, day(1));
  assert.equal(s.mastery, 420);
  assert.equal(s.backfilled, true);
  s = planDay({...s, mastery: 5, backfilled: false}, load({boxCounts: [1, 0, 0, 0, 0]}), day(1));
  assert.equal(s.mastery, 5, 'max(current, backfill)');
  assert.equal(planDay(s, boxes, day(1)), s, 'never twice');
});

test('quests progress on accepted events, complete once and open the chest', () => {
  let s = planDay(emptyProgress(), load({dueCards: 3, reviewedCards: 10, openWeakTopics: 1}), day(1));
  const run = event => {
    const r = award(s, event, day(1));
    s = r.state;
    return r.outcomes;
  };
  run(card('a'));
  run(card('b'));
  assert.equal(s.quests.items[0].progress, 2);
  assert.equal(run(card('a')).length, 0, 'deduped review does not move a quest');
  let out = run(card('c'));
  assert.deepEqual(
    out.find(o => o.kind === 'quest-complete'),
    {kind: 'quest-complete', quest: 'recall'},
  );
  assert.equal(s.quests.items[0].doneAt, day(1).getTime());
  run(card('d'));
  assert.equal(s.quests.items[0].progress, 3, 'capped at the target');

  for (const id of ['n1', 'n2', 'n3', 'n4']) run(card(id, null));
  assert.equal(s.quests.items[2].progress, 4, 'only first-ever reviews count as new cards');
  out = run(card('n5', {intervalDays: 0, reps: 0, lastReviewedAt: 0}));
  assert.ok(out.some(o => o.kind === 'quest-complete' && o.quest === 'learn'));
  assert.equal(
    out.some(o => o.kind === 'chest'),
    false,
    'fix is still open',
  );

  const xpBefore = s.xp;
  out = run(weak('t'));
  assert.deepEqual(
    out.filter(o => o.kind === 'quest-complete' || o.kind === 'chest'),
    [
      {kind: 'quest-complete', quest: 'fix'},
      {kind: 'chest', amount: 30},
    ],
  );
  assert.equal(s.xp - xpBefore, 20 + 15 + 30, 'weak topic + quest + chest');
  assert.equal(s.counters.questsDone, 3);
  assert.equal(s.counters.perfectDays, 1);
  assert.ok(out.some(o => o.kind === 'achievement' && o.id === 'perfect-day'));
  assert.equal(
    run(weak('u')).some(o => o.kind === 'chest'),
    false,
    'one chest a day',
  );
});

test('quiz quest needs a pass; watch and notes quests count their events', () => {
  let s = planDay(emptyProgress(), load({}), day(1));
  s = award(s, quiz('a', 2, 5), day(1)).state;
  assert.equal(s.quests.items[1].progress, 0, '40% is not a pass');
  s = award(s, quiz('b', 3, 5), day(1)).state;
  assert.equal(s.quests.items[1].progress, 1);
  s = award(s, {type: 'milestone', videoId: 'v', milestone: 25}, day(1)).state;
  assert.ok(s.quests.items[0].doneAt);
  for (let i = 0; i < 5; i++)
    s = award(s, {type: 'notes', videoId: 'v', language: 'hindi', sectionId: i}, day(1)).state;
  assert.equal(s.quests.chestClaimed, true);
});

test('with no weak topic left open, a passed quiz completes the fix quest', () => {
  const start = planDay(emptyProgress(), load({openWeakTopics: 1}), day(1));
  assert.equal(start.quests.items[1].kind, 'resolve-weak');
  const fix = event => award(start, event, day(1)).state.quests.items[1];
  assert.equal(fix(quiz('a', 5, 5)).progress, 0, 'unknown open count: weak topics still need fixing');
  assert.equal(fix({...quiz('a', 5, 5), openWeakTopics: 1}).progress, 0, 'a topic is still open');
  assert.equal(fix({...quiz('a', 2, 5), openWeakTopics: 0}).progress, 0, 'a failed quiz does not count');
  assert.ok(fix({...quiz('a', 3, 5), openWeakTopics: 0}).doneAt);
  assert.ok(fix(weak('t')).doneAt);
});

test('quests from yesterday never move today', () => {
  let s = planDay(emptyProgress(), load({reviewedCards: 5}), day(1));
  s = award(s, card('a'), day(2)).state;
  assert.equal(s.quests.items[0].progress, 0);
});

test('onboarding ends once storage shows cards, even if none were rated with this engine', () => {
  const s = planDay(emptyProgress(), load({reviewedCards: 12}), day(1));
  assert.equal(isGoalMet({...s.today, milestones: 1}, s.counters), false);
  const fresh = planDay(emptyProgress(), load({}), day(1));
  assert.equal(isGoalMet({...fresh.today, milestones: 1}, fresh.counters), true);
});

test('review load is summarised across lectures and languages', () => {
  const now = new Date(2026, 11, 10, 12).getTime();
  const midnight = new Date(2026, 11, 10).getTime();
  const state = (intervalDays, dueAt, lastReviewedAt) => ({
    intervalDays,
    ease: 2.5,
    reps: 1,
    lapses: 0,
    dueAt,
    lastReviewedAt,
    lastRating: 'good',
  });
  const revisions = [
    {
      videoId: 'v1',
      language: 'english',
      revision: {
        cards: {
          a: state(1, midnight, midnight - 86_400_000),
          b: state(16, now + 9e8, 1),
          c: state(4, now - 1, midnight + 1000),
        },
        weakTopics: {
          x: {quizMisses: 1, reviewMisses: 0, resolved: false},
          y: {quizMisses: 2, resolved: true},
          z: {quizMisses: 0, reviewMisses: 0},
        },
      },
    },
    {
      videoId: 'v2',
      language: 'hindi',
      revision: {
        cards: {d: state(2, midnight - 5, 1), e: {intervalDays: 0, lastReviewedAt: 0}, f: state(1, midnight - 9, 1)},
        weakTopics: {},
      },
    },
  ];
  assert.deepEqual(
    summarizeRevisions(revisions, 2, now),
    {
      dueCards: 3,
      reviewedCards: 5,
      openWeakTopics: 1,
      lectures: 2,
      boxCounts: [2, 1, 1, 0, 1],
      mostDue: {videoId: 'v2', language: 'hindi', count: 2},
      mostWeak: {videoId: 'v1', language: 'english', count: 1},
    },
    'c was reviewed today, e was never reviewed, b is not due',
  );
});
