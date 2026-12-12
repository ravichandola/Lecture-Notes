import test from 'node:test';
import assert from 'node:assert/strict';
import {installFakeIndexedDB} from './helpers/fake-idb.js';
import {
  DEFAULT_REVIEW_SETTINGS,
  bumpReviewDay,
  composeGlobalDeck,
  interleaveByLecture,
  isNewCard,
  normalizeReviewSettings,
  planDeckLoads,
  readReviewDay,
  summarizeReviewSources,
} from '../../src/extension/backend/domain/global-review.ts';
import {defaultCardState, localMidnight} from '../../src/extension/backend/domain/review-schedule.ts';

installFakeIndexedDB();
globalThis.BroadcastChannel ??= class {
  postMessage() {}
  close() {}
};
const history = await import('../../src/extension/backend/database/history.ts');
const {deckFromRecords, loadGlobalDeck} = await import('../../src/extension/backend/study/global-deck.ts');
const {buildLectureNotes} = await import('../../src/extension/backend/study/library-data.ts');
const {buildFlashcards} = await import('../../src/extension/backend/study/revision.ts');

const DAY = 86_400_000;
const NOW = new Date(2026, 11, 8, 12).getTime();
const YESTERDAY = NOW - DAY;
const settings = (patch = {}) => ({...DEFAULT_REVIEW_SETTINGS, ...patch});
const none = {reviewed: 0, newIntroduced: 0};

/** A card; `seen` makes it a review card due `overdue` days ago. */
function card(
  id,
  {seen = false, overdue = 1, sourceType = 'concept', weak = false, start = 0, state = {}, missedAt} = {},
) {
  const base = seen
    ? {
        intervalDays: 1,
        reps: 1,
        lastReviewedAt: localMidnight(NOW, -overdue - 1) + 3600_000,
        dueAt: localMidnight(NOW, -overdue),
        lastRating: 'good',
      }
    : {};
  return {id, sourceType, weak, start, missedAt, state: {...defaultCardState(), ...base, ...state}};
}
const deck = (videoId, cards, patch = {}) => ({
  videoId,
  language: 'hinglish',
  title: videoId.toUpperCase(),
  cards,
  reviewedToday: 0,
  allowNew: true,
  ...patch,
});
const ids = cards => cards.map(item => item.id);
const range = (n, make) => Array.from({length: n}, (_, i) => make(i));

// ------------------------------------------------------------------------------------------------ settings & day

test('settings fall back to defaults outside the offered options', () => {
  assert.deepEqual(normalizeReviewSettings(undefined), {dailyCap: 60, newPerDay: 10, interleave: true});
  assert.deepEqual(normalizeReviewSettings({dailyCap: null, newPerDay: 0, interleave: false}), {
    dailyCap: null,
    newPerDay: 0,
    interleave: false,
  });
  assert.deepEqual(normalizeReviewSettings({dailyCap: 45, newPerDay: -1, interleave: 'yes'}), {
    dailyCap: 60,
    newPerDay: 10,
    interleave: true,
  });
  assert.deepEqual(normalizeReviewSettings({dailyCap: 100, newPerDay: 20}), {
    dailyCap: 100,
    newPerDay: 20,
    interleave: true,
  });
});

test('the day log counts new cards and resets at local midnight', () => {
  const morning = new Date(2026, 11, 8, 9);
  let log = bumpReviewDay(undefined, true, morning);
  log = bumpReviewDay(log, true, morning);
  log = bumpReviewDay(log, false, morning);
  assert.deepEqual(log, {day: '2026-12-08', newIntroduced: 2});
  assert.deepEqual(readReviewDay(log, new Date(2026, 11, 9, 0, 1)), {day: '2026-12-09', newIntroduced: 0});
  assert.deepEqual(readReviewDay({day: '2026-12-08', newIntroduced: 'x'}, morning), {
    day: '2026-12-08',
    newIntroduced: 0,
  });
});

test('a quiz miss is never a new card', () => {
  assert.equal(isNewCard({sourceType: 'term', state: defaultCardState()}), true);
  assert.equal(isNewCard({sourceType: 'quiz-miss', state: defaultCardState()}), false);
  assert.equal(isNewCard({sourceType: 'term', state: {lastReviewedAt: 5}}), false);
  assert.equal(isNewCard({sourceType: 'term'}), true);
});

// ------------------------------------------------------------------------------------------------ compose

