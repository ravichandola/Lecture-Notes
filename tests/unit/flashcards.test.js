import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFlashcards,
  dailyDeck,
  defaultCardState,
  exportAnkiTsv,
  listWeakTopics,
  rateRevision,
  quizMissParts,
  recordQuizWeakTopics,
  reviewedToday,
  scheduleCard,
  resolveTopic,
  newlyResolvedTopics,
} from '../../src/extension/backend/study/revision.ts';

const empty = {cards: {}, weakTopics: {}};
const card = {id: 'term:hash:3', topicKey: 'maps:3', topic: 'Maps', start: 3};
const entries = [{topics: [{heading: 'Maps', caption: {start: 3}, terms: [{term: 'Hash', meaning: 'Index'}]}]}];
const quiz = {
  graded: true,
  answers: [1, 0],
  questions: ['A?', 'B?'].map(question => ({question, start: 4, options: ['Yes', 'No'], correctIndex: 0})),
};

test('FC1 stable derived IDs and legacy states, FC4 weak topic lifecycle', () => {
  const revision = {
    cards: {[card.id]: {...defaultCardState(), dueAt: 12345}},
    weakTopics: recordQuizWeakTopics({}, entries, quiz),
  };
  const deck = buildFlashcards({entries, quizResult: quiz, revision, language: 'english'});
  assert.deepEqual(
    deck.map(x => x.id),
    [card.id, 'quiz:a:4'],
  );
  assert.equal(deck[0].state.dueAt, 12345);
  assert.equal(listWeakTopics(revision)[0].quizMisses, 1);
  const missed = rateRevision(revision, card, 'again');
  assert.equal(listWeakTopics(missed)[0].reviewMisses, 1);
  assert.deepEqual(listWeakTopics(resolveTopic(missed, card.topicKey)), []);
  assert.equal(listWeakTopics(rateRevision(revision, deck[0], 'easy')).length, 1);
});

test('FC2 Leitner transitions, old intervals, local midnight across both DST changes', () => {
  const original = process.env.TZ;
  process.env.TZ = 'America/New_York';
  try {
    for (const [month, day] of [
      [2, 8],
      [10, 1],
    ]) {
      const now = new Date(2025, month, day, 23, 15).getTime();
      const initial = scheduleCard(undefined, 'easy', now);
      assert.equal(initial.dueAt, new Date(2025, month, day + 2).getTime());
      assert.deepEqual(Object.keys(initial).sort(), Object.keys(defaultCardState()).sort());
    }
    const legacy = {...defaultCardState(), intervalDays: 6};
    for (const [rating, days] of Object.entries({again: 1, hard: 4, good: 8, easy: 16})) {
      assert.equal(scheduleCard(legacy, rating).intervalDays, days);
    }
    assert.equal(scheduleCard({...legacy, intervalDays: 99}, 'good').intervalDays, 16);
  } finally {
    if (original === undefined) delete process.env.TZ;
    else process.env.TZ = original;
  }
});

test('FC3 daily quota survives reconstruction, rejects duplicate ratings and resets at local midnight', () => {
  const now = new Date(2025, 5, 5, 23, 55).getTime();
  const tomorrow = new Date(2025, 5, 6).getTime();
  let revision = empty;
  const cards = Array.from({length: 23}, (_, i) => ({...card, id: String(i), state: defaultCardState()}));
  cards[22].weak = true;
  assert.equal(dailyDeck(cards, 0, now)[0].id, '22');
  for (const item of cards.slice(0, 20)) revision = rateRevision(revision, item, 'good', now);
  assert.equal(reviewedToday(structuredClone(revision.cards), now), 20);
  assert.deepEqual(dailyDeck(cards, 20, now), []);
  assert.equal(rateRevision(revision, cards[21], 'again', now), revision);
  assert.equal(rateRevision(revision, cards[0], 'easy', now), revision);
  assert.equal(reviewedToday(revision.cards, tomorrow), 0);
  assert.equal(reviewedToday(rateRevision(revision, cards[21], 'good', tomorrow).cards, tomorrow), 1);
});

