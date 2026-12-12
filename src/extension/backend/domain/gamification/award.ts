import {newlyEarned} from './achievements.ts';
import {isNewCard, masteryFor, transition} from './boxes.ts';
import {dayKey} from './days.ts';
import {eventKey} from './keys.ts';
import {levelFor} from './levels.ts';
import {rankFor, rankIndex} from './ranks.ts';
import {CARD_XP_PER_DAY, MASTERY_PER_QUIZ_CORRECT, MASTERY_WEAK_RESOLVED, MAX_SEEN, XP} from './rules.ts';
import {progressQuests} from './quests.ts';
import {rollDay} from './state.ts';
import {applyGoalMet, applyRepair, isGoalMet} from './streak.ts';
import type {AwardResult, Outcome, ProgressState, StudyEvent} from './types.ts';

/** A v1 `flashcard` event becomes a Good review of a new card. */
function upgrade(event: StudyEvent): Exclude<StudyEvent, {type: 'flashcard'}> {
  return event.type === 'flashcard' ? {type: 'card', cardId: event.cardId, rating: 'good', previous: null} : event;
}

/**
 * Applies one study event. Pure: same inputs, same result. A deduped event returns the previous state object
 * unchanged, so callers can skip the write.
 */
export function award(previous: ProgressState, input: StudyEvent, now = new Date()): AwardResult {
  const today = dayKey(now);
  const key = eventKey(input, today);
  if (previous.seen.includes(key)) return {state: previous, outcomes: []};
  const event = upgrade(input);

  const state: ProgressState = {
    ...previous,
    ...rollDay(previous, today),
    counters: {...previous.counters},
    achievements: {...previous.achievements},
    seen: [...previous.seen, key].slice(-MAX_SEEN),
  };
  const {today: log, counters} = state;
  let xp = 0,
    mastery = 0;

  switch (event.type) {
    case 'milestone': {
      const finished = event.milestone >= 100;
      xp = finished ? XP.finish : XP.milestone;
      if (finished) counters.lectures++;
      log.milestones++;
      break;
    }
    case 'notes':
      xp = XP.notes;
      counters.notes++;
      log.notes++;
      break;
    case 'quiz': {
      const total = Math.max(0, event.total);
      const correct = Math.max(0, Math.min(event.correct, total));
      xp = XP.quizBase + Math.round(XP.quizPerRatio * (total ? correct / total : 0));
      mastery = correct * MASTERY_PER_QUIZ_CORRECT;
      counters.quizzes++;
      log.quizzes++;
      break;
    }
    case 'card': {
      const {from, to} = transition(event.previous, event.rating);
      xp = Math.max(0, Math.min(XP.card[event.rating], CARD_XP_PER_DAY - log.cardXp));
      log.cardXp += xp;
      mastery = masteryFor(event.rating, to);
      counters.cards++;
      log.reviews++;
      if (isNewCard(event.previous)) log.newCards++;
      if (event.rating === 'good' || event.rating === 'easy') {
        counters.recalls++;
        log.recalls++;
      }
      if (to === 5 && from < 5) counters.deepCards++;
      break;
    }
    case 'weak-resolved':
      xp = XP.weakResolved;
      mastery = MASTERY_WEAK_RESOLVED;
      counters.weakResolved++;
      log.weakResolved++;
      break;
  }

  const quests = progressQuests(state, event, today, now.getTime());
  xp += quests.xp;

  const outcomes: Outcome[] = [];
  state.xp = previous.xp + xp;
  state.mastery = previous.mastery + mastery;
  log.masteryGained += mastery;
  if (xp) outcomes.push({kind: 'xp', amount: xp});
  if (mastery) outcomes.push({kind: 'mastery', amount: mastery});
  outcomes.push(...quests.outcomes);

  if (!log.goalMet && isGoalMet(log, counters)) {
    log.goalMet = true;
    outcomes.push({kind: 'goal-met'});
    const goal = applyGoalMet(state.streak, today);
    state.streak = goal.streak;
    outcomes.push(...goal.outcomes);
    if (goal.outcomes.some(o => o.kind === 'streak-saved')) counters.freezeSaves++;
  }
  const repair = applyRepair(state.streak, log, today);
  state.streak = repair.streak;
  outcomes.push(...repair.outcomes);
  if (repair.repaired) counters.repairs++;

  const level = levelFor(state.xp);
  if (level > levelFor(previous.xp)) outcomes.push({kind: 'level-up', level});
  if (rankIndex(state.mastery) > rankIndex(previous.mastery))
    outcomes.push({kind: 'rank-up', rank: rankFor(state.mastery)});

  for (const id of newlyEarned(state, event)) {
    state.achievements[id] = now.getTime();
    outcomes.push({kind: 'achievement', id});
  }
  return {state, outcomes};
}
