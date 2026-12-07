import test from 'node:test';
import assert from 'node:assert/strict';
import {
  KEYBOARD_SHORTCUTS,
  PLAYBACK_SPEEDS,
  clampTime,
  stepPlaybackSpeed,
} from '../src/features/player/player-helpers.ts';

test('player time clamping and playback speed stepping work across bounds', () => {
  assert.equal(clampTime(-5, 120), 0);
  assert.equal(clampTime(45, 120), 45);
  assert.equal(clampTime(200, 120), 120);
  assert.equal(clampTime(NaN, 120), 0);

  assert.equal(stepPlaybackSpeed(1, 1), 1.25);
  assert.equal(stepPlaybackSpeed(1, -1), 0.75);
  assert.equal(stepPlaybackSpeed(PLAYBACK_SPEEDS[0], -1), PLAYBACK_SPEEDS[0]);
  assert.equal(stepPlaybackSpeed(PLAYBACK_SPEEDS.at(-1), 1), PLAYBACK_SPEEDS.at(-1));
  assert.ok(KEYBOARD_SHORTCUTS.length >= 10);
});
