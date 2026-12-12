import test from 'node:test';
import assert from 'node:assert/strict';
import {
  boxOf,
  levelFor,
  levelProgress,
  levelStart,
  masteryFor,
  rankFor,
  rankProgress,
  transition,
} from '../../src/extension/backend/domain/gamification/index.ts';

test('levels start quick and get slower', () => {
  assert.deepEqual([0, 49, 50, 199, 200, 450].map(levelFor), [1, 1, 2, 2, 3, 4]);
  assert.deepEqual([1, 2, 3, 4].map(levelStart), [0, 50, 200, 450]);
  assert.deepEqual(levelProgress(125), {level: 2, into: 75, span: 150, ratio: 0.5});
});

test('ranks follow mastery thresholds', () => {
  assert.deepEqual([0, 49, 50, 199, 200, 600, 1500, 4000, 9999, 10000, 50000].map(rankFor), [
    'r0',
    'r0',
    'r1',
    'r1',
    'r2',
    'r3',
    'r4',
    'r5',
    'r5',
    'r6',
    'r6',
  ]);
  assert.deepEqual(rankProgress(125), {rank: 'r1', into: 75, span: 150, ratio: 0.5});
  assert.equal(rankProgress(20000).ratio, 1, 'top rank is full');
});

test('box moves match the Leitner scheduler', () => {
  assert.deepEqual([0, 1, 2, 3, 4, 8, 15, 16, 30].map(boxOf), [0, 1, 2, 2, 3, 4, 4, 5, 5]);
  const prev = box => ({intervalDays: [0, 1, 2, 4, 8, 16][box], reps: 1, lastReviewedAt: 1});
  assert.deepEqual(transition(null, 'good'), {from: 0, to: 1});
  assert.deepEqual(transition(null, 'easy'), {from: 0, to: 2});
  assert.deepEqual(transition(prev(3), 'again'), {from: 3, to: 1});
  assert.deepEqual(transition(prev(3), 'hard'), {from: 3, to: 3});
  assert.deepEqual(transition(prev(3), 'good'), {from: 3, to: 4});
  assert.deepEqual(transition(prev(4), 'easy'), {from: 4, to: 5});
  assert.deepEqual(transition(prev(5), 'good'), {from: 5, to: 5});
  assert.deepEqual(
    ['again', 'hard', 'good', 'easy'].map(r => masteryFor(r, 4)),
    [0, 0, 6, 6],
  );
});