test('the per-lecture daily limit still applies inside the global deck', () => {
  const cards = range(5, i => card('r' + i, {seen: true}));
  const out = composeGlobalDeck(
    [deck('a', cards, {reviewedToday: 18})],
    settings(),
    {reviewed: 18, newIntroduced: 0},
    NOW,
  );
  assert.equal(out.length, 2, '20 − 18 left in this lecture');
});

test('reviews fill a lecture’s room before its new cards', () => {
  const cards = [...range(25, i => card('n' + i, {start: i})), ...range(5, i => card('r' + i, {seen: true}))];
  const out = composeGlobalDeck([deck('a', cards)], settings({newPerDay: 20}), none, NOW);
  assert.equal(out.filter(item => item.id.startsWith('r')).length, 5);
  assert.equal(out.filter(item => item.id.startsWith('n')).length, 15, 'room 20 − 5 reviews');
});

test('the global cap counts only reviews already done today', () => {
  const decks = [
    deck(
      'a',
      range(15, i => card('a' + i, {seen: true})),
    ),
    deck(
      'b',
      range(15, i => card('b' + i, {seen: true})),
    ),
  ];
  assert.equal(composeGlobalDeck(decks, settings({dailyCap: 30}), {reviewed: 25, newIntroduced: 0}, NOW).length, 5);
  assert.equal(
    composeGlobalDeck(decks, settings({dailyCap: 30}), {reviewed: 25, newIntroduced: 10}, NOW).length,
    15,
    '10 of the 25 were new',
  );
  assert.equal(composeGlobalDeck(decks, settings({dailyCap: null}), {reviewed: 25, newIntroduced: 0}, NOW).length, 30);
});

test('the new-card quota is shared by all lectures, in deck order and note order', () => {
  const decks = [
    deck('a', [card('a2', {start: 20}), card('a1', {start: 10})]),
    deck(
      'b',
      range(5, i => card('b' + i, {start: i})),
    ),
  ];
  const out = composeGlobalDeck(
    decks,
    settings({newPerDay: 10, interleave: false}),
    {reviewed: 7, newIntroduced: 7},
    NOW,
  );
  assert.deepEqual(ids(out), ['a1', 'a2', 'b0']);
  assert.equal(composeGlobalDeck(decks, settings({newPerDay: 0}), none, NOW).length, 0);
});

test('only decks allowed to introduce new cards do', () => {
  const out = composeGlobalDeck(
    [deck('a', [card('n'), card('r', {seen: true})], {allowNew: false})],
    settings(),
    none,
    NOW,
  );
  assert.deepEqual(ids(out), ['r']);
});

test('quiz misses first, then weak topics, then the most overdue', () => {
  const cards = [
    card('late1', {seen: true, overdue: 1}),
    card('late5', {seen: true, overdue: 5}),
    card('weak', {seen: true, weak: true}),
    card('miss', {sourceType: 'quiz-miss', missedAt: YESTERDAY}),
  ];
  assert.deepEqual(ids(composeGlobalDeck([deck('a', cards)], settings({interleave: false}), none, NOW)), [
    'miss',
    'weak',
    'late5',
    'late1',
  ]);
});

test('cards not due, or already done today, stay out', () => {
  const cards = [
    card('future', {seen: true, state: {dueAt: localMidnight(NOW, 2)}}),
    card('done', {
      seen: true,
      state: {lastReviewedAt: NOW - 3600_000, lastRating: 'good', dueAt: localMidnight(NOW, 2)},
    }),
    card('due', {seen: true}),
  ];
  assert.deepEqual(ids(composeGlobalDeck([deck('a', cards)], settings(), none, NOW)), ['due']);
});

test('retries from earlier today come first and are never capped', () => {
  const retry = card('retry', {
    seen: true,
    state: {lastReviewedAt: NOW - 3600_000, lastRating: 'again', dueAt: localMidnight(NOW, 1)},
  });
  const repeat = card('repeat', {
    sourceType: 'quiz-miss',
    seen: true,
    state: {lastReviewedAt: NOW - 7200_000, lastRating: 'good'},
    missedAt: NOW - 600_000,
  });
  const out = composeGlobalDeck(
    [deck('a', [card('r', {seen: true}), retry, repeat], {reviewedToday: 40})],
    settings({dailyCap: 30}),
    {reviewed: 40, newIntroduced: 0},
    NOW,
  );
  assert.deepEqual(ids(out), ['repeat', 'retry']);
});

