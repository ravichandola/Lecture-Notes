import test from 'node:test';
import assert from 'node:assert/strict';
import {
  RETRY_GAP,
  applyRating,
  cardKey,
  deferCard,
  dropLecture,
  parkCard,
  sessionStats,
  settleParked,
  startSession,
  syncLecture,
} from '../../src/extension/ui/features/study/review-session.ts';
import {rateRevision, refreshCard} from '../../src/extension/backend/study/revision.ts';
import {defaultCardState, localMidnight} from '../../src/extension/backend/domain/review-schedule.ts';

const NOW = new Date(2026, 11, 8, 12).getTime();
const seen = {
  ...defaultCardState(),
  intervalDays: 1,
  reps: 1,
  lastReviewedAt: localMidnight(NOW, -2) + 1000,
  dueAt: localMidnight(NOW, -1),
  lastRating: 'good',
};

function card(id, videoId = 'a', patch = {}) {
  return {
    id,
    videoId,
    language: 'hinglish',
    lectureTitle: videoId.toUpperCase(),
    sourceType: 'concept',
    front: id + '?',
    back: id,
    topic: 'T ' + id,
    topicKey: 'topic-' + id,
    chapter: '',
    start: 10,
    weak: false,
    state: {...seen},
    ...patch,
  };
}
const emptyRevision = () => ({cards: {}, weakTopics: {}});
const ids = session => session.queue.map(item => item.videoId + ':' + item.id);

/** Stored revisions holding each card's current state, as the screen reads them. */
function stored(cards, weakTopics = {}) {
  const revisions = new Map();
  for (const item of cards) {
    const key = item.videoId + '|' + item.language;
    const revision = revisions.get(key) ?? {cards: {}, weakTopics};
    revision.cards[item.id] = item.state;
    revisions.set(key, revision);
  }
  return revisions;
}

/** Rates the front card through the real rateRevision, as the screen does. */
function rateFront(session, revisions, rating, now = NOW) {
  const front = session.queue[0];
  const key = front.videoId + '|' + front.language;
  const before = revisions.get(key) ?? emptyRevision();
  const after = rateRevision(before, front, rating, now);
  revisions.set(key, after);
  return applyRating(session, front, rating, after, after !== before, now);
}

test('a good rating removes the card and counts it', () => {
  const cards = [card('x'), card('y', 'b')];
  const revisions = stored(cards);
  let session = startSession(cards);
  session = rateFront(session, revisions, 'good');
  assert.deepEqual(ids(session), ['b:y']);
  assert.equal(session.done, 1);
  assert.deepEqual(session.touched, ['a|hinglish']);
  assert.deepEqual(sessionStats(session), {missed: 0, recalled: 0, tomorrow: 0});
});

test('again brings the card back after two others, with the saved state so its retry is accepted', () => {
  const cards = [card('x'), card('p', 'b'), card('q', 'c'), card('r', 'd')];
  const revisions = stored(cards);
  let session = startSession(cards);
  session = rateFront(session, revisions, 'again');
  assert.equal(RETRY_GAP, 2);
  assert.deepEqual(ids(session), ['b:p', 'c:q', 'a:x', 'd:r']);
  const retry = session.queue[2];
  assert.equal(retry.state.lastRating, 'again');
  assert.equal(retry.state.lastReviewedAt, NOW);

  session = rateFront(session, revisions, 'good');
  session = rateFront(session, revisions, 'good');
  session = rateFront(session, revisions, 'good', NOW + 60_000);
  assert.deepEqual(ids(session), ['d:r']);
  assert.equal(session.done, 4, 'the retry was accepted, not refused as stale');
  assert.deepEqual(sessionStats(session), {missed: 1, recalled: 1, tomorrow: 0});
});

test('again on the last card keeps it for one more try', () => {
  const cards = [card('x')];
  const session = rateFront(startSession(cards), stored(cards), 'again');
  assert.deepEqual(ids(session), ['a:x']);
});

test('a refused rating drops the card without counting it', () => {
  const front = card('x');
  const revision = emptyRevision();
  const session = applyRating(startSession([front, card('y')]), front, 'good', revision, false, NOW);
  assert.deepEqual(ids(session), ['a:y']);
  assert.equal(session.done, 0);
  assert.deepEqual(session.touched, []);
});

