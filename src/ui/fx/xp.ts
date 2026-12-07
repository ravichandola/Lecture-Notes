/**
 * Local-only study gamification: XP, levels, a daily streak and a few achievements. Pure functions over a
 * small JSON state so it can live in chrome.storage.local and be tested without a browser. No network.
 *
 * Every award carries a dedupe key (e.g. one note section in one language), so replaying, regenerating or
 * re-grading never farms XP.
 */
export type StudyEvent =
  | {type: 'milestone'; videoId: string; milestone: number}
  | {type: 'notes'; videoId: string; language: string; sectionId: number}
  | {type: 'quiz'; videoId: string; language: string; key: string; correct: number; total: number}
  | {type: 'flashcard'; cardId: string};

export const ACHIEVEMENTS = {
  'first-finish': {title: 'First finish', detail: 'Watched a lecture to the end'},
  'streak-3': {title: 'Three-day rhythm', detail: 'Studied three days in a row'},
  'streak-7': {title: 'Week of focus', detail: 'Studied seven days in a row'},
  'notes-50': {title: 'Note keeper', detail: 'Created 50 note sections'},
  'quiz-ace': {title: 'Quiz ace', detail: 'Scored 100% on a quiz of 5+ questions'},
  'cards-100': {title: 'Card shark', detail: 'Reviewed 100 flashcards'},
  'lectures-5': {title: 'Five lectures down', detail: 'Finished five lectures'},
} as const;
export type AchievementId = keyof typeof ACHIEVEMENTS;

export interface XpState {
  version: 1;
  xp: number;
  /** Local calendar day (YYYY-MM-DD) of the last XP-earning activity, and the run of consecutive days. */
  lastDay: string | null;
  streak: number;
  best: number;
  counters: {lectures: number; notes: number; quizzes: number; cards: number};
  /** Today's flashcard XP, capped so grinding cards cannot dominate. */
  cardsToday: {day: string; xp: number};
  achievements: Partial<Record<AchievementId, number>>;
  /** Recent dedupe keys (bounded). */
  seen: string[];
}

export interface AwardResult {
  state: XpState;
  gained: number;
  levelUp: number | null;
  unlocked: AchievementId[];
  /** True when the streak grew today. */
  streakUp: boolean;
}

const MAX_SEEN = 3000;
const CARD_XP_PER_DAY = 60;

export function emptyXp(): XpState {
  return {version: 1, xp: 0, lastDay: null, streak: 0, best: 0, counters: {lectures: 0, notes: 0, quizzes: 0, cards: 0},
    cardsToday: {day: '', xp: 0}, achievements: {}, seen: []};
}

/** Level n starts at 50·(n−1)² XP: 0, 50, 200, 450, 800… — quick early levels, slower later. */
export function levelFor(xp: number) { return Math.floor(Math.sqrt(Math.max(0, xp) / 50)) + 1; }
export function levelStart(level: number) { return 50 * (level - 1) ** 2; }
export function levelProgress(xp: number) {
  const level = levelFor(xp);
  const start = levelStart(level), next = levelStart(level + 1);
  return {level, into: xp - start, span: next - start, ratio: (xp - start) / (next - start)};
}

export function dayKey(date: Date) {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
function daysBetween(a: string, b: string) {
  const [ay, am, ad] = a.split('-').map(Number), [by, bm, bd] = b.split('-').map(Number);
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86_400_000);
}

/** Streak shown today: a streak broken by a missed day reads as 0 until the next activity. */
export function currentStreak(state: XpState, now = new Date()) {
  if (!state.lastDay) return 0;
  return daysBetween(state.lastDay, dayKey(now)) <= 1 ? state.streak : 0;
}