test('one new card after every four reviews', () => {
  const cards = [
    ...range(8, i => card('r' + i, {seen: true, overdue: 10 - i})),
    ...range(3, i => card('n' + i, {start: i})),
  ];
  const out = composeGlobalDeck([deck('a', cards)], settings({interleave: false}), none, NOW);
  assert.deepEqual(ids(out), ['r0', 'r1', 'r2', 'r3', 'n0', 'r4', 'r5', 'r6', 'r7', 'n1', 'n2']);
});

test('interleaving avoids two cards in a row from one lecture when it can', () => {
  const decks = ['a', 'b', 'c'].map(v =>
    deck(
      v,
      range(4, i => card(v + i, {seen: true, overdue: 9 - i})),
    ),
  );
  const out = composeGlobalDeck(decks, settings(), none, NOW);
  assert.equal(out.length, 12);
  for (let i = 1; i < out.length; i++) assert.notEqual(out[i].videoId, out[i - 1].videoId, 'at ' + i);
  assert.deepEqual(
    ids(
      interleaveByLecture([
        {id: 1, videoId: 'a'},
        {id: 2, videoId: 'a'},
        {id: 3, videoId: 'b'},
      ]),
    ),
    [1, 3, 2],
  );
});

test('global cards carry their lecture', () => {
  const [item] = composeGlobalDeck(
    [deck('vid', [card('r', {seen: true})], {language: 'hindi', title: 'Graphs'})],
    settings(),
    none,
    NOW,
  );
  assert.equal(item.videoId, 'vid');
  assert.equal(item.language, 'hindi');
  assert.equal(item.lectureTitle, 'Graphs');
});

// ------------------------------------------------------------------------------------------------ scan

const seenState = (overdue, today = false) => ({
  ...defaultCardState(),
  intervalDays: 1,
  reps: 1,
  lastReviewedAt: today ? NOW - 3600_000 : localMidnight(NOW, -overdue - 1),
  dueAt: today ? localMidnight(NOW, 1) : localMidnight(NOW, -overdue),
  lastRating: 'good',
});

test('the scan counts due, today, weak and misses per lecture and language', () => {
  const sources = summarizeReviewSources(
    [
      {videoId: 'a', part: 'notes:hinglish:0'},
      {videoId: 'a', part: 'notes:hinglish:30'},
      {
        videoId: 'a',
        part: 'revision:hinglish',
        value: {
          cards: {x: seenState(1), y: seenState(0, true), z: defaultCardState()},
          weakTopics: {t: {quizMisses: 1, resolved: false}, u: {quizMisses: 1, resolved: true}},
        },
      },
      {videoId: 'a', part: 'miss:hinglish:k', value: {missedAt: 1234}},
      {videoId: 'a', part: 'rows:0'},
      {videoId: 'a', part: 'notes:klingon:0'},
    ],
    NOW,
  );
  assert.equal(sources.length, 1);
  assert.deepEqual(sources[0], {
    videoId: 'a',
    language: 'hinglish',
    reviewedDue: 1,
    reviewedToday: 1,
    openWeak: 1,
    latestMissAt: 1234,
    lastStudiedAt: NOW - 3600_000,
    noteSections: 2,
    preferred: true,
  });
});

test('new cards come from the viewed language, else the one with most notes', () => {
  const preferred = entries =>
    summarizeReviewSources(entries, NOW)
      .filter(item => item.preferred)
      .map(item => item.videoId + ':' + item.language);
  assert.deepEqual(
    preferred([
      {videoId: 'a', part: 'notes:hinglish:0'},
      {videoId: 'a', part: 'notes:english:0'},
      {videoId: 'a', part: 'view', value: {language: 'english'}},
      {videoId: 'b', part: 'notes:hindi:0'},
      {videoId: 'b', part: 'notes:hindi:30'},
      {videoId: 'b', part: 'notes:english:0'},
      {videoId: 'c', part: 'notes:english:0'},
      {videoId: 'c', part: 'notes:hinglish:0'},
      {videoId: 'c', part: 'view', value: {language: 'hindi'}},
    ]),
    ['a:english', 'b:hindi', 'c:hinglish'],
  );
});

