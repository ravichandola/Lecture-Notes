import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanRows,
  makeSections,
  parseTime,
  rowsFromCaptionPayload,
  sectionAt,
  timestamp,
} from '../../src/extension/backend/domain/transcript.ts';
import {filterExportEntries, markdownNotes} from '../../src/extension/ui/features/exports/notes-export.ts';
import {
  buildAnkiCards,
  buildFlashcards,
  exportAnkiTsv,
  recordQuizWeakTopics,
  scheduleCard,
  updateWeakTopicOnReview,
} from '../../src/extension/backend/study/revision.ts';
import {buildLibraryZipBlob, buildNotionZipBlob} from '../../src/extension/ui/features/exports/export-packages.ts';
import {buildSuggestedQuestions, retrieveLectureContext} from '../../src/extension/ui/features/study/ask-retrieval.ts';

test('transcript parsing supports Devanagari digits, XML srv, and JSON captions', () => {
  assert.equal(parseTime('१:०५:३०'), 3930);
  assert.equal(parseTime('12:04'), 724);
  assert.equal(timestamp(3930), '1:05:30');

  const xml =
    '<transcript><text start="1.5" dur="2">Hello world.</text><text start="2.0" dur="3">[Music]</text><text start="6.0" dur="3">Binary &amp; Linear Search</text></transcript>';
  const fromXml = rowsFromCaptionPayload(xml);
  assert.equal(fromXml.length, 2);
  assert.equal(fromXml[1].text, 'Binary & Linear Search');

  const json3 = {
    events: [
      {tStartMs: 0, dDurationMs: 2000, segs: [{utf8: 'First part'}]},
      {tStartMs: 1200, dDurationMs: 2000, segs: [{utf8: 'continues here.'}]},
      {tStartMs: 5000, dDurationMs: 1500, segs: [{utf8: '♪'}]},
    ],
  };
  const fromJson = rowsFromCaptionPayload(json3);
  assert.equal(fromJson.length, 1);
  assert.equal(fromJson[0].text, 'First part continues here.');
});

test('makeSections and sectionAt bucket captions along chapter boundaries (30s first, 60s later)', () => {
  const chapters = [
    {start: 0, end: 150, title: 'Intro'},
    {start: 150, end: Infinity, title: 'Deep Dive'},
  ];
  assert.equal(sectionAt(chapters, 45).start, 30);
  assert.equal(sectionAt(chapters, 45).limit, 90);
  assert.equal(sectionAt(chapters, 95).start, 90);
  assert.equal(sectionAt(chapters, 95).limit, 150);
  assert.equal(sectionAt(chapters, 155).start, 150);
  assert.equal(sectionAt([], 45).start, 30);
  assert.equal(sectionAt([], 45).limit, 60);

  const rows = cleanRows([
    {start: 5, text: 'A'},
    {start: 35, text: 'B'},
    {start: 95, text: 'C'},
    {start: 155, text: 'D'},
  ]);
  const secs = makeSections(rows, Infinity, chapters);
  assert.deepEqual(
    secs.map(s => s.start),
    [0, 30, 90, 150],
  );
});

