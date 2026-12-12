/**
 * Global review queue: one daily flashcard session across every lecture and language.
 * Pure: no chrome.*, no DOM, no IndexedDB. See docs/plans/global-review-and-reminders.md §3.
 *
 * Review state stays in each lecture's `revision:{lang}` record. This module only decides which cards to show
 * today and in what order, while keeping the per-lecture DAILY_LIMIT that `rateRevision` enforces on write.
 */
import {dayKey} from './gamification/days.ts';
import {DEFAULT_LANGUAGE, LANGUAGE_IDS, isSupportedLanguage} from './languages.ts';
import type {Language} from './languages.ts';
import {DAILY_LIMIT, isCardDue, isRetryDue, wasReviewedToday} from './review-schedule.ts';
import type {CardSchedule} from './review-schedule.ts';

// ---------------------------------------------------------------------------------------------------------
// Settings

export const REVIEW_SETTINGS_KEY = 'notestreamReview';
export const REVIEW_DAY_KEY = 'notestreamReviewDay';

export const DAILY_CAP_OPTIONS = [30, 60, 100, null] as const;
export const NEW_PER_DAY_OPTIONS = [0, 5, 10, 20] as const;

export interface ReviewSettings {
  /** Most review (not new) cards to rate per day across all lectures. `null` means no cap. */
  dailyCap: number | null;
  /** Most never-reviewed cards to introduce per day across all lectures. */
  newPerDay: number;
  /** Avoid two cards in a row from the same lecture when another lecture has a card waiting. */
  interleave: boolean;
}

export const DEFAULT_REVIEW_SETTINGS: Readonly<ReviewSettings> = Object.freeze({
  dailyCap: 60,
  newPerDay: 10,
  interleave: true,
});

const record = (value: unknown) =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;

/** Reads stored settings defensively: anything outside the offered options falls back to the default. */
export function normalizeReviewSettings(value: unknown): ReviewSettings {
  const raw = record(value);
  const cap = raw?.dailyCap;
  const fresh = raw?.newPerDay;
  return {
    dailyCap:
      DAILY_CAP_OPTIONS.find(option => option === cap) === undefined
        ? DEFAULT_REVIEW_SETTINGS.dailyCap
        : (cap as number | null),
    newPerDay: NEW_PER_DAY_OPTIONS.find(option => option === fresh) ?? DEFAULT_REVIEW_SETTINGS.newPerDay,
    interleave: typeof raw?.interleave === 'boolean' ? raw.interleave : DEFAULT_REVIEW_SETTINGS.interleave,
  };
}

// ---------------------------------------------------------------------------------------------------------
// Day log: how many new cards were introduced today. A rated card's stored state can no longer tell whether it
// was new, so the count is kept separately. It only controls the new-card quota, never XP.

export interface ReviewDayLog {
  day: string;
  newIntroduced: number;
}

export function readReviewDay(value: unknown, now = new Date()): ReviewDayLog {
  const raw = record(value);
  const day = dayKey(now);
  const count = raw?.newIntroduced;
  return raw?.day === day && typeof count === 'number' && Number.isFinite(count) && count >= 0
    ? {day, newIntroduced: Math.floor(count)}
    : {day, newIntroduced: 0};
}

/** The log after one accepted rating. Returns the same object when nothing changes. */
export function bumpReviewDay(value: unknown, isNew: boolean, now = new Date()): ReviewDayLog {
  const log = readReviewDay(value, now);
  return isNew ? {...log, newIntroduced: log.newIntroduced + 1} : log;
}

// ---------------------------------------------------------------------------------------------------------
// Cards

interface DeckCard {
  id: string;
  state: CardSchedule;
  sourceType?: string;
  weak?: boolean;
  missedAt?: number;
  start?: number;
}

/** A card that has never been rated. Quiz misses count as reviews: they are mistakes to fix, not new material. */
export function isNewCard(card: {sourceType?: string; state?: Partial<CardSchedule>}) {
  return !((card.state?.lastReviewedAt ?? 0) > 0) && card.sourceType !== 'quiz-miss';
}

/** A quiz miss recorded after the card's last review, so it must be seen again even if rated today. */
function hasNewQuizMiss(card: DeckCard) {
  return (card.missedAt ?? 0) > (card.state?.lastReviewedAt ?? 0);
}

export interface LectureDeck<C extends DeckCard> {
  videoId: string;
  language: Language;
  title: string;
  cards: readonly C[];
  /** Distinct cards of this lecture and language rated today, for the per-lecture DAILY_LIMIT. */
  reviewedToday: number;
  /** Whether this deck may introduce new cards (only the lecture's preferred language does). */
  allowNew: boolean;
}

export type GlobalCard<C extends DeckCard> = C & {videoId: string; language: Language; lectureTitle: string};

export interface GlobalDeckToday {
  /** Distinct cards rated today across all lectures and languages, new ones included. */
  reviewed: number;
  /** New cards introduced today, from the day log. */
  newIntroduced: number;
}