test('rating refreshes the other cards of that lecture only', () => {
  const missedAt = NOW - 1000;
  const cards = [
    card('x', 'a', {topicKey: 'shared', topicLastMissedAt: missedAt}),
    card('s', 'a', {topicKey: 'shared', topicLastMissedAt: missedAt}),
    card('o', 'b', {topicKey: 'shared'}),
  ];
  const revisions = stored(cards, {
    shared: {
      key: 'shared',
      topic: 'S',
      chapter: '',
      start: 0,
      quizMisses: 1,
      reviewMisses: 0,
      lastMissedAt: missedAt,
      resolved: false,
    },
  });
  revisions.get('b|hinglish').weakTopics = {};
  const session = rateFront(startSession(cards), revisions, 'again');
  const [nextSibling, nextOther] = session.queue;
  assert.equal(nextSibling.topicLastMissedAt, NOW, 'sees the new miss, so a later Good can resolve the topic');
  assert.equal(nextSibling.weak, true);
  assert.equal(nextOther.topicLastMissedAt, undefined, 'another lecture is untouched');
});

test('review tomorrow removes a retry and counts it as still to recall', () => {
  const retry = card('x', 'a', {state: {...seen, lastRating: 'again', lastReviewedAt: NOW - 1000}});
  const session = deferCard(startSession([retry, card('y')]), retry);
  assert.deepEqual(ids(session), ['a:y']);
  assert.deepEqual(sessionStats(session), {missed: 1, recalled: 0, tomorrow: 1});
});

test('ratings from another tab drop those cards unless they became retries', () => {
  const session = startSession([card('x'), card('y'), card('z'), card('w', 'b')]);
  const revision = {
    cards: {
      x: {...seen, lastReviewedAt: NOW - 1000, lastRating: 'good', dueAt: localMidnight(NOW, 2)},
      y: {...seen, lastReviewedAt: NOW - 1000, lastRating: 'again', dueAt: localMidnight(NOW, 1)},
    },
    weakTopics: {},
  };
  const synced = syncLecture(session, 'a', 'hinglish', revision, NOW);
  assert.deepEqual(ids(synced), ['a:y', 'a:z', 'b:w']);
  assert.equal(synced.queue[0].state.lastRating, 'again');
  assert.deepEqual(ids(dropLecture(synced, 'a')), ['b:w']);
});

test('refreshCard derives state and weak flags like buildFlashcards', () => {
  const miss = card('m', 'a', {sourceType: 'quiz-miss', missedAt: NOW - 5000, state: defaultCardState()});
  assert.equal(refreshCard(miss, emptyRevision()).weak, true, 'an unrecalled quiz miss is weak');
  const recalled = refreshCard(miss, {cards: {m: {...seen, lastReviewedAt: NOW, lastRating: 'good'}}, weakTopics: {}});
  assert.equal(recalled.weak, false);
  assert.equal(recalled.state.lastReviewedAt, NOW);
  assert.equal(cardKey(miss), 'a|hinglish|m');
});

test('a parked typed answer leaves the queue unrated and is settled once, never queued again', () => {
  const cards = [card('x'), card('y', 'b')];
  let session = startSession(cards);
  const [first] = session.queue;
  session = parkCard(session, first);
  assert.equal(
    session.queue.some(card => cardKey(card) === cardKey(first)),
    false,
  );
  assert.deepEqual([session.done, session.parked], [0, 1]);
  session = settleParked(session, first, 'again', true);
  assert.deepEqual([session.done, session.parked], [1, 0]);
  assert.equal(
    session.queue.some(card => cardKey(card) === cardKey(first)),
    false,
    'a miss is not retried after the session',
  );
  assert.deepEqual(sessionStats(session), {missed: 1, recalled: 0, tomorrow: 1});
  assert.deepEqual(session.touched, [first.videoId + '|' + first.language]);
  const refused = settleParked(parkCard(startSession(cards), first), first, 'good', false);
  assert.deepEqual([refused.done, refused.parked], [0, 0]);
});
