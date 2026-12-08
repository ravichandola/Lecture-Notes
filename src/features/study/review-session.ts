/**
 * State of one global review session: the queue of cards still to see and what happened so far. Pure, so the
 * Review all screen stays a thin view over it. See docs/plans/global-review-and-reminders.md §3.4.
 */
import type {Revision} from '../../domain/lecture.ts';
import type {Rating} from '../../domain/review-schedule.ts';
import type {GlobalFlashcard} from './global-deck.ts';
import {isRetryDue, refreshCard} from './revision.ts';

export type Outcome = 'pending' | 'recalled';

export interface ReviewSession {
  queue: GlobalFlashcard[];
  /** Ratings saved in this session. */
  done: number;
  /** Cards missed in this session: still to recall, or recalled on a retry. */
  outcomes: Record<string, Outcome>;
  /** Lectures rated in this session, as `videoId|language`, in first-rated order. */
  touched: string[];
}

/** A missed card comes back after this many other cards, like the per-lecture deck. */
export const RETRY_GAP = 2;

export const cardKey = (card: Pick<GlobalFlashcard, 'videoId' | 'language' | 'id'>) => card.videoId + '|' + card.language + '|' + card.id;
export const lectureKey = (videoId: string, language: string) => videoId + '|' + language;

export function startSession(cards: readonly GlobalFlashcard[]): ReviewSession {
  return {queue: [...cards], done: 0, outcomes: {}, touched: []};
}

function sameLecture(card: GlobalFlashcard, videoId: string, language: string) {
  return card.videoId === videoId && card.language === language;
}

/**
 * The session after a rating was saved (`accepted`) or refused by `rateRevision` (rated in another tab, or the
 * lecture's daily limit was reached). `revision` is the lecture's stored revision after the write.
 */
export function applyRating(session: ReviewSession, rated: GlobalFlashcard, rating: Rating, revision: Revision, accepted: boolean, now = Date.now()): ReviewSession {
  const key = cardKey(rated);
  const rest = session.queue.filter(card => cardKey(card) !== key);
  if (!accepted) return {...session, queue: rest};

  const queue = rest.map(card => sameLecture(card, rated.videoId, rated.language) ? refreshCard(card, revision) : card);
  const outcomes = {...session.outcomes};
  if (rating === 'again') {
    outcomes[key] = 'pending';
    queue.splice(Math.min(RETRY_GAP, queue.length), 0, refreshCard(rated, revision));
  } else if (isRetryDue(rated.state, now) || outcomes[key]) {
    outcomes[key] = 'recalled';
  }
  const lecture = lectureKey(rated.videoId, rated.language);
  return {
    queue,
    done: session.done + 1,
    outcomes,
    touched: session.touched.includes(lecture) ? session.touched : [...session.touched, lecture],
  };
}

/** "Review tomorrow" on a retry: the card leaves today's session as still to recall. */
export function deferCard(session: ReviewSession, card: GlobalFlashcard): ReviewSession {
  const key = cardKey(card);
  return {...session, queue: session.queue.filter(item => cardKey(item) !== key), outcomes: {...session.outcomes, [key]: 'pending'}};
}

/**
 * Another page changed a lecture's revision. Cards rated there since this session read them leave the queue,
 * unless that rating was a miss to retry today; the rest pick up the new state.
 */
export function syncLecture(session: ReviewSession, videoId: string, language: string, revision: Revision, now = Date.now()): ReviewSession {
  const queue = session.queue.flatMap(card => {
    if (!sameLecture(card, videoId, language)) return [card];
    const stored = revision.cards[card.id];
    const ratedElsewhere = (stored?.lastReviewedAt ?? 0) > (card.state.lastReviewedAt ?? 0);
    if (ratedElsewhere && !isRetryDue(stored, now)) return [];
    return [refreshCard(card, revision)];
  });
  return {...session, queue};
}

/** A lecture was deleted: its cards leave the session. */
export function dropLecture(session: ReviewSession, videoId: string): ReviewSession {
  return {...session, queue: session.queue.filter(card => card.videoId !== videoId)};
}

export function sessionStats(session: ReviewSession) {
  const outcomes = Object.values(session.outcomes);
  const recalled = outcomes.filter(outcome => outcome === 'recalled').length;
  return {missed: outcomes.length, recalled, tomorrow: outcomes.length - recalled};
}