test('FC6 Anki TSV has four columns, escaped HTML, Unicode, tags and timestamp', () => {
  const lines = exportAnkiTsv(
    [
      {
        ...card,
        front: '"क्\t<&',
        back: 'एक\rदो\nतीन',
        weak: true,
        language: 'hinglish',
        videoId: 'abc',
        sourceType: 'term',
      },
    ],
    '<demo>',
  ).split('\n');
  assert.deepEqual(lines.slice(0, 3), ['#separator:tab', '#html:true', '#tags column:4']);
  const fields = lines[3].split('\t');
  assert.equal(lines.length, 4);
  assert.equal(fields.length, 4);
  assert.match(fields[0], /^&quot;क् &lt;&amp;$/);
  assert.match(fields[1], /एक<br>दो<br>तीन/);
  assert.match(fields[1], /watch\?v=abc&t=3s/);
  assert.match(fields[2], /&lt;demo&gt;/);
  assert.match(fields[3], /hinglish term weak-topic/);
});

test('FC7 offline history round trip keeps language and lecture records independent', async () => {
  const {installMockEnv} = await import('./helpers/mock-env.js');
  const {changeRevision, readHistory, writeHistory} = await import('../../src/extension/backend/database/history.ts');
  installMockEnv();
  globalThis.fetch = () => assert.fail('unexpected network call');
  await changeRevision('lecture', 'english', revision => rateRevision(revision, card, 'again'));
  await changeRevision('lecture', 'hinglish', revision => rateRevision(revision, card, 'good'));
  await changeRevision('lecture', 'english', revision => resolveTopic(revision, card.topicKey));
  const records = await readHistory('lecture');
  assert.deepEqual(records.map(row => row.part).sort(), ['revision:english', 'revision:hinglish']);
  const state = lang => records.find(row => row.part === 'revision:' + lang).value;
  assert.deepEqual(Object.keys(state('english')).sort(), ['cards', 'weakTopics']);
  assert.equal(state('english').cards[card.id].lastRating, 'again');
  assert.equal(state('english').weakTopics[card.topicKey].resolved, true);
  assert.equal(state('hinglish').cards[card.id].lastRating, 'good');
  assert.deepEqual(await readHistory('other lecture'), []);
  const now = Date.now();
  const newMisses = quizMissParts('english', entries, quiz, {}, now);
  await changeRevision('lecture', 'english', revision => revision, newMisses);
  const replacement = {graded: false, questions: []};
  await writeHistory('lecture', [
    ...quizMissParts('english', entries, quiz, {}, now, true),
    ['practice:english:quiz', replacement],
  ]);
  const {buildLectureNotes} = await import('../../src/extension/backend/study/library-data.ts');
  const saved = buildLectureNotes('lecture', await readHistory('lecture'), 'english');
  assert.deepEqual(saved.quizResult, replacement);
  const [missedCard] = buildFlashcards(saved);
  assert.equal(missedCard.front, 'A?');
  assert.equal(missedCard.missedAt, now);
});

test('concept and diagram cards work without glossary terms and show only a nearby saved frame', () => {
  const frame = {start: 22, image: 'data:image/jpeg;base64,AA=='};
  const entries = [
    {
      start: 4,
      frames: [frame],
      topics: [
        {
          heading: 'Tree traversal',
          explanation: 'Visit each node in an order.',
          diagram: {steps: [{label: 'Visit the root', detail: 'Record it first', evidence: {start: 21}}]},
        },
      ],
    },
  ];
  const deck = buildFlashcards({entries, language: 'hinglish'});
  assert.deepEqual(
    deck.map(card => card.sourceType),
    ['concept', 'diagram'],
  );
  assert.match(deck[0].front, /samjhao/);
  assert.equal(deck[0].back, 'Visit each node in an order.');
  assert.equal(deck[0].frame, undefined);
  assert.deepEqual(deck[1].frame, frame);
  assert.equal(deck[1].start, 21);
});