/** 0 retry or repeated miss from earlier today, 1 quiz miss, 2 weak topic, 3 any other due review. */
function priority(card: DeckCard, now: number) {
  if (isRetryDue(card.state, now) || (hasNewQuizMiss(card) && wasReviewedToday(card.state, now))) return 0;
  if (card.sourceType === 'quiz-miss') return 1;
  return card.weak ? 2 : 3;
}

/** Retries stay first; then, with an exam close, its syllabus cards before the rest, each by priority. */
function rank(card: GlobalCard<DeckCard>, now: number, focus?: ReadonlySet<string>) {
  const level = priority(card, now);
  return level === 0 || !focus?.size || focus.has(card.videoId) ? level : level + 10;
}

function byPriority<C extends GlobalCard<DeckCard>>(now: number, focus?: ReadonlySet<string>) {
  return (a: C, b: C) =>
    rank(a, now, focus) - rank(b, now, focus) ||
    (a.state.dueAt ?? 0) - (b.state.dueAt ?? 0) ||
    a.videoId.localeCompare(b.videoId) ||
    a.id.localeCompare(b.id);
}

/** Reorders so that, where possible, no two neighbouring cards come from the same lecture. Stable otherwise. */
export function interleaveByLecture<C extends {videoId: string}>(cards: readonly C[]): C[] {
  const pool = [...cards];
  const out: C[] = [];
  while (pool.length) {
    const previous = out.at(-1)?.videoId;
    const index = Math.max(
      0,
      pool.findIndex(card => card.videoId !== previous),
    );
    out.push(pool.splice(index, 1)[0]);
  }
  return out;
}

/** One new card after every this many review cards. */
export const REVIEWS_PER_NEW = 4;

/**
 * Today's global session.
 *
 * 1. Per lecture: cards already rated today that need another look (retries, repeated quiz misses) always stay.
 *    Other due cards are limited to what is left of that lecture's DAILY_LIMIT, reviews before new cards.
 * 2. Reviews from all lectures: retries, then quiz misses, then weak topics, then most overdue. Capped at
 *    `dailyCap` minus the reviews already done today (the retries above are not capped).
 * 3. New cards: up to `newPerDay` minus those introduced today, from decks in the order given, each in note order.
 * 4. One new card after every REVIEWS_PER_NEW reviews, then interleaved by lecture when enabled.
 *
 * `focus`: lectures of an exam in its last days. Their reviews and new cards are chosen before any other's (after
 * retries), so the daily cap is spent on the syllabus first.
 */
export function composeGlobalDeck<C extends DeckCard>(
  decks: readonly LectureDeck<C>[],
  settings: ReviewSettings,
  today: GlobalDeckToday,
  now = Date.now(),
  focus?: ReadonlySet<string>,
): GlobalCard<C>[] {
  const carried: GlobalCard<C>[] = [];
  const reviews: GlobalCard<C>[] = [];
  const fresh: GlobalCard<C>[] = [];
  for (const deck of decks) {
    const tag = (card: C): GlobalCard<C> => ({
      ...card,
      videoId: deck.videoId,
      language: deck.language,
      lectureTitle: deck.title,
    });
    let room = Math.max(0, DAILY_LIMIT - deck.reviewedToday);
    const pendingReviews: GlobalCard<C>[] = [];
    const pendingNew: GlobalCard<C>[] = [];
    for (const card of deck.cards) {
      if (wasReviewedToday(card.state, now)) {
        if (isRetryDue(card.state, now) || hasNewQuizMiss(card)) carried.push(tag(card));
      } else if (isCardDue(card, now)) {
        (isNewCard(card) ? pendingNew : pendingReviews).push(tag(card));
      }
    }
    pendingReviews.sort(byPriority(now));
    const taken = pendingReviews.slice(0, room);
    reviews.push(...taken);
    room -= taken.length;
    if (deck.allowNew && room > 0) {
      fresh.push(
        ...pendingNew.sort((a, b) => (a.start ?? 0) - (b.start ?? 0) || a.id.localeCompare(b.id)).slice(0, room),
      );
    }
  }

  carried.sort((a, b) => (a.state.lastReviewedAt ?? 0) - (b.state.lastReviewedAt ?? 0));
  const reviewsDone = Math.max(0, today.reviewed - today.newIntroduced);
  const reviewRoom = settings.dailyCap === null ? Infinity : Math.max(0, settings.dailyCap - reviewsDone);
  const chosenReviews = reviews.sort(byPriority(now, focus)).slice(0, reviewRoom);
  const inFocus = (card: GlobalCard<C>) => (focus?.size && !focus.has(card.videoId) ? 1 : 0);
  const chosenNew = fresh
    .sort((a, b) => inFocus(a) - inFocus(b))
    .slice(0, Math.max(0, settings.newPerDay - today.newIntroduced));

  const mixed: GlobalCard<C>[] = [];
  let next = 0;
  chosenReviews.forEach((card, index) => {
    mixed.push(card);
    if ((index + 1) % REVIEWS_PER_NEW === 0 && next < chosenNew.length) mixed.push(chosenNew[next++]);
  });
  mixed.push(...chosenNew.slice(next));

  const deck = [...carried, ...mixed];
  return settings.interleave ? interleaveByLecture(deck) : deck;
}

