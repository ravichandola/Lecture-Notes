import test from 'node:test';
import assert from 'node:assert/strict';
import {installMockEnv} from './helpers/mock-env.js';

test('switching note language while paused generates notes in the new language', async () => {
  const requests = [];
  const headers = {get: () => null};
  const env = installMockEnv({
    videoId: 'langVid',
    duration: 300,
    time: 10,
    paused: false,
    cues: Array.from({length: 40}, (_, i) => ({
      start: i * 5,
      text: 'Arrays store items at numbered positions called indexes ' + i,
    })),
    geminiHandler: async (url, init) => {
      const body = String(init?.body ?? '');
      requests.push(
        body.includes('Devanagari')
          ? 'hindi'
          : body.includes('Roman Hinglish')
            ? 'hinglish'
            : body.includes('plain English')
              ? 'english'
              : 'other',
      );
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
                          heading: 'Arrays',
                          explanation: '**Index** is a position.',
                          cue: 0,
                          points: [{text: 'Indexes start at 0', cue: 0}],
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
    },
  });
  const store = await import('../../src/extension/ui/features/panel/panel-store.ts');
  const stop = store.startPanel();
  const tick = async ms => {
    env.triggerNav();
    await new Promise(r => setTimeout(r, ms));
  };
  // Watch ~2.5 minutes while playing so several sections are generated in the default language.
  for (let t = 10; t <= 160; t += 15) {
    env.state.time = t;
    await tick(40);
  }
  const before = requests.length;
  // Pause, then switch language — the common way users change it.
  env.state.paused = true;
  await tick(60);
  store.selectLanguage('hindi');
  for (let i = 0; i < 6; i++) await tick(60);
  const hindi = requests.slice(before).filter(r => r === 'hindi').length;
  assert.ok(
    hindi > 0,
    'Hindi notes should generate for already-watched sections after switching language while paused',
  );

  // Pausing must still stop live generation: advancing the paused clock never requests the unwatched section.
  const settled = requests.length;
  for (let i = 0; i < 4; i++) await tick(60);
  env.state.time = 200;
  for (let i = 0; i < 4; i++) await tick(60);
  const pausedLive = requests.length - settled;
  assert.ok(pausedLive <= 1, `no new live notes while paused (saw ${pausedLive})`);
  stop();
});
