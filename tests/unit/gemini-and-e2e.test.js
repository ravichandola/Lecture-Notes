import test from 'node:test';
import assert from 'node:assert/strict';
import {askLecture, generateNotes, generatePractice} from '../../src/extension/backend/platform/gemini.ts';
import {seekLecture} from '../../src/extension/backend/platform/youtube/player.ts';
import {captureFrame} from '../../src/extension/backend/platform/youtube/frames.ts';
import {installMockEnv} from './helpers/mock-env.js';

test('mocked Gemini validates notes, Ask cues, Practice, retries 503 silently, and humanizes 401/429', async () => {
  let calls = 0;
  const headers = {get: () => null};
  globalThis.fetch = async () => {
    calls++;
    if (calls === 1) return {ok: false, status: 503, headers};
    return {
      ok: true,
      status: 200,
      headers,
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    topics: [
                      {
                        heading: 'Stack Frames',
                        explanation: '**Call stack** stores active `frames`.',
                        cue: 0,
                        points: [
                          {text: 'Valid point', cue: 0},
                          {text: 'Hallucinated cue dropped', cue: 99},
                        ],
                      },
                    ],
                  }),
                },
              ],
            },
          },
        ],
      }),
    };
  };

  const rows = [{start: 5, text: 'Functions push stack frames on call.'}];
  const topics = await generateNotes('k', rows, [], new AbortController().signal, 'Stacks', 'hinglish');
  assert.equal(calls, 2);
  assert.equal(topics[0].points.length, 1);

  // Zero valid cues throws 'parse' vs intentional empty topics returns []
  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    headers,
    json: async () => ({candidates: [{content: {parts: [{text: JSON.stringify({topics: []})}]}}]}),
  });
  const intentionalEmpty = await generateNotes('k', rows, [], new AbortController().signal);
  assert.equal(intentionalEmpty.length, 0);

  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    headers,
    json: async () => ({
      candidates: [
        {
          content: {
            parts: [
              {
                text: JSON.stringify({
                  topics: [{heading: 'Hallucinated', explanation: 'None', cue: 88, points: []}],
                }),
              },
            ],
          },
        },
      ],
    }),
  });
  await assert.rejects(
    () => generateNotes('k', rows, [], new AbortController().signal),
    err => err.code === 'parse',
  );

  // Ask rejects invalid cues cleanly
  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    headers,
    json: async () => ({
      candidates: [
        {
          content: {
            parts: [
              {
                text: JSON.stringify({
                  found: true,
                  segments: [
                    {text: 'Real claim', cues: [0]},
                    {text: 'Fake claim', cues: [77]},
                  ],
                }),
              },
            ],
          },
        },
      ],
    }),
  });
  const askRes = await askLecture('k', 'What is pushed?', {language: 'hinglish', captions: rows});
  assert.equal(askRes.found, true);
  assert.equal(askRes.segments.length, 1);

  // Practice validates 4 distinct options & source cue
  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    headers,
    json: async () => ({
      candidates: [
        {
          content: {
            parts: [
              {
                text: JSON.stringify({
                  questions: [
                    {
                      question: 'Where are call frames stored?',
                      source: 0,
                      options: ['Call stack', 'Heap', 'Disk', 'GPU'],
                      correctIndex: 0,
                      explanation: 'Pushed onto call stack.',
                    },
                  ],
                }),
              },
            ],
          },
        },
      ],
    }),
  });
  const quiz = await generatePractice('k', 'quiz', 'english', topics, new AbortController().signal);
  assert.equal(quiz.length, 1);

  // Human error without leaking raw Google error
  globalThis.fetch = async () => ({
    ok: false,
    status: 400,
    headers,
    json: async () => ({error: {message: 'API key not valid. Please pass a valid API key.'}}),
  });
  await assert.rejects(
    () => generateNotes('bad', rows, [], new AbortController().signal),
    err => err.message.includes('Gemini API key looks invalid') && !err.message.includes('Please pass a valid'),
  );
});

