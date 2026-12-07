import {useEffect, useState} from 'react';
import {extensionApi} from '../../platform/extension-api.ts';
import {normalizePrefs} from '../reading-prefs.ts';
import {ACHIEVEMENTS, award, emptyXp, normalizeXp} from './xp.ts';
import type {AwardResult, StudyEvent, XpState} from './xp.ts';
import {announceMoment} from './moments.ts';

export const XP_STORAGE_KEY = 'notestreamProgress';
const PREFS_KEY = 'lectureNotesComfort';
const LOCK = 'notestream-xp';

type Local = {get: (keys: string | string[]) => Promise<Record<string, unknown>>; set: (items: Record<string, unknown>) => Promise<void>};
function local(): Local | undefined {
  const area = extensionApi()?.storage?.local as Partial<Local> | undefined;
  return area?.get && area.set ? area as Local : undefined;
}

/**
 * Records one study action. Read-modify-write runs under a Web Lock shared by every extension page, so the
 * side panel, player and Study Studio can award XP at the same moment without losing updates. Does nothing
 * when the motivational extras are turned off.
 */
export async function recordStudy(event: StudyEvent): Promise<AwardResult | null> {
  const area = local();
  if (!area) return null;
  const run = async () => {
    const stored = await area.get([XP_STORAGE_KEY, PREFS_KEY]);
    if (!normalizePrefs(stored[PREFS_KEY]).motivation) return null;
    const result = award(normalizeXp(stored[XP_STORAGE_KEY]), event);
    if (result.gained || result.unlocked.length || result.streakUp) {
      await area.set({[XP_STORAGE_KEY]: result.state});
    }
    return result;
  };
  try {
    const locks = (globalThis.navigator as Navigator | undefined)?.locks;
    const result = locks ? await locks.request(LOCK, run) : await run();
    if (result) {
      if (result.levelUp) announceMoment('Level up', 'You reached level ' + result.levelUp);
      for (const id of result.unlocked) announceMoment('Achievement unlocked', ACHIEVEMENTS[id].title);
    }
    return result;
  } catch {
    return null;
  }
}

export async function resetProgress() {
  const area = local();
  if (!area) return;
  const locks = (globalThis.navigator as Navigator | undefined)?.locks;
  const run = () => area.set({[XP_STORAGE_KEY]: emptyXp()});
  await (locks ? locks.request(LOCK, run) : run());
}

/** Live XP state, kept in sync across pages through chrome.storage change events. */
export function useXp(): XpState {
  const [state, setState] = useState<XpState>(emptyXp);
  useEffect(() => {
    const area = local();
    let live = true;
    void area?.get(XP_STORAGE_KEY).then(stored => { if (live) setState(normalizeXp(stored[XP_STORAGE_KEY])); }).catch(() => {});
    const events = extensionApi()?.storage?.onChanged;
    const listener = (changes: Record<string, {newValue?: unknown}>, areaName: string) => {
      if (areaName === 'local' && changes[XP_STORAGE_KEY]) setState(normalizeXp(changes[XP_STORAGE_KEY].newValue));
    };
    events?.addListener(listener as never);
    return () => { live = false; events?.removeListener(listener as never); };
  }, []);
  return state;
}