// ---------------------------------------------------------------------------------------------------------
// Scan: which lectures have work today, from a cheap pass over stored keys (and small revision, miss and view
// values). Full lecture records are then read only for the lectures that need them.

export interface ScanEntry {
  videoId: string;
  part: string;
  /** Present for revision:*, miss:* and view parts; other parts are counted by key only. */
  value?: unknown;
}

export interface ReviewSource {
  videoId: string;
  language: Language;
  /** Cards reviewed before that are due now and not yet rated today. */
  reviewedDue: number;
  /** Distinct cards rated today. */
  reviewedToday: number;
  /** Open weak topics. */
  openWeak: number;
  /** Newest quiz miss recorded for this lecture and language, 0 if none. */
  latestMissAt: number;
  /** Most recent rating, 0 if never studied. */
  lastStudiedAt: number;
  /** Saved note sections in this language. */
  noteSections: number;
  /** The language new cards for this lecture come from. */
  preferred: boolean;
}

function emptySource(videoId: string, language: Language): ReviewSource {
  return {
    videoId,
    language,
    reviewedDue: 0,
    reviewedToday: 0,
    openWeak: 0,
    latestMissAt: 0,
    lastStudiedAt: 0,
    noteSections: 0,
    preferred: false,
  };
}

const finite = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : 0);

export function summarizeReviewSources(entries: readonly ScanEntry[], now = Date.now()): ReviewSource[] {
  const sources = new Map<string, ReviewSource>();
  const views = new Map<string, Language>();
  const source = (videoId: string, language: Language) => {
    const key = videoId + '\u0000' + language;
    let item = sources.get(key);
    if (!item) sources.set(key, (item = emptySource(videoId, language)));
    return item;
  };
  for (const {videoId, part, value} of entries) {
    const [kind, language] = part.split(':');
    if (kind === 'view') {
      const viewLanguage = record(value)?.language;
      if (isSupportedLanguage(viewLanguage)) views.set(videoId, viewLanguage);
      continue;
    }
    if (!isSupportedLanguage(language)) continue;
    if (kind === 'notes') {
      source(videoId, language).noteSections++;
    } else if (kind === 'miss') {
      const item = source(videoId, language);
      item.latestMissAt = Math.max(item.latestMissAt, finite(record(value)?.missedAt));
    } else if (kind === 'revision' && part === 'revision:' + language) {
      const item = source(videoId, language);
      const revision = record(value);
      for (const raw of Object.values(record(revision?.cards) ?? {})) {
        const state = record(raw) as Partial<CardSchedule> | null;
        const reviewedAt = finite(state?.lastReviewedAt);
        if (!(reviewedAt > 0)) continue;
        item.lastStudiedAt = Math.max(item.lastStudiedAt, reviewedAt);
        if (wasReviewedToday(state as CardSchedule, now)) item.reviewedToday++;
        else if (finite(state?.dueAt) <= now) item.reviewedDue++;
      }
      for (const raw of Object.values(record(revision?.weakTopics) ?? {})) {
        const topic = record(raw);
        if (topic && !topic.resolved && finite(topic.quizMisses) + finite(topic.reviewMisses) > 0) item.openWeak++;
      }
    }
  }

  // Preferred language per lecture: the one it was last viewed in if it has notes, else the one with most notes.
  const byVideo = new Map<string, ReviewSource[]>();
  for (const item of sources.values()) {
    const list = byVideo.get(item.videoId) ?? [];
    if (!byVideo.has(item.videoId)) byVideo.set(item.videoId, list);
    list.push(item);
  }
  for (const [videoId, list] of byVideo) {
    const withNotes = list.filter(item => item.noteSections > 0);
    if (!withNotes.length) continue;
    const viewed = withNotes.find(item => item.language === views.get(videoId));
    const rank = (language: Language) => (language === DEFAULT_LANGUAGE ? -1 : LANGUAGE_IDS.indexOf(language));
    const best =
      viewed ??
      [...withNotes].sort((a, b) => b.noteSections - a.noteSections || rank(a.language) - rank(b.language))[0];
    best.preferred = true;
  }
  return [...sources.values()].sort(
    (a, b) => a.videoId.localeCompare(b.videoId) || a.language.localeCompare(b.language),
  );
}

export interface DeckLoadPlan {
  /** Lecture-languages with reviews, retries or new quiz misses: always loaded. */
  due: ReviewSource[];
  /** Other lectures that can supply new cards, most recently studied first. Loaded only until the quota is met. */
  fresh: ReviewSource[];
}

export function planDeckLoads(sources: readonly ReviewSource[]): DeckLoadPlan {
  const due = sources.filter(
    item => item.reviewedDue > 0 || item.reviewedToday > 0 || item.latestMissAt > item.lastStudiedAt,
  );
  const loaded = new Set(due);
  const fresh = sources
    .filter(item => item.preferred && item.noteSections > 0 && !loaded.has(item))
    .sort((a, b) => b.lastStudiedAt - a.lastStudiedAt || a.videoId.localeCompare(b.videoId));
  return {due, fresh};
}