test('a busy Gemini server (5xx) is retried with back-off, then explained without blaming the key', async () => {
  const headers = {get: () => null};
  const topics = [{heading: 'Stacks', explanation: 'Frames.', points: [], caption: {start: 5, text: 'x'}}];
  let calls = 0;
  globalThis.fetch = async () => {
    calls++;
    return {
      ok: false,
      status: 503,
      headers,
      json: async () => ({error: {message: 'The model is overloaded. Please try again later.'}}),
    };
  };
  const started = Date.now();
  await assert.rejects(
    () => generatePractice('k', 'interview', 'english', topics, new AbortController().signal),
    err =>
      err.code === 'network' &&
      err.status === 503 &&
      err.message.includes('error 503') &&
      err.message.includes('The model is overloaded') &&
      err.message.includes('Your API key is fine') &&
      !/retrying automatically/i.test(err.message),
  );
  assert.equal(calls, 3, 'tries three times before giving up');
  assert.ok(Date.now() - started >= 5900, 'waits 2 s, then 4 s');

  // Recovers on its own when the server comes back during the back-off.
  calls = 0;
  globalThis.fetch = async () => {
    calls++;
    if (calls < 3) return {ok: false, status: 500, headers, json: async () => ({})};
    return {
      ok: true,
      status: 200,
      headers,
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: JSON.stringify({
                    questions: [{question: 'What is a frame?', source: 0, answer: 'An active call record.'}],
                  }),
                },
              ],
            },
          },
        ],
      }),
    };
  };
  const questions = await generatePractice('k', 'interview', 'english', topics, new AbortController().signal);
  assert.equal(questions.length, 1);
  assert.equal(calls, 3);
});

test('REL-2: all transient patterns warn quietly across polls, seek, and capture; 5 polls triggers error + Self-check link', async () => {
  const warnings = [];
  const origWarn = console.warn;
  console.warn = (...args) => warnings.push(args.join(' '));

  const env = installMockEnv({
    videoId: 'rel2Vid',
    duration: 240,
    time: 40,
    cues: [{start: 0, text: 'Captions loaded.'}],
  });

  const store = await import('../../src/extension/ui/features/panel/panel-store.ts');
  const stop = store.startPanel();
  await new Promise(r => setTimeout(r, 60));

  const patterns = [
    'Frame with ID 0 was removed.',
    'No tab with id: 1.',
    'The tab was closed.',
    'Could not establish connection. Receiving end does not exist.',
    'Cannot access contents of the page.',
  ];

  // Polls 1..4 with transient errors show NO playbackError
  for (let i = 0; i < 4; i++) {
    env.state.throwNext = new Error(patterns[i]);
    env.triggerNav();
    await new Promise(r => setTimeout(r, 20));
    assert.equal(store.getSnapshot().playbackError, '', `poll ${i + 1} must stay silent`);
    if (i >= 2)
      assert.equal(store.getSnapshot().showSelfCheckHint, true, '3 consecutive fails triggers Self-check link');
  }

  // 5th consecutive failing poll triggers human error message + Self-check link
  env.state.throwNext = new Error(patterns[4]);
  env.triggerNav();
  await new Promise(r => setTimeout(r, 20));
  assert.equal(store.getSnapshot().playbackError, 'Could not read this YouTube tab.');
  assert.equal(store.getSnapshot().showSelfCheckHint, true);

  // Seek & screenshot capture handle transient executeScript errors silently
  for (const p of patterns) {
    env.state.throwNext = new Error(p);
    assert.equal(await seekLecture(1, 'rel2Vid', 10), false);
    assert.equal(await captureFrame(1, 1, 'rel2Vid'), null);
  }
  assert.ok(warnings.length >= patterns.length * 2, 'transient errors routed to console.warn');

  env.state.throwNext = null;
  stop();
  console.warn = origWarn;
});

