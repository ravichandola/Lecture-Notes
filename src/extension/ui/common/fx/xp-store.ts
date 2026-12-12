import {useEffect, useState} from 'react';
import {extensionApi} from '../../../backend/platform/extension-api.ts';
import {normalizePrefs} from '../reading-prefs.ts';
import {
  PROGRESS_VERSION,
  award,
  emptyProgress,
  migrateV1,
  needsPlanning,
  normalizeProgress,
  planDay,
  storedVersion,
} from '../../../backend/domain/gamification/index.ts';
import {reviewLoad} from '../../../backend/database/history.ts';
import type {AwardResult, Outcome, ProgressState, StudyEvent} from '../../../backend/domain/gamification/index.ts';
import {announceMoment, playThemeSound} from './moments.ts';
import {toastsFor} from './outcome-copy.ts';

/** v2 progress. A new key, so a page still running v1 code cannot overwrite it (v1 resets unknown versions). */
export const XP_STORAGE_KEY = 'notestreamProgress2';
/** v1 progress, read once to migrate and otherwise left untouched. */
export const LEGACY_XP_STORAGE_KEY = 'notestreamProgress';
const PREFS_KEY = 'lectureNotesComfort';
const LOCK = 'notestream-xp';

type Local = {
  get: (keys: string | string[]) => Promise<Record<string, unknown>>;
  set: (items: Record<string, unknown>) => Promise<void>;
};
function local(): Local | undefined {
  const area = extensionApi()?.storage?.local as Partial<Local> | undefined;
  return area?.get && area.set ? (area as Local) : undefined;
}

/**
 * Reads progress from what is stored: v2 when present, else migrated from v1. `writable` is false when the
 * stored value comes from a newer version of the extension, which this code must not overwrite.
 */
function readProgress(stored: Record<string, unknown>): {state: ProgressState; writable: boolean; migrated: boolean} {
  const value = stored[XP_STORAGE_KEY];
  if (value === undefined) return {state: migrateV1(stored[LEGACY_XP_STORAGE_KEY]), writable: true, migrated: true};
  if (storedVersion(value) > PROGRESS_VERSION) return {state: emptyProgress(), writable: false, migrated: false};
  return {state: normalizeProgress(value), writable: true, migrated: false};
}

/** Plans today (quests, due load, one-time mastery backfill) when needed. Reads IndexedDB only then. */
async function planned(state: ProgressState): Promise<ProgressState> {
  if (!needsPlanning(state)) return state;
  const load = await reviewLoad().catch(() => null);
  return planDay(state, load);
}

/**
 * Adds what the engine cannot read itself: for a quiz while today's fix quest is still open, how many weak
 * topics are left, so a passed quiz can stand in for a topic closed with "Mastered".
 */
async function withContext(state: ProgressState, event: StudyEvent): Promise<StudyEvent> {
  if (event.type !== 'quiz' || event.openWeakTopics !== undefined) return event;
  if (!state.quests.items.some(q => q.kind === 'resolve-weak' && q.doneAt === null)) return event;
  const load = await reviewLoad().catch(() => null);
  return load ? {...event, openWeakTopics: load.openWeakTopics} : event;
}

function lock<T>(run: () => Promise<T>): Promise<T> {
  const locks = (globalThis.navigator as Navigator | undefined)?.locks;
  return locks ? (locks.request(LOCK, run) as Promise<T>) : run();
}

/** Turns an action's outcomes into at most two themed toasts (with the reward sound), most important first (see `toastsFor`). */
function presentOutcomes(outcomes: readonly Outcome[]) {
  const toasts = toastsFor(outcomes);
  for (const toast of toasts) announceMoment(toast.eyebrow, toast.title);
  // A plain XP gain has no toast; it still gets its own small sound (rewards above already play theirs).
  if (!toasts.length && outcomes.some(o => o.kind === 'xp')) playThemeSound('xp');
}

/**
 * Records one study action. Read-modify-write runs under a Web Lock shared by every extension page, so the
 * side panel, player and Study Studio can award XP at the same moment without losing updates. Does nothing
 * when the motivational extras are turned off.
 */
export async function recordStudy(event: StudyEvent): Promise<AwardResult | null> {
  const area = local();
  if (!area) return null;
  try {
    const result = await lock(async () => {
      const stored = await area.get([XP_STORAGE_KEY, LEGACY_XP_STORAGE_KEY, PREFS_KEY]);
      if (!normalizePrefs(stored[PREFS_KEY]).motivation) return null;
      const read = readProgress(stored);
      if (!read.writable) return null;
      const state = await planned(read.state);
      const result = award(state, await withContext(state, event));
      if (result.state !== read.state || read.migrated) await area.set({[XP_STORAGE_KEY]: result.state});
      return result;
    });
    if (result) presentOutcomes(result.outcomes);
    return result;
  } catch {
    return null;
  }
}

/**
 * Plans today's quests ahead of the first study action, so the badge shows them as soon as a page opens.
 * Safe to call from every page on load: it does nothing once the day is planned.
 */
export async function ensureToday(): Promise<void> {
  const area = local();
  if (!area) return;
  try {
    await lock(async () => {
      const stored = await area.get([XP_STORAGE_KEY, LEGACY_XP_STORAGE_KEY, PREFS_KEY]);
      if (!normalizePrefs(stored[PREFS_KEY]).motivation) return;
      const read = readProgress(stored);
      if (!read.writable) return;
      const state = await planned(read.state);
      if (state !== read.state || read.migrated) await area.set({[XP_STORAGE_KEY]: state});
    });
  } catch {
    // Progress is optional polish; a failed plan is retried by the next call or study action.
  }
}

export async function resetProgress() {
  const area = local();
  if (!area) return;
  await lock(async () => {
    const stored = await area.get(XP_STORAGE_KEY);
    if (storedVersion(stored[XP_STORAGE_KEY]) > PROGRESS_VERSION) return;
    await area.set({[XP_STORAGE_KEY]: emptyProgress()});
  });
}

/** Live progress, kept in sync across pages through chrome.storage change events. */
export function useProgress(): ProgressState {
  const [state, setState] = useState<ProgressState>(emptyProgress);
  useEffect(() => {
    const area = local();
    let live = true;
    void area
      ?.get([XP_STORAGE_KEY, LEGACY_XP_STORAGE_KEY])
      .then(stored => {
        if (live) setState(readProgress(stored).state);
      })
      .catch(() => {});
    const events = extensionApi()?.storage?.onChanged;
    const listener = (changes: Record<string, {newValue?: unknown}>, areaName: string) => {
      if (areaName === 'local' && changes[XP_STORAGE_KEY])
        setState(readProgress({[XP_STORAGE_KEY]: changes[XP_STORAGE_KEY].newValue}).state);
    };
    events?.addListener(listener as never);
    return () => {
      live = false;
      events?.removeListener(listener as never);
    };
  }, []);
  return state;
}