export function normalizeXp(value: unknown): XpState {
  const raw = value as Partial<XpState> | null;
  const base = emptyXp();
  if (!raw || typeof raw !== 'object' || raw.version !== 1) return base;
  const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : 0;
  const achievements: XpState['achievements'] = {};
  for (const id of Object.keys(ACHIEVEMENTS) as AchievementId[]) {
    const at = raw.achievements?.[id];
    if (typeof at === 'number') achievements[id] = at;
  }
  return {
    version: 1, xp: num(raw.xp),
    lastDay: typeof raw.lastDay === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.lastDay) ? raw.lastDay : null,
    streak: num(raw.streak), best: num(raw.best),
    counters: {lectures: num(raw.counters?.lectures), notes: num(raw.counters?.notes), quizzes: num(raw.counters?.quizzes), cards: num(raw.counters?.cards)},
    cardsToday: {day: typeof raw.cardsToday?.day === 'string' ? raw.cardsToday.day : '', xp: num(raw.cardsToday?.xp)},
    achievements,
    seen: Array.isArray(raw.seen) ? raw.seen.filter((k): k is string => typeof k === 'string').slice(-MAX_SEEN) : [],
  };
}

function eventKey(event: StudyEvent, today: string) {
  switch (event.type) {
    case 'milestone': return `m:${event.videoId}:${event.milestone}`;
    case 'notes': return `n:${event.videoId}:${event.language}:${event.sectionId}`;
    case 'quiz': return `q:${event.videoId}:${event.language}:${event.key}`;
    // A card can earn XP once per day.
    case 'flashcard': return `c:${event.cardId}:${today}`;
  }
}

function baseXp(event: StudyEvent) {
  switch (event.type) {
    case 'milestone': return event.milestone >= 100 ? 40 : 10;
    case 'notes': return 5;
    case 'quiz': return 15 + Math.round(15 * (event.total ? event.correct / event.total : 0));
    case 'flashcard': return 2;
  }
}

export function award(previous: XpState, event: StudyEvent, now = new Date()): AwardResult {
  const today = dayKey(now);
  const key = eventKey(event, today);
  if (previous.seen.includes(key)) return {state: previous, gained: 0, levelUp: null, unlocked: [], streakUp: false};
  const state: XpState = {...previous, counters: {...previous.counters}, achievements: {...previous.achievements},
    cardsToday: previous.cardsToday.day === today ? {...previous.cardsToday} : {day: today, xp: 0}};
  let gained = baseXp(event);
  if (event.type === 'flashcard') {
    gained = Math.max(0, Math.min(gained, CARD_XP_PER_DAY - state.cardsToday.xp));
    state.cardsToday.xp += gained;
  }
  state.seen = [...previous.seen, key].slice(-MAX_SEEN);

  let streakUp = false;
  if (state.lastDay !== today) {
    const gap = state.lastDay ? daysBetween(state.lastDay, today) : Infinity;
    state.streak = gap === 1 ? state.streak + 1 : 1;
    state.best = Math.max(state.best, state.streak);
    state.lastDay = today;
    streakUp = true;
  }

  if (event.type === 'milestone' && event.milestone >= 100) state.counters.lectures++;
  if (event.type === 'notes') state.counters.notes++;
  if (event.type === 'quiz') state.counters.quizzes++;
  if (event.type === 'flashcard') state.counters.cards++;

  const before = levelFor(previous.xp);
  state.xp = previous.xp + gained;
  const after = levelFor(state.xp);

  const earned: [AchievementId, boolean][] = [
    ['first-finish', state.counters.lectures >= 1],
    ['lectures-5', state.counters.lectures >= 5],
    ['streak-3', state.streak >= 3],
    ['streak-7', state.streak >= 7],
    ['notes-50', state.counters.notes >= 50],
    ['quiz-ace', event.type === 'quiz' && event.total >= 5 && event.correct === event.total],
    ['cards-100', state.counters.cards >= 100],
  ];
  const unlocked = earned.filter(([id, ok]) => ok && !state.achievements[id]).map(([id]) => id);
  for (const id of unlocked) state.achievements[id] = now.getTime();
  return {state, gained, levelUp: after > before ? after : null, unlocked, streakUp};
}

/** Short stable key for a quiz (its question texts), so re-grading the same quiz earns nothing twice. */
export function quizKey(questions: readonly {question: string}[]) {
  let h = 5381;
  for (const ch of questions.map(q => q.question).join('|')) h = ((h << 5) + h + ch.charCodeAt(0)) | 0;
  return (h >>> 0).toString(36) + ':' + questions.length;
}
