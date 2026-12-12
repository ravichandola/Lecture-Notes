import test from 'node:test';
import assert from 'node:assert/strict';
import {
  award,
  emptyProgress,
  emptyReviewLoad,
  planDay,
  todayStatus,
} from '../../src/extension/backend/domain/gamification/index.ts';
import {goalText, questText, repairText, streakText} from '../../src/extension/ui/common/fx/outcome-copy.ts';
import {questTarget} from '../../src/extension/ui/features/study/quest-target.ts';

const day = (d, h = 12) => new Date(2026, 11, d, h);
const quiz = key => ({type: 'quiz', videoId: 'v', language: 'hindi', key, correct: 5, total: 5});
const withStreak = patch => ({
  ...emptyProgress(),
  streak: {current: 5, best: 5, lastGoalDay: '2026-12-01', freezes: 0, broken: null, ...patch},
});

test('a fresh learner has no streak, no quests and the full goal ahead', () => {
  const t = todayStatus(emptyProgress(), day(1));
  assert.equal(t.streak.current, 0);
  assert.equal(t.streak.atRisk, false);
  assert.deepEqual(t.quests, []);
  assert.equal(goalText(t.goal), 'Review 10 cards or pass a quiz');
  assert.match(streakText(t), /No streak yet/);
});

test('the streak is safe once today is met, at risk the next day, and lost after a gap', () => {
  assert.equal(todayStatus(withStreak({}), day(1)).streak.atRisk, false);
  const tomorrow = todayStatus(withStreak({}), day(2));
  assert.deepEqual([tomorrow.streak.current, tomorrow.streak.atRisk], [5, true]);
  assert.equal(streakText(tomorrow), '5 days streak. Meet today’s goal to keep it');
  assert.equal(todayStatus(withStreak({}), day(3)).streak.current, 0, 'one missed day, no freeze');
});

test('freezes keep a streak alive across missed days they can cover', () => {
  const t = todayStatus(withStreak({freezes: 2}), day(4));
  assert.deepEqual([t.streak.current, t.streak.atRisk, t.streak.frozenDays], [5, true, 2]);
  assert.match(streakText(t), /kept by 2 freezes/);
  assert.equal(todayStatus(withStreak({freezes: 1}), day(4)).streak.current, 0, 'two missed days, one freeze');
});

test('a repair offer counts the reviews still needed, and expires with its window', () => {
  const s = withStreak({current: 1, lastGoalDay: '2026-12-05', broken: {value: 9, day: '2026-12-05'}});
  const t = todayStatus({...s, today: {...s.today, day: '2026-12-05', reviews: 12}}, day(5));
  assert.deepEqual(t.repair, {lost: 9, remaining: 8});
  assert.equal(repairText(t.repair), 'Review 8 more cards today to restore your 9-day streak');
  assert.deepEqual(todayStatus(s, day(6)).repair, {lost: 9, remaining: 20}, 'next day: still open, a fresh day log');
  assert.equal(todayStatus(s, day(7)).repair, null);
});

test('only today’s quests and day log are shown', () => {
  let s = planDay(emptyProgress(), emptyReviewLoad(), day(1));
  s = award(s, quiz('a'), day(1)).state;
  const t = todayStatus(s, day(1));
  assert.equal(t.quests.length, 3);
  assert.equal(t.questsDone, 1);
  assert.equal(t.goal.met, true);
  assert.equal(goalText(t.goal), 'Daily goal met');
  const next = todayStatus(s, day(2));
  assert.deepEqual([next.quests.length, next.goal.met, next.chestClaimed], [0, false, false]);
});

test('quest words and shortcuts', () => {
  const quest = (kind, target = 1) => ({id: 'recall', kind, target, progress: 0, doneAt: null});
  assert.equal(questText(quest('review-due', 12)), 'Review 12 due cards');
  assert.equal(questText(quest('new-cards', 1)), 'Learn 1 new card');
  const pointers = {mostDue: {videoId: 'a', language: 'hindi', count: 4}, mostWeak: null};
  assert.deepEqual(
    questTarget(quest('review-due', 4), pointers),
    {tab: 'flashcards', review: true},
    'reviews happen across all lectures',
  );
  assert.deepEqual(questTarget(quest('new-cards', 5), pointers), {tab: 'flashcards', review: true});
  assert.deepEqual(questTarget(quest('resolve-weak'), pointers), {tab: 'flashcards'});
  assert.deepEqual(
    questTarget(quest('resolve-weak'), {mostDue: null, mostWeak: {videoId: 'w', language: 'english', count: 2}}),
    {tab: 'flashcards', videoId: 'w', language: 'english'},
  );
  assert.deepEqual(questTarget(quest('quiz'), pointers), {tab: 'quiz'});
  assert.deepEqual(questTarget(quest('watch'), pointers), {tab: 'notes'});
});