test('export filters, Markdown, Anki TSV, and ZIP packages work end-to-end', async () => {
  const entries = [
    {
      id: 0,
      start: 0,
      end: 25,
      state: 'ready',
      chapter: {start: 0, end: 60, title: 'Basics'},
      frames: [],
      edits: {
        userLines: [{id: 'u1', afterTopic: 0, text: 'Remember O(1) lookup'}],
        ratings: {0: {rating: 'good'}, 1: {rating: 'bad', reason: 'unclear'}},
        locked: true,
      },
      topics: [
        {
          heading: 'Hash Map',
          explanation: '**Average** O(1) lookup.',
          caption: {start: 5, text: 'Hash map average O(1)'},
          points: [{text: 'Collision uses chaining.', evidence: {start: 10, text: 'chaining'}}],
          terms: [{term: 'Hash Function', meaning: 'Maps key to index.'}],
        },
        {
          heading: 'Weak Topic Example',
          explanation: 'Confusing draft',
          caption: {start: 20, text: 'Draft caption'},
          points: [],
        },
      ],
    },
  ];
  const filtered = filterExportEntries(entries, {excludeBad: true, includeUserNotes: true, includeScreenshots: false});
  assert.equal(filtered[0].topics.length, 1);
  const md = markdownNotes({id: 'vid1', title: 'DSA'}, filtered);
  assert.ok(md.includes('Hash Map'));
  assert.ok(md.includes('Remember O(1) lookup'));
  assert.ok(!md.includes('Weak Topic Example'));

  const quizResult = {
    graded: true,
    answers: [1],
    questions: [
      {
        question: 'Lookup time?',
        options: ['O(1)', 'O(n)', 'O(log n)', 'O(n^2)'],
        correctIndex: 0,
        explanation: 'Hash bucket',
        start: 5,
      },
    ],
  };
  const revision = {cards: {}, weakTopics: recordQuizWeakTopics({}, entries, quizResult)};
  assert.equal(Object.keys(revision.weakTopics).length, 1);

  const deck = buildFlashcards({videoId: 'vid1', entries, quizResult, revision, language: 'english'});
  assert.ok(deck.length >= 2);
  const reviewed = scheduleCard(deck[0].state, 'good', 1000);
  assert.ok(reviewed.dueAt > 1000);
  revision.weakTopics = updateWeakTopicOnReview(revision.weakTopics, deck[0], 'easy', 2000);

  const ankiCards = buildAnkiCards({
    videoId: 'vid1',
    lectureTitle: 'DSA',
    entries,
    quizResult,
    revision,
    language: 'english',
    quizStyle: 'cloze',
  });
  const tsv = exportAnkiTsv(ankiCards);
  assert.ok(tsv.includes('{{c1::O(1)}}'));

  const entriesWithShot = filtered.map((e, i) =>
    i === 0 ? {...e, frames: [{start: 12, image: 'data:image/jpeg;base64,/9j/4AAQ'}]} : e,
  );
  const notionZip = buildNotionZipBlob({id: 'vid1', title: 'DSA Lecture'}, entriesWithShot);
  assert.ok(notionZip.size > 100);
  const zipText = Buffer.from(await notionZip.arrayBuffer()).toString('latin1');
  assert.ok(zipText.includes('images/frame-12.jpg'), 'Notion ZIP includes relative frame image link and entry');
  const libZip = await buildLibraryZipBlob({
    lectures: [{videoId: 'vid1', title: 'DSA Lecture', watchedThrough: 25, chapters: []}],
    languages: ['english'],
    readLectureRecords: async () => [
      {part: 'notes:english:0', value: {topics: filtered[0].topics, first: 0, last: 25}},
    ],
  });
  assert.ok(libZip.blob.size > 100);
  assert.equal(libZip.count, 1);
});

test('Ask retrieval enforces spoiler boundary up to watchedThrough in follow scope', () => {
  const rows = [
    {start: 10, text: 'Hash tables store key value pairs quickly.'},
    {start: 300, text: 'Red black trees balance height in future section.'},
  ];
  const spoiler = retrieveLectureContext({
    question: 'Explain red black trees balance height',
    rows,
    entries: [],
    chapters: [],
    scope: 'follow',
    watchedThrough: 100,
  });
  assert.equal(spoiler.spoilerBlocked, true);
  assert.equal(spoiler.rows.length, 0);

  const allowed = retrieveLectureContext({
    question: 'How do hash tables store key value pairs?',
    rows,
    entries: [],
    chapters: [],
    scope: 'follow',
    watchedThrough: 100,
  });
  assert.equal(allowed.spoilerBlocked, false);
  assert.equal(allowed.rows.length, 1);
  assert.ok(
    buildSuggestedQuestions({
      chapter: {title: 'Trees'},
      entries: [{topics: [{heading: 'AVL', terms: [{term: 'Rotation'}]}]}],
      language: 'hinglish',
    }).length >= 3,
  );
});
