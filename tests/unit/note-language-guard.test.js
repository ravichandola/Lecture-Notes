import test from 'node:test';
import assert from 'node:assert/strict';
import {detectNoteLanguage, matchesNoteLanguage} from '../../src/extension/backend/domain/languages.ts';
import {generateSectionNotes} from '../../src/extension/backend/platform/ai/client.ts';

const SAMPLES = {
  english:
    'Every item in an array has a position called its index. Indexes start at zero, so the first element is `arr[0]`.',
  hinglish:
    'Array mein har item ki ek position hoti hai. Us position ko index kehte hain aur ye zero se start hota hai.',
  hindi: 'Array में हर item की एक position होती है। उस position को index कहते हैं और यह zero से शुरू होता है।',
};

test('note language detector tells English, Hinglish and Hindi apart and never judges tiny text', () => {
  for (const [language, text] of Object.entries(SAMPLES)) assert.equal(detectNoteLanguage(text), language);
  assert.equal(
    detectNoteLanguage(
      'React hooks ka use state manage karne ke liye hota hai. useState aur useEffect sabse common hooks hain.',
    ),
    'hinglish',
  );
  assert.equal(detectNoteLanguage('`useEffect(() => {}, [deps])`'), 'unknown', 'code alone is not prose');
  assert.equal(detectNoteLanguage('Array index'), 'unknown');
  assert.ok(matchesNoteLanguage('Array index', 'hindi'), 'unknown passes');
  assert.ok(!matchesNoteLanguage(SAMPLES.english, 'hindi'));
  assert.ok(!matchesNoteLanguage(SAMPLES.english, 'hinglish'));
  assert.ok(matchesNoteLanguage(SAMPLES.hinglish, 'hinglish'));
});

function geminiReply(explanation) {
  return {
    ok: true,
    status: 200,
    headers: {get: () => null},
    json: async () => ({
      candidates: [
        {
          content: {
            parts: [
              {
                text: JSON.stringify({
                  topics: [{heading: 'Array index', explanation, cue: 0, points: [{text: explanation, cue: 0}]}],
                }),
              },
            ],
          },
        },
      ],
    }),
  };
}

function withGemini(replies, run) {
  const prompts = [];
  globalThis.chrome = {storage: {local: {get: async () => ({aiMode: 'gemini'})}, session: {get: async () => ({})}}};
  globalThis.fetch = async (_url, init) => {
    prompts.push(String(init?.body ?? ''));
    return geminiReply(replies[Math.min(prompts.length - 1, replies.length - 1)]);
  };
  return run(prompts).finally(() => {
    delete globalThis.chrome;
  });
}

test('notes that come back in the wrong language are retried once with an explicit correction', async () => {
  await withGemini([SAMPLES.english, SAMPLES.hindi], async prompts => {
    const rows = [{start: 0, text: 'Every item in an array has a position called its index.'}];
    const topics = await generateSectionNotes({geminiKey: 'k', rows, language: 'hindi'});
    assert.equal(prompts.length, 2, 'one retry');
    assert.match(prompts[0], /Output language: Hindi/);
    assert.match(prompts[0], /outputLanguage\W+Hindi/);
    assert.match(prompts[1], /previous answer was not written in Hindi/);
    assert.equal(detectNoteLanguage(topics[0].explanation), 'hindi');
  });
});

test('correct-language notes are not retried, and a failed retry keeps the first notes rather than losing them', async () => {
  await withGemini([SAMPLES.hinglish], async prompts => {
    await generateSectionNotes({geminiKey: 'k', rows: [{start: 0, text: 'x'}], language: 'hinglish'});
    assert.equal(prompts.length, 1);
  });
  await withGemini([SAMPLES.english, SAMPLES.english], async prompts => {
    const topics = await generateSectionNotes({geminiKey: 'k', rows: [{start: 0, text: 'x'}], language: 'hinglish'});
    assert.equal(prompts.length, 2, 'retried once, never loops');
    assert.equal(topics.length, 1, 'notes are kept');
  });
});

test('Chrome built-in AI writes Hindi notes in English and translates them on-device, without a language retry', async () => {
  const prompts = [];
  const translated = [];
  globalThis.chrome = {storage: {local: {get: async () => ({aiMode: 'chrome'})}, session: {get: async () => ({})}}};
  globalThis.LanguageModel = {
    availability: async () => 'available',
    create: async () => ({
      prompt: async input => {
        prompts.push(input);
        return JSON.stringify({
          topics: [
            {
              heading: 'Array index',
              explanation: SAMPLES.english,
              cue: 0,
              points: [{text: 'Indexes start at zero.', cue: 0}],
            },
          ],
        });
      },
      destroy() {},
    }),
  };
  globalThis.Translator = {
    availability: async ({targetLanguage}) => (targetLanguage === 'hi' ? 'available' : 'unavailable'),
    create: async ({sourceLanguage, targetLanguage}) => ({
      translate: async text => {
        translated.push([sourceLanguage, targetLanguage, text]);
        return 'हिन्दी: ' + text;
      },
      destroy() {},
    }),
  };
  try {
    const rows = [{start: 0, text: 'Every item in an array has a position called its index.'}];
    const topics = await generateSectionNotes({rows, language: 'hindi'});
    assert.equal(prompts.length, 1, 'one on-device prompt, no retry');
    assert.ok(translated.every(([from, to]) => from === 'en' && to === 'hi'));
    assert.match(topics[0].heading, /^हिन्दी: /);
    assert.match(topics[0].explanation, /^हिन्दी: /);
    assert.match(topics[0].points[0].text, /^हिन्दी: /);

    prompts.length = 0;
    await generateSectionNotes({rows, language: 'hinglish'});
    assert.equal(prompts.length, 1, 'English output on Chrome AI is not retried');
  } finally {
    delete globalThis.chrome;
    delete globalThis.LanguageModel;
    delete globalThis.Translator;
  }
});
