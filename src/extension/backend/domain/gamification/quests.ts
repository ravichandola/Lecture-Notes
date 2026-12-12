/**
 * Daily quests: three slots (recall, fix, learn) planned once a day from the learner's real review load.
 * Deterministic: the same load on the same day gives the same quests. Targets never move during the day.
 */
import {isNewCard} from './boxes.ts';
import {dayKey} from './days.ts';
import {backfillMastery, emptyReviewLoad} from './review-load.ts';
import {QUEST} from './rules.ts';
import {rollDay} from './state.ts';
import type {Outcome, ProgressState, Quest, QuestKind, QuestSlot, ReviewLoad, StudyEvent} from './types.ts';

const quest = (id: QuestSlot, kind: QuestKind, target: number): Quest => ({
  id,
  kind,
  target,
  progress: 0,
  doneAt: null,
});

export function planQuests(load: ReviewLoad): Quest[] {
  const recall =
    load.dueCards >= QUEST.dueMin
      ? quest('recall', 'review-due', Math.min(load.dueCards, QUEST.dueMax))
      : load.reviewedCards > 0
        ? quest('recall', 'review-any', QUEST.reviewAny)
        : quest('recall', 'watch', 1);
  const fix = load.openWeakTopics >= 1 ? quest('fix', 'resolve-weak', 1) : quest('fix', 'quiz', 1);
  const learn =
    load.reviewedCards > 0 || load.lectures > 0
      ? quest('learn', 'new-cards', QUEST.newCards)
      : quest('learn', 'notes', QUEST.notes);
  return [recall, fix, learn];
}

/**
 * Plans today if it is not planned yet: rolls the day log, sets the quests, records the day's due load and,
 * once, seeds mastery from the existing Leitner boxes. `load` is null when storage could not be read; the day
 * is then planned from an empty load and may be re-planned while no quest has progress.
 * Returns the same object when nothing changes.
 */
export function planDay(previous: ProgressState, load: ReviewLoad | null, now = new Date()): ProgressState {
  const today = dayKey(now);
  const planned = previous.quests.day === today;
  const replan = planned && load !== null && canReplan(previous);
  const backfill = !previous.backfilled && load !== null;
  if (planned && !replan && !backfill) return previous;

  const state: ProgressState = {...previous, ...rollDay(previous, today)};
  if (!planned || replan) {
    const source = load ?? emptyReviewLoad();
    state.quests = {day: today, items: planQuests(source), chestClaimed: false, planned: load !== null};
    state.today = {...state.today, dueAtStart: source.dueCards, knownCards: source.reviewedCards};
  }
  if (backfill) {
    state.mastery = Math.max(previous.mastery, backfillMastery(load));
    state.backfilled = true;
  }
  return state;
}

function canReplan(state: ProgressState) {
  return !state.quests.planned && state.quests.items.every(q => q.progress === 0);
}

/** True when planDay() would use a review load today, so the caller should read one from storage. */
export function needsPlanning(state: ProgressState, now = new Date()) {
  return state.quests.day !== dayKey(now) || canReplan(state) || !state.backfilled;
}

const quizPassed = (event: Exclude<StudyEvent, {type: 'flashcard'}>) =>
  event.type === 'quiz' && event.total > 0 && event.correct / event.total >= QUEST.quizPassRatio;

function advances(kind: QuestKind, event: Exclude<StudyEvent, {type: 'flashcard'}>) {
  switch (kind) {
    case 'review-due':
    case 'review-any':
      return event.type === 'card';
    case 'new-cards':
      return event.type === 'card' && isNewCard(event.previous);
    // Once no weak topic is left open (for example after the manual "Mastered" button), a passed quiz
    // completes the fix quest instead, so the day's chest never becomes unreachable.
    case 'resolve-weak':
      return (
        event.type === 'weak-resolved' || (event.type === 'quiz' && event.openWeakTopics === 0 && quizPassed(event))
      );
    case 'quiz':
      return quizPassed(event);
    case 'watch':
      return event.type === 'milestone';
    case 'notes':
      return event.type === 'notes';
  }
}

/**
 * Moves today's quests for an accepted (not deduped) event. Quests planned for another day never move.
 * Returns the XP earned from completed quests and the chest.
 */
export function progressQuests(
  state: ProgressState,
  event: Exclude<StudyEvent, {type: 'flashcard'}>,
  today: string,
  now: number,
): {xp: number; outcomes: Outcome[]} {
  if (state.quests.day !== today) return {xp: 0, outcomes: []};
  const outcomes: Outcome[] = [];
  let xp = 0;
  const items = state.quests.items.map(item => {
    if (item.doneAt !== null || !advances(item.kind, event)) return item;
    const progress = Math.min(item.target, item.progress + 1);
    if (progress < item.target) return {...item, progress};
    xp += QUEST.xp;
    state.counters.questsDone++;
    outcomes.push({kind: 'quest-complete', quest: item.id});
    return {...item, progress, doneAt: now};
  });
  let chestClaimed = state.quests.chestClaimed;
  if (!chestClaimed && items.length > 0 && items.every(item => item.doneAt !== null)) {
    chestClaimed = true;
    xp += QUEST.chestXp;
    state.counters.perfectDays++;
    outcomes.push({kind: 'chest', amount: QUEST.chestXp});
  }
  state.quests = {...state.quests, items, chestClaimed};
  return {xp, outcomes};
}
