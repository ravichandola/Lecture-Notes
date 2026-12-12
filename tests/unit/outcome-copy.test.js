import test from 'node:test';
import assert from 'node:assert/strict';
import {ACHIEVEMENT_IDS, RANKS} from '../../src/extension/backend/domain/gamification/index.ts';
import {DEFAULT_COPY, MAX_TOASTS, toastsFor} from '../../src/extension/ui/common/fx/outcome-copy.ts';

const titles = outcomes => toastsFor(outcomes).map(t => t.eyebrow + ': ' + t.title);

test('every rank and achievement has words', () => {
  for (const {id} of RANKS) assert.ok(DEFAULT_COPY.ranks[id], id);
  for (const id of ACHIEVEMENT_IDS)
    assert.ok(DEFAULT_COPY.achievements[id].title && DEFAULT_COPY.achievements[id].detail, id);
  assert.deepEqual(
    Object.keys(DEFAULT_COPY.achievements).sort(),
    [...ACHIEVEMENT_IDS].sort(),
    'no copy for retired ids',
  );
});

test('xp, mastery, broken streaks and freezes never toast', () => {
  assert.deepEqual(
    toastsFor([
      {kind: 'xp', amount: 5},
      {kind: 'mastery', amount: 2},
      {kind: 'streak-broken', lost: 4},
      {kind: 'freeze-earned', freezes: 1},
    ]),
    [],
  );
});

test('the biggest moments win, capped at two toasts', () => {
  const outcomes = [
    {kind: 'xp', amount: 80},
    {kind: 'quest-complete', quest: 'fix'},
    {kind: 'chest', amount: 30},
    {kind: 'goal-met'},
    {kind: 'streak-up', current: 4},
    {kind: 'level-up', level: 3},
    {kind: 'achievement', id: 'perfect-day'},
    {kind: 'rank-up', rank: 'r2'},
  ];
  assert.equal(toastsFor(outcomes).length, MAX_TOASTS);
  assert.deepEqual(titles(outcomes), ['New rank: Retainer', 'Level up: You reached level 3']);
  assert.deepEqual(
    toastsFor(outcomes, DEFAULT_COPY, 10).map(t => t.eyebrow),
    ['New rank', 'Level up', 'All quests done', 'Daily goal met', 'Achievement unlocked', 'Quest complete'],
  );
});

test('the daily goal reports the streak; a freeze save replaces it', () => {
  assert.deepEqual(titles([{kind: 'goal-met'}, {kind: 'streak-up', current: 1}]), ['Daily goal met: 1 day streak']);
  assert.deepEqual(
    titles([{kind: 'goal-met'}, {kind: 'streak-saved', freezesUsed: 2}, {kind: 'streak-up', current: 9}]),
    ['Streak saved: A freeze covered 2 missed days'],
  );
  assert.deepEqual(titles([{kind: 'streak-repaired', current: 12}]), ['Streak repaired: 12 days and counting']);
});

test('a theme can rename ranks and quests', () => {
  const copy = {
    ...DEFAULT_COPY,
    ranks: {...DEFAULT_COPY.ranks, r1: 'Sapling'},
    quests: {...DEFAULT_COPY.quests, recall: 'Water the roots'},
  };
  assert.deepEqual(
    toastsFor(
      [
        {kind: 'rank-up', rank: 'r1'},
        {kind: 'quest-complete', quest: 'recall'},
      ],
      copy,
    ).map(t => t.title),
    ['Sapling', 'Water the roots'],
  );
});