test('only lectures with work are loaded; new-card lectures most recent first', () => {
  const base = {
    reviewedDue: 0,
    reviewedToday: 0,
    openWeak: 0,
    latestMissAt: 0,
    lastStudiedAt: 0,
    noteSections: 3,
    preferred: true,
    language: 'hinglish',
  };
  const plan = planDeckLoads([
    {...base, videoId: 'due', reviewedDue: 2, lastStudiedAt: 5},
    {...base, videoId: 'retry', reviewedToday: 1, lastStudiedAt: 9},
    {...base, videoId: 'miss', latestMissAt: 10, lastStudiedAt: 4},
    {...base, videoId: 'old-miss', latestMissAt: 3, lastStudiedAt: 4},
    {...base, videoId: 'other-lang', preferred: false},
    {...base, videoId: 'never'},
    {...base, videoId: 'empty', noteSections: 0},
  ]);
  assert.deepEqual(
    plan.due.map(item => item.videoId),
    ['due', 'retry', 'miss'],
  );
  assert.deepEqual(
    plan.fresh.map(item => item.videoId),
    ['old-miss', 'never'],
  );
});

// ------------------------------------------------------------------------------------------------ storage + loader

function topic(heading, start, term) {
  return {
    heading,
    explanation: heading + ' ka matlab yeh hai ki data ko step by step process kiya jata hai.',
    caption: {start, text: heading},
    points: [{text: 'Point about ' + heading}],
    terms: term ? [{term, meaning: term + ' is a defined idea in this lecture.'}] : [],
  };
}

async function seedLecture(
  videoId,
  {title = videoId, language = 'hinglish', sections = 2, revision, frames = true} = {},
) {
  const parts = [
    ['progress', {title, duration: 600, watchedThrough: 300, chapters: []}],
    ['view', {language, scope: 'follow'}],
  ];
  for (let s = 0; s < sections; s++) {
    const start = s * 30;
    parts.push([
      'rows:' + start,
      [
        {start, text: 'caption ' + s},
        {start: start + 10, text: 'more ' + s},
      ],
    ]);
    parts.push([
      'notes:' + language + ':' + start,
      {first: start, last: start + 20, topics: [topic('Topic ' + s + ' of ' + videoId, start + 2, 'Term' + s)]},
    ]);
    if (frames) parts.push(['frame:' + (start + 3), {start: start + 3, image: 'data:image/png;base64,AAAA' + s}]);
  }
  if (revision) parts.push(['revision:' + language, revision]);
  await history.writeHistory(videoId, parts);
}

test('storage helpers read only what a deck needs, with the same card IDs as the Flashcards tab', async () => {
  await seedLecture('lec1', {title: 'Graphs'});
  const parts = await history.readLectureParts('lec1', 'hinglish');
  assert.deepEqual(parts.map(item => item.part).sort(), ['notes:hinglish:0', 'notes:hinglish:30', 'progress', 'view']);

  const full = buildLectureNotes('lec1', await history.readHistory('lec1'), 'hinglish');
  const tabIds = buildFlashcards({
    videoId: 'lec1',
    entries: full.entries,
    archive: full.archive,
    quizResult: full.quizResult,
    revision: full.revision,
    language: 'hinglish',
  })
    .map(item => item.id)
    .sort();
  const globalDeck = deckFromRecords('lec1', 'hinglish', parts, true, NOW);
  assert.equal(globalDeck.title, 'Graphs');
  assert.deepEqual(globalDeck.cards.map(item => item.id).sort(), tabIds);
  assert.ok(tabIds.length >= 4, 'a term and a concept card per topic');
  assert.equal(deckFromRecords('lec1', 'english', parts, true, NOW), null, 'no material in that language');

  assert.equal((await history.readFrameNear('lec1', 31))?.image, 'data:image/png;base64,AAAA1');
  assert.equal(await history.readFrameNear('lec1', 200), undefined);
});

test('scanReviewSources and loadGlobalDeck work across stored lectures', async () => {
  // Reuse card IDs from a built deck so the stored review state points at real cards.
  await seedLecture('lec2', {title: 'Sorting'});
  const built = deckFromRecords('lec2', 'hinglish', await history.readLectureParts('lec2', 'hinglish'), true, NOW);
  const [first, second] = built.cards;
  await history.writeHistory('lec2', [
    ['revision:hinglish', {cards: {[first.id]: seenState(2), [second.id]: seenState(0, true)}, weakTopics: {}}],
  ]);
  await seedLecture('lec3', {title: 'Never studied', frames: false});

  const sources = await history.scanReviewSources(NOW);
  const lec2 = sources.find(item => item.videoId === 'lec2');
  assert.equal(lec2.reviewedDue, 1);
  assert.equal(lec2.reviewedToday, 1);
  assert.equal(lec2.noteSections, 2);

  const session = await loadGlobalDeck(settings({newPerDay: 3, interleave: false}), 0, NOW);
  const fromLec2 = session.cards.filter(item => item.videoId === 'lec2');
  assert.equal(fromLec2[0].id, first.id, 'the due review leads');
  assert.equal(fromLec2[0].lectureTitle, 'Sorting');
  assert.equal(session.cards.filter(item => isNewCard(item)).length, 3, 'new-card quota');
  assert.ok(!session.cards.some(item => item.id === second.id && item.videoId === 'lec2'), 'already reviewed today');
  assert.equal(session.minutes, Math.ceil((session.cards.length * 25) / 60));
});

