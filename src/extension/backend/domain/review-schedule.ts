export type Rating = 'again' | 'hard' | 'good' | 'easy';

export interface CardSchedule {
  intervalDays: number;
  ease: number;
  reps: number;
  lapses: number;
  dueAt: number;
  lastReviewedAt: number;
  lastRating: Rating | null;
}

interface ReviewCard {
  state: CardSchedule;
  sourceType?: string;
  weak?: boolean;
  missedAt?: number;
}

export const DAILY_LIMIT = 20;
/** Leitner boxes 1–5 and their review intervals in days. Box 0 is a card never reviewed. */
export const BOX_DAYS = [1, 2, 4, 8, 16] as const;

export function localMidnight(now: number, days = 0) {
  const date = new Date(now);
  date.setDate(date.getDate() + days);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

export function wasReviewedToday(state: CardSchedule | undefined, now: number): boolean {
  const reviewedAt = state?.lastReviewedAt ?? 0;
  return reviewedAt > 0 && reviewedAt >= localMidnight(now) && reviewedAt < localMidnight(now, 1);
}

export function isRetryDue(state: CardSchedule | undefined, now: number) {
  return state?.lastRating === 'again' && wasReviewedToday(state, now);
}

function hasNewQuizMiss(card: Partial<ReviewCard> | undefined) {
  return (card?.missedAt ?? 0) > (card?.state?.lastReviewedAt ?? 0);
}

export function wasRecalled(state: CardSchedule | undefined, missedAt: number) {
  return (state?.lastRating === 'good' || state?.lastRating === 'easy') && state.lastReviewedAt >= missedAt;
}

export function canRateCard(card: Partial<ReviewCard>, count: number, now = Date.now()) {
  const today = wasReviewedToday(card.state, now);
  return today ? isRetryDue(card.state, now) || hasNewQuizMiss(card) : count < DAILY_LIMIT;
}

export function reviewedToday(states: Record<string, CardSchedule> | undefined, now = Date.now()) {
  const start = localMidnight(now);
  const end = localMidnight(now, 1);
  return Object.values(states ?? {}).filter(
    state => state.lastReviewedAt > 0 && state.lastReviewedAt >= start && state.lastReviewedAt < end,
  ).length;
}

export function dailyDeck<Card extends ReviewCard>(cards: readonly Card[], count: number, now = Date.now()) {
  const due = sortReviewDeck(
    cards.filter(card => isCardDue(card, now) && !wasReviewedToday(card.state, now)),
    now,
  ).slice(0, Math.max(0, DAILY_LIMIT - count));
  const repeatedMisses = cards.filter(
    card => hasNewQuizMiss(card) && wasReviewedToday(card.state, now) && !isRetryDue(card.state, now),
  );
  due.unshift(...repeatedMisses);
  const retries = cards
    .filter(card => isRetryDue(card.state, now))
    .sort((a, b) => a.state.lastReviewedAt - b.state.lastReviewedAt);
  for (const retry of retries.reverse()) {
    const sinceMiss = cards.filter(card => card.state.lastReviewedAt > retry.state.lastReviewedAt).length;
    due.splice(Math.max(0, 2 - sinceMiss), 0, retry);
  }
  return due;
}

export function defaultCardState(): CardSchedule {
  return {
    intervalDays: 0,
    ease: 2.5,
    reps: 0,
    lapses: 0,
    dueAt: 0,
    lastReviewedAt: 0,
    lastRating: null,
  };
}

export function scheduleCard(previous: Partial<CardSchedule> | undefined, rating: Rating, now = Date.now()) {
  const current = {...defaultCardState(), ...previous};
  // Legacy intervals map to the largest box they have already reached.
  const box = BOX_DAYS.filter(days => days <= current.intervalDays).length;
  const next = {again: 1, hard: Math.max(1, box), good: box + 1, easy: box + 2}[rating];
  if (!next) throw new Error('Unknown flashcard rating');
  const intervalDays = BOX_DAYS[Math.min(next, BOX_DAYS.length) - 1];
  return {
    ...current,
    intervalDays,
    reps: rating === 'again' ? 0 : current.reps + 1,
    lapses: current.lapses + Number(rating === 'again'),
    dueAt: localMidnight(now, intervalDays),
    lastReviewedAt: now,
    lastRating: rating,
  };
}

export function formatIntervalLabel(previous: Partial<CardSchedule> | undefined, rating: Rating) {
  const next = scheduleCard(previous, rating, 0);
  if (next.intervalDays <= 0) return 'Now';
  if (next.intervalDays === 1) return '1d';
  if (next.intervalDays >= 30) {
    const months = Math.round(next.intervalDays / 30);
    return months + 'mo';
  }
  return next.intervalDays + 'd';
}

export function isCardDue(card: Partial<ReviewCard> | undefined, now = Date.now()) {
  const dueAt = card?.state?.dueAt ?? 0;
  return dueAt <= now || hasNewQuizMiss(card);
}

export function sortReviewDeck<Card extends ReviewCard>(cards: readonly Card[], now = Date.now()) {
  return [...cards].sort((a, b) => {
    const aDue = isCardDue(a, now) ? 0 : 1;
    const bDue = isCardDue(b, now) ? 0 : 1;
    if (aDue !== bDue) return aDue - bDue;
    if (a.weak !== b.weak) return a.weak ? -1 : 1;
    if ((a.sourceType === 'quiz-miss') !== (b.sourceType === 'quiz-miss')) return a.sourceType === 'quiz-miss' ? -1 : 1;
    return (a.state.dueAt ?? 0) - (b.state.dueAt ?? 0);
  });
}
