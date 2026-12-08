/**
 * Loads today's global review session: scan → read only the lectures with work → build each lecture's deck with
 * the same code as the per-lecture Flashcards tab → compose. See docs/plans/global-review-and-reminders.md §3.
 */
import {composeGlobalDeck, isNewCard, planDeckLoads} from '../../domain/global-review.ts';
import type {GlobalCard, LectureDeck, ReviewSettings, ReviewSource} from '../../domain/global-review.ts';
import type {Language} from '../../domain/languages.ts';
import {readLectureParts, scanReviewSources} from '../../platform/storage/history.ts';
import {loadReviewDay, loadReviewSettings} from '../../platform/storage/review-day.ts';
import type {HistoryRecord} from '../../platform/storage/history.ts';
import {buildLectureNotes} from '../library/library-data.ts';
import {buildFlashcards, reviewedToday} from './revision.ts';
import type {Flashcard} from './revision.ts';

export type GlobalFlashcard = GlobalCard<Flashcard>;

export interface GlobalDeckDeps {
  scan: (now: number) => Promise<ReviewSource[]>;
  readParts: (videoId: string, language: Language) => Promise<HistoryRecord[]>;
}

const defaultDeps: GlobalDeckDeps = {scan: scanReviewSources, readParts: readLectureParts};

/** Lectures read at the same time. */
const PARALLEL = 4;

/**
 * One lecture's deck from its records, built exactly like the per-lecture Flashcards tab so card IDs and review
 * state match. Null when the lecture has no study material in that language.
 */
export function deckFromRecords(videoId: string, language: Language, records: readonly HistoryRecord[], allowNew: boolean, now = Date.now()): LectureDeck<Flashcard> | null {
  const built = buildLectureNotes(videoId, records, language);
  if (built.language !== language) return null;
  const cards = buildFlashcards({
    videoId, entries: built.entries, archive: built.archive, quizResult: built.quizResult, revision: built.revision, language,
  });
  if (!cards.length) return null;
  return {videoId, language, title: built.lecture.title, cards, reviewedToday: reviewedToday(built.revision.cards, now), allowNew};
}

async function loadDecks(sources: readonly ReviewSource[], deps: GlobalDeckDeps, now: number) {
  const decks = await Promise.all(sources.map(async source => {
    try {
      return deckFromRecords(source.videoId, source.language, await deps.readParts(source.videoId, source.language), source.preferred, now);
    } catch {
      // One unreadable lecture must not block the session.
      return null;
    }
  }));
  return decks.filter(deck => deck !== null);
}

function newCardsIn(decks: readonly LectureDeck<Flashcard>[]) {
  return decks.reduce((sum, deck) => sum + (deck.allowNew ? deck.cards.filter(isNewCard).length : 0), 0);
}

export interface GlobalDeck {
  cards: GlobalFlashcard[];
  /** Lectures with at least one card in the session. */
  lectures: number;
  /** Minutes at about 25 seconds per card, rounded up. */
  minutes: number;
}

export const SECONDS_PER_CARD = 25;

export async function loadGlobalDeck(settings: ReviewSettings, newIntroduced: number, now = Date.now(), deps: GlobalDeckDeps = defaultDeps): Promise<GlobalDeck> {
  const sources = await deps.scan(now);
  const plan = planDeckLoads(sources);
  const decks = await loadDecks(plan.due, deps, now);

  // Read lectures that only offer new cards a few at a time, until the day's quota can be filled.
  const quota = Math.max(0, settings.newPerDay - newIntroduced);
  for (let next = 0; next < plan.fresh.length && newCardsIn(decks) < quota; next += PARALLEL) {
    decks.push(...await loadDecks(plan.fresh.slice(next, next + PARALLEL), deps, now));
  }
  // New cards come first from the lectures studied most recently; reviews are ordered by urgency regardless.
  const order = new Map([...plan.due, ...plan.fresh].map((item, index) => [item.videoId + ':' + item.language, index]));
  const recent = new Map(sources.map(item => [item.videoId + ':' + item.language, item.lastStudiedAt]));
  const key = (deck: LectureDeck<Flashcard>) => deck.videoId + ':' + deck.language;
  decks.sort((a, b) => (recent.get(key(b)) ?? 0) - (recent.get(key(a)) ?? 0) || (order.get(key(a)) ?? 0) - (order.get(key(b)) ?? 0));

  const reviewed = sources.reduce((sum, item) => sum + item.reviewedToday, 0);
  const cards = composeGlobalDeck(decks, settings, {reviewed, newIntroduced}, now);
  return {
    cards,
    lectures: new Set(cards.map(card => card.videoId)).size,
    minutes: Math.ceil(cards.length * SECONDS_PER_CARD / 60),
  };
}

/** Today's session with the stored settings and day log: what Review all, its header count and the badge show. */
export async function loadTodaysDeck(now = Date.now()): Promise<GlobalDeck> {
  const [settings, day] = await Promise.all([loadReviewSettings(), loadReviewDay(new Date(now))]);
  return loadGlobalDeck(settings, day.newIntroduced, now);
}