test('the loader reads new-card lectures only until the quota is met and skips unreadable ones', async () => {
  const reads = [];
  const fresh = id => ({
    videoId: id,
    language: 'hinglish',
    reviewedDue: 0,
    reviewedToday: 0,
    openWeak: 0,
    latestMissAt: 0,
    lastStudiedAt: 0,
    noteSections: 2,
    preferred: true,
  });
  const deps = {
    scan: async () => ['f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'bad'].map(fresh),
    readParts: async videoId => {
      reads.push(videoId);
      if (videoId === 'bad') throw new Error('broken');
      return history.readLectureParts('lec1', 'hinglish').then(parts => parts.map(item => ({...item, videoId})));
    },
  };
  const session = await loadGlobalDeck(settings({newPerDay: 5}), 0, NOW, deps);
  assert.equal(session.cards.length, 5);
  assert.deepEqual(reads, ['bad', 'f1', 'f2', 'f3'], 'one batch of four was enough');

  const quotaMet = await loadGlobalDeck(settings({newPerDay: 5}), 5, NOW, {
    ...deps,
    readParts: async id => {
      throw new Error('should not read ' + id);
    },
  });
  assert.equal(quotaMet.cards.length, 0);
});

test('with an exam close, its syllabus cards fill the cap first, after retries', () => {
  const retry = card('retry', {
    seen: true,
    state: {
      intervalDays: 1,
      reps: 0,
      lapses: 1,
      lastRating: 'again',
      lastReviewedAt: NOW - 20 * 60_000,
      dueAt: NOW - 1,
    },
  });
  const other = deck('other', range(5, i => card('o' + i, {seen: true, overdue: 5, weak: true})).concat(retry));
  const syllabus = deck(
    'exam',
    range(5, i => card('e' + i, {seen: true, overdue: 1})),
  );
  const cap = settings({dailyCap: 6, newPerDay: 0, interleave: false});
  const plain = composeGlobalDeck([other, syllabus], cap, none, NOW);
  assert.equal(plain.filter(item => item.videoId === 'exam').length, 1, 'without focus the overdue weak cards win');
  const focused = composeGlobalDeck([other, syllabus], cap, none, NOW, new Set(['exam']));
  assert.equal(focused[0].id, 'retry', 'a retry stays first');
  assert.deepEqual(
    ids(focused.slice(1)).filter(id => id.startsWith('e')).length,
    5,
    'every syllabus card made the cap',
  );

  const fresh = [
    deck(
      'a',
      range(3, i => card('a' + i)),
    ),
    deck(
      'exam',
      range(3, i => card('x' + i)),
    ),
  ];
  const out = composeGlobalDeck(fresh, settings({newPerDay: 3, interleave: false}), none, NOW, new Set(['exam']));
  assert.deepEqual(ids(out), ['x0', 'x1', 'x2'], 'new cards come from the syllabus first');
});

test('"Exam only" reads and shows just the syllabus lectures', async () => {
  const reads = [];
  const source = (id, reviewedToday) => ({
    videoId: id,
    language: 'hinglish',
    reviewedDue: 0,
    reviewedToday,
    openWeak: 0,
    latestMissAt: 0,
    lastStudiedAt: 0,
    noteSections: 2,
    preferred: true,
  });
  const deps = {
    scan: async () => [source('f1', 0), source('f2', 0), source('busy', 4)],
    readParts: async videoId => {
      reads.push(videoId);
      return history.readLectureParts('lec1', 'hinglish').then(parts => parts.map(item => ({...item, videoId})));
    },
  };
  const session = await loadGlobalDeck(settings({newPerDay: 10}), 0, NOW, deps, {only: new Set(['f2'])});
  assert.deepEqual(reads, ['f2']);
  assert.ok(session.cards.length > 0 && session.cards.every(item => item.videoId === 'f2'));
});