test('REL-1 & REL-3 eligibility + Self-check 9 checks, 3s timeout, and sanitized report', async () => {
  const env = installMockEnv({
    videoId: 'secretVideo99',
    title: 'Confidential Title That Must Not Leak',
    duration: 300,
    time: 40,
    cues: [
      {start: 0, text: 'Secret spoken caption text.'},
      {start: 15, text: 'Second secret line.'},
    ],
    chapters: [
      {start: 0, title: 'Intro'},
      {start: 30, title: 'Core'},
    ],
  });

  const store = await import('../../src/extension/ui/features/panel/panel-store.ts');

  // Verify REL-3 eligibility boundaries: 2s after limit, 6s pause, or video end
  assert.equal(
    store.isSectionEligible(
      {id: 0, limit: 30, rows: [{start: 5}], end: 25},
      {scope: 'follow', ended: false, watchedThrough: 31, pausedAt: 0, activeBucket: 30, now: 10000},
    ),
    false,
  );
  assert.equal(
    store.isSectionEligible(
      {id: 0, limit: 30, rows: [{start: 5}], end: 25},
      {scope: 'follow', ended: false, watchedThrough: 32, pausedAt: 0, activeBucket: 30, now: 10000},
    ),
    true,
  );
  assert.equal(
    store.isSectionEligible(
      {id: 30, limit: 90, rows: [{start: 35}], end: 40},
      {scope: 'follow', ended: false, watchedThrough: 40, pausedAt: 4000, activeBucket: 30, now: 9500},
    ),
    false,
  );
  assert.equal(
    store.isSectionEligible(
      {id: 30, limit: 90, rows: [{start: 35}], end: 40},
      {scope: 'follow', ended: false, watchedThrough: 40, pausedAt: 4000, activeBucket: 30, now: 10000},
    ),
    true,
  );
  assert.equal(
    store.isSectionEligible(
      {id: 30, limit: 90, rows: [{start: 35}], end: 40},
      {scope: 'follow', ended: true, watchedThrough: 40, pausedAt: 0, activeBucket: 90, now: 10000},
    ),
    true,
  );
  // Real-time generation blocks while video is paused (unless ended)
  assert.equal(
    store.isSectionEligible(
      {id: 0, limit: 30, rows: [{start: 0}, {start: 6}], end: 6},
      {scope: 'all', ended: false, paused: true, watchedThrough: 10, pausedAt: 0, activeBucket: 0, now: 10000},
    ),
    false,
  );
  assert.equal(
    store.isSectionEligible(
      {id: 0, limit: 30, start: 0, end: 6, rows: [{start: 0}, {start: 6}]},
      {scope: 'follow', ended: false, paused: false, watchedThrough: 6, pausedAt: 0, activeBucket: 0, now: 10000},
    ),
    true,
  );
  // Paused: the live section waits, but already-watched sections can be (re)generated, e.g. in a new language.
  assert.equal(
    store.isSectionEligible(
      {id: 30, limit: 90, rows: [{start: 35}], end: 40},
      {scope: 'follow', ended: false, paused: true, watchedThrough: 40, pausedAt: 4000, activeBucket: 30, now: 20000},
    ),
    false,
  );
  assert.equal(
    store.isSectionEligible(
      {id: 0, limit: 30, rows: [{start: 5}], end: 25},
      {scope: 'follow', ended: false, paused: true, watchedThrough: 60, pausedAt: 4000, activeBucket: 30, now: 20000},
    ),
    true,
  );

  const stop = store.startPanel();
  await new Promise(r => setTimeout(r, 70));

  const report = await store.runSelfCheck({timeoutMs: 200});
  assert.equal(report.items.length, 9, 'all 9 Self-check probes returned');
  assert.ok(report.items.some(i => i.id === 'chapters' && i.status === 'ok'));

  // Privacy checks on copied report (AC5)
  const sanitizedDefault = store.formatSelfCheckReport(report);
  assert.ok(!sanitizedDefault.includes('secretVideo99'));
  assert.ok(!sanitizedDefault.includes('Confidential Title'));
  assert.ok(!sanitizedDefault.includes('Secret spoken caption'));
  assert.ok(!sanitizedDefault.includes('test-key'));
  assert.ok(sanitizedDefault.includes('Extension version:'));

  const withVid = store.formatSelfCheckReport(report, {includeVideoId: true});
  assert.ok(withVid.includes('Video ID: secretVideo99'));

  // Hanging probe times out without blocking other checks
  env.state.throwNext = null;
  const origExecute = globalThis.chrome.scripting.executeScript;
  globalThis.chrome.scripting.executeScript = () => new Promise(() => {});
  const timedReport = await store.runSelfCheck({timeoutMs: 60});
  assert.equal(timedReport.items.find(i => i.id === 'player')?.message, 'Timed out');
  assert.equal(
    timedReport.items.find(i => i.id === 'storage')?.status,
    'ok',
    'storage still checked when DOM probe hangs',
  );
  globalThis.chrome.scripting.executeScript = origExecute;

  stop();
});