test('C and C++ have distinct IDs, share no scheduling state, and survive a term reorder', () => {
  const terms = ['C', 'C++', 'C#'].map(term => ({term, meaning: 'Language'}));
  const revision = {cards: {'term:c:3': {...defaultCardState(), dueAt: 12345}}};
  const build = terms =>
    Object.fromEntries(
      buildFlashcards({
        revision,
        entries: [
          {
            start: 3,
            topics: [{heading: 'Compilers', terms}],
          },
        ],
      }).map(card => [card.identity, [card.id, card.state.dueAt]]),
    );
  const initial = build(terms);
  assert.deepEqual(build([...terms].reverse()), initial);
  assert.deepEqual(initial.C, ['term:c:3', 12345]);
  assert.equal(initial['C++'][1], 0);
  assert.equal(new Set(Object.values(initial).map(([id]) => id)).size, 3);
});

test('Again returns after two other cards, retries past the daily limit, and blocks stale ratings', () => {
  const now = new Date(2025, 5, 5, 10).getTime();
  const others = Array.from({length: 20}, (_, i) => ({...card, id: 'other-' + i, state: defaultCardState()}));
  const first = {...card, state: defaultCardState()};
  let revision = rateRevision(empty, first, 'again', now);
  const failed = {...first, state: revision.cards[first.id]};
  assert.equal(dailyDeck([failed, ...others], 1, now)[2].id, first.id);
  for (const [i, other] of others.slice(0, 19).entries()) revision = rateRevision(revision, other, 'good', now + i + 1);
  assert.deepEqual(
    dailyDeck([failed, others[19]], 20, now + 20).map(card => card.id),
    [first.id],
  );
  const recalled = rateRevision(revision, failed, 'good', now + 21);
  assert.equal(recalled.cards[first.id].lastRating, 'good');
  assert.equal(reviewedToday(recalled.cards, now + 21), 20);
  assert.equal(rateRevision(recalled, failed, 'again', now + 22), recalled);
});

test('archived quiz options survive replacement and mastery waits for all missed cards', () => {
  const now = new Date(2025, 5, 5, 10).getTime();
  const missed = {...quiz, answers: [1, 1]};
  const parts = quizMissParts('english', entries, missed, {}, now);
  const archive = Object.fromEntries(parts.map(([, item]) => [item.key, item]));
  const initial = {...empty, weakTopics: recordQuizWeakTopics({}, entries, missed, now)};
  const load = revision =>
    buildFlashcards({entries, archive, revision, quizResult: {graded: false, questions: []}, language: 'english'});
  const firstDeck = load(initial);
  const [a, b] = firstDeck.filter(card => card.sourceType === 'quiz-miss');
  assert.deepEqual(a.options, ['Yes', 'No']);
  assert.match(exportAnkiTsv([a]), /A\) Yes<br>B\) No/);
  let revision = rateRevision(initial, firstDeck[0], 'easy', now + 1);
  assert.equal(listWeakTopics(revision).length, 1);
  revision = rateRevision(revision, a, 'good', now + 2);
  assert.equal(listWeakTopics(revision).length, 1);
  revision = rateRevision(revision, b, 'easy', now + 3);
  assert.deepEqual(listWeakTopics(revision), []);
  assert.equal(load(revision).find(card => card.id === a.id).weak, false);
});

test('saved quiz archive is loaded for the selected language after quiz replacement', async () => {
  const {buildLectureNotes} = await import('../../src/extension/backend/study/library-data.ts');
  const parts = [
    ...quizMissParts('english', entries, quiz),
    ['practice:english:quiz', {graded: false, questions: []}],
    ['notes:hinglish:0', {first: 3, last: 3, topics: entries[0].topics}],
  ];
  const records = parts.map(([part, value]) => ({part, value, videoId: 'lecture'}));
  const english = buildLectureNotes('lecture', records, 'english');
  assert.equal(english.language, 'english');
  const deck = buildFlashcards(english);
  assert.equal(deck[0].front, 'A?');
  assert.equal(deck[0].language, 'english');
  assert.deepEqual(buildLectureNotes('lecture', records, 'hinglish').archive, {});
});

