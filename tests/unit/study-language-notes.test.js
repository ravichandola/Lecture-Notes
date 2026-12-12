import test from 'node:test';
import assert from 'node:assert/strict';
import {generateLanguageNotes, planLanguageNotes} from '../../src/extension/ui/features/study/language-notes.ts';

const topic = heading => ({heading, explanation: heading + ' explained.', caption: {start: 0}, points: []});
const rows = Array.from({length: 24}, (_, i) => ({start: i * 10, duration: 10, text: 'Caption line ' + i}));
const records = [
  {videoId: 'v', part: 'progress', value: {title: 'L', duration: 600, watchedThrough: 240, chapters: []}},
  {videoId: 'v', part: 'rows', value: rows},
  {videoId: 'v', part: 'notes:hinglish:0', value: {first: 0, last: 50, topics: [topic('Pehla')]}},
  {videoId: 'v', part: 'notes:hinglish:60', value: {first: 60, last: 110, topics: [topic('Doosra')]}},
  {videoId: 'v', part: 'notes:hinglish:120', value: {first: 120, last: 170, topics: [topic('Teesra')]}},
  {videoId: 'v', part: 'notes:hindi:60', value: {first: 60, last: 110, topics: [topic('दूसरा')]}},
  {videoId: 'v', part: 'notes:hindi:120', value: {first: 120, last: 170, topics: []}},
];

test('plan targets sections studied in another language that have no notes in the chosen one', () => {
  const plan = planLanguageNotes(records, 'hindi');
  assert.deepEqual(
    plan.missing.map(s => s.id),
    [0],
    '60 already exists; 120 was deliberately skipped',
  );
  assert.equal(plan.sourceLanguage, 'hinglish');
  assert.ok(plan.missing[0].rows.length > 0 && plan.missing[0].rows.every(r => r.start < 60));
  assert.deepEqual(
    planLanguageNotes(records, 'english').missing.map(s => s.id),
    [0, 60, 120],
  );
  assert.deepEqual(planLanguageNotes(records, 'hinglish').missing, [], 'nothing to do in the studied language');
});

test('sections without saved captions are counted, not attempted', () => {
  const plan = planLanguageNotes(
    records.filter(r => r.part !== 'rows'),
    'english',
  );
  assert.equal(plan.missing.length, 0);
  assert.equal(plan.withoutCaptions, 3);
});

test('generation saves each section in the panel format, in order, and reports progress', async () => {
  const plan = planLanguageNotes(records, 'english');
  const saved = [];
  const progress = [];
  const seenHeadings = [];
  await generateLanguageNotes({
    language: 'english',
    plan,
    signal: new AbortController().signal,
    concurrency: 1,
    generate: async (section, previous) => {
      seenHeadings.push([...previous]);
      return [topic('EN ' + section.id)];
    },
    save: async record => {
      saved.push(record);
    },
    onProgress: (done, total) => progress.push(done + '/' + total),
  });
  assert.deepEqual(
    saved.map(([part]) => part),
    ['notes:english:0', 'notes:english:60', 'notes:english:120'],
  );
  assert.deepEqual(Object.keys(saved[0][1]).sort(), ['first', 'last', 'signature', 'topics']);
  assert.deepEqual(progress, ['0/3', '1/3', '2/3', '3/3']);
  assert.deepEqual(seenHeadings[2], ['EN 0', 'EN 60'], 'later sections get earlier headings for continuity');
});

test('a failure stops the run and is rethrown; abort stops quietly', async () => {
  const plan = planLanguageNotes(records, 'english');
  const saved = [];
  await assert.rejects(
    generateLanguageNotes({
      language: 'english',
      plan,
      signal: new AbortController().signal,
      concurrency: 1,
      generate: async section => {
        if (section.id === 60) throw new Error('quota');
        return [topic('x')];
      },
      save: async record => {
        saved.push(record);
      },
      onProgress() {},
    }),
    /quota/,
  );
  assert.equal(saved.length, 1);

  const controller = new AbortController();
  const done = await generateLanguageNotes({
    language: 'english',
    plan,
    signal: controller.signal,
    concurrency: 1,
    generate: async () => {
      controller.abort();
      return [topic('x')];
    },
    save: async () => {
      throw new Error('must not save after abort');
    },
    onProgress() {},
  });
  assert.equal(done, 0);
});
