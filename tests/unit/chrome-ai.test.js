import test from 'node:test';
import assert from 'node:assert/strict';
import {
  askLectureWithNano,
  generateNotesWithNano,
  generatePracticeWithNano,
} from '../../src/extension/backend/platform/chrome-ai/prompt.ts';
import {explainSlideWithNano} from '../../src/extension/backend/platform/chrome-ai/vision.ts';
import {
  expandNoteWithChrome,
  proofreadTextWithChrome,
  rewriteTextWithChrome,
} from '../../src/extension/backend/platform/chrome-ai/writing-tools.ts';
import {
  detectLanguageWithChrome,
  translateCaptionsForNano,
  translateTextWithChrome,
} from '../../src/extension/backend/platform/chrome-ai/language.ts';
import {
  explainCapturedSlide,
  generateSectionNotes,
  transformStudyText,
  translateStudyText,
} from '../../src/extension/backend/platform/ai/client.ts';

test('generateNotesWithNano generates structured notes via LanguageModel and recovers out-of-range cues', async () => {
  globalThis.LanguageModel = {
    availability: async () => 'available',
    create: async () => ({
      prompt: async () =>
        JSON.stringify({
          topics: [
            {
              heading: 'Binary Search',
              explanation: 'Binary search halves the sorted array each step.',
              cue: 99,
              points: [{text: 'Time complexity is O(log n).', cue: 0}],
            },
          ],
        }),
      destroy: () => {},
    }),
  };
  try {
    const rows = [
      {start: 10, text: 'Binary search works on sorted arrays.'},
      {start: 20, text: 'Each comparison cuts the range in half.'},
    ];
    const topics = await generateNotesWithNano(rows, [], undefined, 'Searching', 'english');
    assert.equal(topics.length, 1);
    assert.equal(topics[0].heading, 'Binary Search');
    assert.equal(topics[0].caption.start, 10);
    assert.equal(topics[0].points[0].evidence.start, 10);
  } finally {
    delete globalThis.LanguageModel;
  }
});

test('generateNotesWithNano falls back to Summarizer API when LanguageModel throws', async () => {
  globalThis.LanguageModel = {
    availability: async () => 'available',
    create: async () => ({
      prompt: async () => {
        throw new Error('Malformed output');
      },
      destroy: () => {},
    }),
  };
  globalThis.Summarizer = {
    availability: async () => 'available',
    create: async () => ({
      summarize: async () => '- Stacks follow LIFO order.\n- Push and pop run in O(1) time.',
      destroy: () => {},
    }),
  };
  try {
    const rows = [
      {start: 5, text: 'Stacks are LIFO data structures.'},
      {start: 12, text: 'Push and pop happen at the top in constant time.'},
    ];
    const topics = await generateNotesWithNano(rows, [], undefined, 'Stacks', 'english');
    assert.equal(topics.length, 1);
    assert.match(topics[0].heading, /Stacks/);
    assert.equal(topics[0].explanation, 'Stacks follow LIFO order.');
    assert.equal(topics[0].points[0].text, 'Push and pop run in O(1) time.');
  } finally {
    delete globalThis.LanguageModel;
    delete globalThis.Summarizer;
  }
});

test('generatePracticeWithNano batches long topic lists and deduplicates quiz questions', async () => {
  let promptCalls = 0;
  globalThis.LanguageModel = {
    availability: async () => 'available',
    create: async () => ({
      prompt: async () => {
        promptCalls++;
        return JSON.stringify({
          questions: [
            {
              question: `Question from batch ${promptCalls}?`,
              source: 0,
              options: ['Option A', 'Option B', 'Option C', 'Option D'],
              correctIndex: 1,
              explanation: 'Option B is correct.',
            },
            {
              question: 'Duplicate question?',
              source: 0,
              options: ['1', '2', '3', '4'],
              correctIndex: 0,
              explanation: '1 is correct.',
            },
          ],
        });
      },
      destroy: () => {},
    }),
  };
  try {
    const topics = Array.from({length: 9}, (_, idx) => ({
      heading: `Topic ${idx + 1}`,
      explanation: `Explanation ${idx + 1}`,
      caption: {start: idx * 30, text: `Caption ${idx + 1}`},
      points: [{text: `Point ${idx + 1}`, evidence: {start: idx * 30, text: `Caption ${idx + 1}`}}],
    }));
    const questions = await generatePracticeWithNano('quiz', 'english', topics);
    assert.equal(promptCalls, 2);
    assert.equal(questions.length, 3);
  } finally {
    delete globalThis.LanguageModel;
  }
});

test('askLectureWithNano and generateSectionNotes route cleanly without Gemini key when Chrome AI is active', async () => {
  globalThis.chrome = {
    storage: {
      local: {get: async () => ({aiMode: 'auto'})},
      session: {get: async () => ({})},
    },
  };
  globalThis.LanguageModel = {
    availability: async () => 'available',
    create: async () => ({
      prompt: async input => {
        if (input.includes('"question"')) {
          return JSON.stringify({
            found: true,
            segments: [{text: 'Hashing gives O(1) average lookup.', cues: [0]}],
          });
        }
        return JSON.stringify({
          topics: [
            {
              heading: 'Hashing',
              explanation: 'Hash tables map keys to buckets.',
              cue: 0,
              points: [{text: 'Average lookup is O(1).', cue: 0}],
            },
          ],
        });
      },
      destroy: () => {},
    }),
  };
  try {
    const rows = [{start: 4, text: 'Hash tables provide O(1) average lookup.'}];
    const notes = await generateSectionNotes({rows, language: 'english'});
    assert.equal(notes[0].heading, 'Hashing');
    const answer = await askLectureWithNano('What is lookup time?', {captions: rows, language: 'english'});
    assert.equal(answer.found, true);
    assert.equal(answer.segments[0].cues[0].start, 4);
  } finally {
    delete globalThis.chrome;
    delete globalThis.LanguageModel;
  }
});