test('Transformer is asked as a question in both languages while retaining the original schedule and Anki prompt', () => {
  const entries = [
    {
      start: 14,
      chapter: {title: 'Introduction'},
      topics: [
        {
          heading: 'Course Overview',
          explanation: 'Today we will cover the topics in the syllabus.',
          terms: [
            {term: 'Transformer', meaning: 'A model architecture built around attention.'},
            {term: 'Attention', meaning: 'Attention'},
            {term: 'Token', meaning: '  '},
          ],
        },
      ],
    },
  ];
  const id = 'term:transformer:14';
  const revision = {cards: {[id]: {...defaultCardState(), dueAt: 12345}}};
  for (const [language, question] of [
    ['hinglish', 'Transformer kya hai?'],
    ['english', 'What does “Transformer” mean?'],
  ]) {
    const deck = buildFlashcards({entries, revision, language});
    assert.deepEqual(
      deck.map(card => card.front),
      [question],
    );
    assert.equal(deck[0].id, id);
    assert.equal(deck[0].state.dueAt, 12345);
    assert.equal(deck[0].back, 'A model architecture built around attention.');
    assert.equal(exportAnkiTsv(deck).split('\n')[3].split('\t')[0], question);
  }
});

test('diagram prompts ask about a named step or alternative and leave out generic step labels', () => {
  const entries = [
    {
      start: 20,
      topics: [
        {
          heading: 'How do attention masks work?',
          explanation: 'A mask controls which positions can be used.',
          diagram: {
            kind: 'comparison',
            steps: [
              {label: 'Causal mask', detail: 'Blocks access to future positions.'},
              {label: 'Step 2', detail: 'Some detail.'},
            ],
          },
        },
      ],
    },
  ];
  const cards = buildFlashcards({entries, language: 'english'});
  assert.equal(cards.length, 2);
  assert.equal(cards[0].front, 'How do attention masks work?');
  assert.equal(cards[1].front, 'What distinguishes “Causal mask”?');
  assert.equal(cards[1].back, 'Blocks access to future positions.');
});

test('shared quiz scoring uses the current questions and treats missing answers as unanswered', async () => {
  const {getQuizProgress} = await import('../../src/extension/backend/domain/practice.ts');
  const questions = [{correctIndex: 0}, {correctIndex: 2}, {correctIndex: 1}];
  assert.deepEqual(getQuizProgress(questions, [0, null, 0, 3]), {answered: 2, score: 1, percent: 33});
  assert.deepEqual(getQuizProgress([], []), {answered: 0, score: 0, percent: 0});
});

test('newlyResolvedTopics lists only topics that went from open to resolved', () => {
  const open = {key: 'a', resolved: false, lastMissedAt: 50};
  const before = {
    a: open,
    b: {key: 'b', resolved: true, lastMissedAt: 10},
    c: {key: 'c', resolved: false, lastMissedAt: 70},
  };
  const after = {...before, a: {...open, resolved: true}, d: {key: 'd', resolved: true, lastMissedAt: 90}};
  assert.deepEqual(newlyResolvedTopics(before, after), [{topicKey: 'a', missedAt: 50}]);
  assert.deepEqual(newlyResolvedTopics(before, before), []);
  assert.deepEqual(newlyResolvedTopics(undefined, after), []);
});

test('a rating before an exam brings the card back by the exam eve, without changing its box', () => {
  const now = new Date(2026, 11, 8, 12).getTime();
  const examDay = '2026-12-12'; // Saturday; the eve is Friday 11 December.
  const eve = new Date(2026, 11, 11).getTime();
  const seen = {
    ...defaultCardState(),
    intervalDays: 7,
    reps: 3,
    lastReviewedAt: now - 7 * 86_400_000,
    dueAt: now - 1000,
    lastRating: 'good',
  };
  const revision = {cards: {[card.id]: seen}, weakTopics: {}};
  const plain = rateRevision(revision, card, 'good', now).cards[card.id];
  const capped = rateRevision(revision, card, 'good', now, examDay).cards[card.id];
  assert.ok(plain.dueAt > eve, 'without an exam the card would come back after it');
  assert.equal(capped.dueAt, eve);
  assert.equal(capped.intervalDays, plain.intervalDays, 'the Leitner box is unchanged');
  // "Again" is due tomorrow anyway; an exam already over changes nothing.
  assert.equal(
    rateRevision(revision, card, 'again', now, examDay).cards[card.id].dueAt,
    rateRevision(revision, card, 'again', now).cards[card.id].dueAt,
  );
  assert.equal(rateRevision(revision, card, 'good', now, '2026-12-08').cards[card.id].dueAt, plain.dueAt);
});
