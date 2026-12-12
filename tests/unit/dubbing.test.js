import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DUB_DUCK_LEVEL,
  MAX_SPEECH_RATE,
  MIN_SPEECH_RATE,
  buildDubCues,
  dubSpeechRate,
  normalizeDuckLevel,
  dubCueIndexAt,
  nextDubAction,
  packNumberedLines,
  pendingTranslationIndexes,
  unpackNumberedLines,
} from '../../src/extension/backend/domain/dubbing.ts';
import {pickHindiVoice} from '../../src/extension/backend/platform/tts/hindi-speech.ts';
import {
  createHindiTranslator,
  HindiTranslatorUnavailableError,
} from '../../src/extension/backend/platform/translate/hindi-translator.ts';

const rows = [
  {start: 0, text: 'An array stores'},
  {start: 1.5, text: 'items in order.'},
  {start: 3, text: 'Each item has'},
  {start: 4.2, text: 'an index.'},
  {start: 10, text: 'Next topic'},
];

test('buildDubCues merges caption fragments into sentences', () => {
  const cues = buildDubCues(rows, 20);
  assert.deepEqual(
    cues.map(cue => cue.text),
    ['An array stores items in order.', 'Each item has an index.', 'Next topic'],
  );
  assert.deepEqual(
    cues.map(cue => cue.start),
    [0, 3, 10],
  );
  assert.equal(cues[0].end, 3);
  assert.equal(cues[1].end, 10);
  assert.equal(cues[2].end, 15);
});

test('buildDubCues splits on long gaps and caps line length', () => {
  const gap = buildDubCues([
    {start: 0, text: 'first part'},
    {start: 6, text: 'second part'},
  ]);
  assert.equal(gap.length, 2);
  const long = buildDubCues(
    Array.from({length: 20}, (_, i) => ({start: i, text: 'word '.repeat(5).trim()})),
    0,
    {maxChars: 60},
  );
  assert.ok(long.every(cue => cue.text.length < 60));
});

test('dubCueIndexAt finds the active cue', () => {
  const cues = buildDubCues(rows, 20);
  assert.equal(dubCueIndexAt(cues, 0.5), 0);
  assert.equal(dubCueIndexAt(cues, 3), 1);
  assert.equal(dubCueIndexAt(cues, 12), 2);
  assert.equal(dubCueIndexAt(cues, 16), -1);
  assert.equal(dubCueIndexAt([], 1), -1);
});

test('dubSpeechRate stays calm and follows the video speed only within a narrow band', () => {
  assert.equal(dubSpeechRate(1), 1);
  assert.equal(dubSpeechRate(1.1), 1.1);
  assert.equal(dubSpeechRate(2), MAX_SPEECH_RATE);
  assert.equal(dubSpeechRate(0.5), MIN_SPEECH_RATE);
  assert.equal(dubSpeechRate(Number.NaN), 1);
});

test('nextDubAction speaks every line in full and holds the video instead of rushing or cutting', () => {
  const cues = buildDubCues(rows, 20);
  const all = () => true;
  assert.deepEqual(nextDubAction({cues, time: 0.2, lastStarted: -1, speakingIndex: -1, isTranslated: all}), {
    type: 'speak',
    index: 0,
  });
  assert.deepEqual(nextDubAction({cues, time: 1, lastStarted: 0, speakingIndex: 0, isTranslated: all}), {type: 'none'});
  // Next line arrives while the previous one is still being spoken: the video waits for the voice.
  assert.deepEqual(nextDubAction({cues, time: 3.1, lastStarted: 0, speakingIndex: 0, isTranslated: all}), {
    type: 'hold',
    reason: 'voice',
  });
  assert.deepEqual(nextDubAction({cues, time: 9, lastStarted: 0, speakingIndex: 0, isTranslated: all}), {
    type: 'hold',
    reason: 'voice',
  });
  // Previous line done: the waiting line starts, however late.
  assert.deepEqual(nextDubAction({cues, time: 3.1, lastStarted: 0, speakingIndex: -1, isTranslated: all}), {
    type: 'speak',
    index: 1,
  });
  // Line not translated yet: the video waits for the translation.
  assert.deepEqual(nextDubAction({cues, time: 0.2, lastStarted: -1, speakingIndex: -1, isTranslated: () => false}), {
    type: 'hold',
    reason: 'translation',
  });
  // Gaps and the end never hold.
  assert.deepEqual(nextDubAction({cues, time: 16, lastStarted: 2, speakingIndex: 2, isTranslated: all}), {
    type: 'none',
  });
});

test('pendingTranslationIndexes looks ahead from the playhead and skips done lines', () => {
  const cues = buildDubCues(rows, 20);
  assert.deepEqual(
    pendingTranslationIndexes(cues, 0, () => false),
    [0, 1, 2],
  );
  assert.deepEqual(
    pendingTranslationIndexes(cues, 0, index => index === 0),
    [1, 2],
  );
  assert.deepEqual(
    pendingTranslationIndexes(cues, 3.2, () => false, {batchSize: 1}),
    [1],
  );
  assert.deepEqual(
    pendingTranslationIndexes(cues, 16, () => false),
    [],
  );
});

test('numbered line packing round-trips and rejects mismatched replies', () => {
  const packed = packNumberedLines(['one  line', 'two']);
  assert.equal(packed, '[1] one line\n[2] two');
  assert.deepEqual(unpackNumberedLines('[1] एक\n[2] दो', 2), ['एक', 'दो']);
  assert.deepEqual(unpackNumberedLines('2. दो\n1. एक', 2), ['एक', 'दो']);
  assert.equal(unpackNumberedLines('[1] एक', 2), null);
});

test('normalizeDuckLevel keeps known levels and defaults the rest', () => {
  assert.equal(normalizeDuckLevel(0), 0);
  assert.equal(normalizeDuckLevel(0.3), 0.3);
  assert.equal(normalizeDuckLevel(0.42), DUB_DUCK_LEVEL);
  assert.equal(normalizeDuckLevel('0.5'), DUB_DUCK_LEVEL);
});

test('pickHindiVoice prefers a Google hi-IN voice', () => {
  const voices = [
    {lang: 'en-US', name: 'Samantha'},
    {lang: 'hi-IN', name: 'Lekha'},
    {lang: 'hi-IN', name: 'Google हिन्दी'},
  ];
  assert.equal(pickHindiVoice(voices)?.name, 'Google हिन्दी');
  assert.equal(pickHindiVoice(voices.slice(0, 2))?.name, 'Lekha');
  assert.equal(pickHindiVoice([{lang: 'en-GB', name: 'Daniel'}]), null);
  assert.equal(pickHindiVoice([{lang: 'hif', name: 'Fiji Hindi?'}]), null);
  assert.equal(pickHindiVoice(voices, 'Lekha')?.name, 'Lekha');
  assert.equal(pickHindiVoice(voices, 'Removed voice')?.name, 'Google हिन्दी');
  assert.equal(pickHindiVoice(voices, 'Samantha')?.name, 'Google हिन्दी');
});

test('createHindiTranslator passes Hindi captions through and reports when no engine exists', async () => {
  const passthrough = await createHindiTranslator('यह एक हिन्दी वाक्य है जो पहले से हिन्दी में है');
  assert.equal(passthrough.engine, 'passthrough');
  assert.deepEqual(await passthrough.translate(['नमस्ते']), ['नमस्ते']);
  await assert.rejects(createHindiTranslator('This lecture is in English'), HindiTranslatorUnavailableError);
});