test('explainSlideWithNano and explainCapturedSlide analyze screenshot images with multimodal Prompt API', async () => {
  let receivedImage = false;
  globalThis.chrome = {
    storage: {
      local: {get: async () => ({aiMode: 'chrome'})},
      session: {get: async () => ({})},
    },
  };
  globalThis.LanguageModel = {
    availability: async () => 'available',
    create: async () => ({
      prompt: async messages => {
        const parts = Array.isArray(messages) ? messages[0]?.content : [];
        receivedImage = Array.isArray(parts) && parts.some(p => p.type === 'image' && p.value instanceof Blob);
        return 'The slide shows a **binary tree** with root node 10.';
      },
      destroy: () => {},
    }),
  };
  try {
    const tinyPng =
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
    const direct = await explainSlideWithNano(tinyPng, {language: 'english', context: 'Trees'});
    assert.equal(receivedImage, true);
    assert.match(direct, /binary tree/);
    const routed = await explainCapturedSlide({image: tinyPng, language: 'english'});
    assert.match(routed, /binary tree/);
  } finally {
    delete globalThis.chrome;
    delete globalThis.LanguageModel;
  }
});

test('Writer, Rewriter, and Proofreader APIs run natively when available and fall back to Prompt API', async () => {
  globalThis.Writer = {
    availability: async () => 'available',
    create: async () => ({write: async () => 'Expanded explanation via Writer API.', destroy: () => {}}),
  };
  globalThis.Rewriter = {
    availability: async () => 'available',
    create: async () => ({rewrite: async () => 'Concise text via Rewriter API.', destroy: () => {}}),
  };
  globalThis.Proofreader = {
    availability: async () => 'available',
    create: async () => ({
      proofread: async () => ({correctedInput: 'Fixed text via Proofreader API.'}),
      destroy: () => {},
    }),
  };
  try {
    assert.equal(await expandNoteWithChrome('Rough note'), 'Expanded explanation via Writer API.');
    assert.equal(await rewriteTextWithChrome('Long text', {style: 'shorter'}), 'Concise text via Rewriter API.');
    assert.equal(await proofreadTextWithChrome('teh note'), 'Fixed text via Proofreader API.');
  } finally {
    delete globalThis.Writer;
    delete globalThis.Rewriter;
    delete globalThis.Proofreader;
  }

  // Fallback to LanguageModel when Writer/Rewriter/Proofreader are absent.
  globalThis.chrome = {
    storage: {
      local: {get: async () => ({aiMode: 'chrome'})},
      session: {get: async () => ({})},
    },
  };
  globalThis.LanguageModel = {
    availability: async () => 'available',
    create: async () => ({prompt: async input => `Fallback: ${input}`, destroy: () => {}}),
  };
  try {
    const out = await transformStudyText({text: 'draft note', action: 'proofread', language: 'english'});
    assert.equal(out, 'Fallback: draft note');
  } finally {
    delete globalThis.chrome;
    delete globalThis.LanguageModel;
  }
});

test('LanguageDetector and Translator detect caption language, pre-translate captions, and route section translations', async () => {
  globalThis.chrome = {
    storage: {
      local: {get: async () => ({aiMode: 'chrome'})},
      session: {get: async () => ({})},
    },
  };
  globalThis.LanguageDetector = {
    availability: async () => 'available',
    create: async () => ({
      detect: async () => [{detectedLanguage: 'es', confidence: 0.96}],
      destroy: () => {},
    }),
  };
  globalThis.Translator = {
    availability: async () => 'available',
    create: async ({sourceLanguage, targetLanguage}) => ({
      translate: async text => `[${sourceLanguage}->${targetLanguage}] ${text}`,
      destroy: () => {},
    }),
  };
  try {
    const detected = await detectLanguageWithChrome('Hola clase, hoy vamos a estudiar algoritmos.');
    assert.equal(detected?.language, 'es');

    const translatedRows = await translateCaptionsForNano([{start: 14, text: 'Hola algoritmos'}], 'en');
    assert.deepEqual(translatedRows, [{start: 14, text: '[es->en] Hola algoritmos'}]);

    const noteOut = await translateStudyText({text: 'Binary search', targetLanguage: 'es', sourceLanguage: 'en'});
    assert.equal(noteOut, '[en->es] Binary search');

    // Direct call with detected source
    const autoOut = await translateTextWithChrome('Hola mundo', {targetLanguage: 'en'});
    assert.equal(autoOut, '[es->en] Hola mundo');
  } finally {
    delete globalThis.chrome;
    delete globalThis.LanguageDetector;
    delete globalThis.Translator;
  }
});
