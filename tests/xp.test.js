import test from 'node:test';
import assert from 'node:assert/strict';
import {ACHIEVEMENTS, award, currentStreak, dayKey, emptyXp, levelFor, levelProgress, levelStart, normalizeXp, quizKey} from '../src/ui/fx/xp.ts';

const day = (d, h = 12) => new Date(2026, 11, d, h);

test('levels start quick and get slower', () => {
  assert.deepEqual([0, 49, 50, 199, 200, 450].map(levelFor), [1, 1, 2, 2, 3, 4]);
  assert.deepEqual([1, 2, 3, 4].map(levelStart), [0, 50, 200, 450]);
  assert.deepEqual(levelProgress(125), {level: 2, into: 75, span: 150, ratio: 0.5});
});

test('each action earns once: replays, regenerations and re-grades do not farm XP', () => {
  let s = emptyXp();
  const notes = {type: 'notes', videoId: 'v', language: 'hindi', sectionId: 60};
  let r = award(s, notes, day(1)); s = r.state;
  assert.equal(r.gained, 5);
  r = award(s, notes, day(1));
  assert.equal(r.gained, 0);
  assert.equal(r.state, s, 'unchanged state when nothing is earned');
  assert.equal(award(s, {...notes, language: 'english'}, day(1)).gained, 5, 'another language is new work');
  assert.equal(award(s, {type: 'milestone', videoId: 'v', milestone: 100}, day(1)).gained, 40);
  const quiz = {type: 'quiz', videoId: 'v', language: 'hindi', key: 'k', correct: 3, total: 6};
  s = award(s, quiz, day(1)).state;
  assert.equal(award(s, {...quiz, correct: 6}, day(1)).gained, 0, 're-grading the same quiz');
});

test('flashcards: once per card per day, capped daily', () => {
  let s = emptyXp();
  let total = 0;
  for (let i = 0; i < 50; i++) { const r = award(s, {type: 'flashcard', cardId: 'c' + i}, day(1)); s = r.state; total += r.gained; }
  assert.equal(total, 60, 'daily cap');
  assert.equal(s.counters.cards, 50, 'reviews still count toward achievements');
  assert.equal(award(s, {type: 'flashcard', cardId: 'c1'}, day(1)).gained, 0);
  assert.equal(award(s, {type: 'flashcard', cardId: 'c1'}, day(2)).gained, 2, 'next day the card counts again');
});

test('daily streak grows on consecutive days, resets after a gap, and reads 0 once broken', () => {
  let s = emptyXp();
  for (const [d, expected] of [[1, 1], [2, 2], [2, 2], [3, 3], [5, 1]]) {
    s = award(s, {type: 'notes', videoId: 'v', language: 'english', sectionId: d * 100 + s.seen.length}, day(d)).state;
    assert.equal(s.streak, expected, 'day ' + d);
  }
  assert.equal(s.best, 3);
  assert.equal(currentStreak(s, day(6)), 1);
  assert.equal(currentStreak(s, day(8)), 0);
  assert.equal(dayKey(day(3, 23)), '2026-12-03', 'local calendar day');
});

test('achievements and level-ups are reported once', () => {
  let s = emptyXp();
  let r = award(s, {type: 'milestone', videoId: 'a', milestone: 100}, day(1));
  assert.deepEqual(r.unlocked, ['first-finish']);
  s = r.state;
  r = award(s, {type: 'milestone', videoId: 'b', milestone: 100}, day(1));
  assert.deepEqual(r.unlocked, []);
  assert.equal(r.levelUp, 2, '80 XP crosses level 2');
  r = award(r.state, {type: 'quiz', videoId: 'a', language: 'english', key: 'q', correct: 5, total: 5}, day(2));
  assert.ok(r.unlocked.includes('quiz-ace'));
  assert.equal(award(emptyXp(), {type: 'quiz', videoId: 'a', language: 'english', key: 'q', correct: 3, total: 3}, day(2)).unlocked.includes('quiz-ace'), false, 'needs 5+ questions');
  for (const id of Object.keys(ACHIEVEMENTS)) assert.ok(ACHIEVEMENTS[id].title && ACHIEVEMENTS[id].detail);
});

test('stored state is validated and bounded', () => {
  assert.deepEqual(normalizeXp(null), emptyXp());
  assert.deepEqual(normalizeXp({version: 2, xp: 9}), emptyXp());
  const s = normalizeXp({version: 1, xp: -5, lastDay: 'yesterday', achievements: {'quiz-ace': 1, bogus: 2}, seen: [1, 'a']});
  assert.equal(s.xp, 0);
  assert.equal(s.lastDay, null);
  assert.deepEqual(s.achievements, {'quiz-ace': 1});
  assert.deepEqual(s.seen, ['a']);
  let big = emptyXp();
  for (let i = 0; i < 3100; i++) big = award(big, {type: 'notes', videoId: 'v', language: 'english', sectionId: i}, day(1)).state;
  assert.equal(big.seen.length, 3000);
  assert.equal(quizKey([{question: 'a'}, {question: 'b'}]), quizKey([{question: 'a'}, {question: 'b'}]));
  assert.notEqual(quizKey([{question: 'a'}]), quizKey([{question: 'b'}]));
});
