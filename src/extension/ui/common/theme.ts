import {resolveActiveSkin} from './seasonal-calendar.ts';
import type {ThemeAssignment} from './seasonal-calendar.ts';
import {THEME_ASSIGNMENT_KEY, THEME_ASSIGNMENT_MIRROR_KEY} from '../../backend/platform/cloud/theme-assignment.ts';
import {THEME_LOCKS_KEY, THEME_LOCKS_MIRROR_KEY, lockedThemesIn} from '../../backend/platform/cloud/theme-locks.ts';
import {useCallback, useEffect, useRef, useState} from 'react';

import {extensionApi} from '../../backend/platform/extension-api.ts';
import type {StorageListener} from '../../backend/platform/extension-api.ts';

import {
  DEFAULT_READING_PREFS,
  FONT_SIZES,
  normalizePrefs,
  parseThemeAssignment,
  readAssignmentMirror,
  readLocksMirror,
  resolveReadingAppearance,
  resolveTheme,
} from './reading-prefs.ts';
import type {AutoMethod, ReadingPrefs, Theme} from './reading-prefs.ts';
export {
  DEFAULT_READING_PREFS,
  THEME_OPTIONS,
  AUTO_METHODS,
  FONT_SIZES,
  LINE_HEIGHTS,
  normalizePrefs,
  resolveTheme,
} from './reading-prefs.ts';

interface ScrollAnchor {
  el: Element;
  top: number;
}

const LOCAL_STORAGE_KEY = 'lectureNotesComfort';
const MIRROR_KEY = 'lecture-notes-comfort';

export function isReducedMotion(manualReduceMotion = false) {
  return Boolean(
    manualReduceMotion ||
    document.documentElement?.dataset.reducedMotion === 'true' ||
    globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
  );
}

function readMirrorPrefs() {
  try {
    const raw = globalThis.localStorage?.getItem(MIRROR_KEY);
    return normalizePrefs(raw ? JSON.parse(raw) : null);
  } catch {
    return {...DEFAULT_READING_PREFS};
  }
}

function writeMirrorPrefs(prefs: ReadingPrefs) {
  try {
    globalThis.localStorage?.setItem(MIRROR_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage access restrictions.
  }
}

async function readStoredPrefs() {
  try {
    const local = extensionApi()?.storage?.local;
    if (local?.get) {
      const res = await local.get(LOCAL_STORAGE_KEY);
      if (res?.[LOCAL_STORAGE_KEY]) return normalizePrefs(res[LOCAL_STORAGE_KEY]);
    }
  } catch {
    // Fallback to mirror/defaults.
  }
  return readMirrorPrefs();
}

async function persistPrefs(prefs: ReadingPrefs) {
  writeMirrorPrefs(prefs);
  try {
    const local = extensionApi()?.storage?.local;
    if (local?.set) await local.set({[LOCAL_STORAGE_KEY]: prefs});
  } catch {
    // Ignore storage quota errors.
  }
}

// The workspace module writes the assignment and the theme locks to chrome.storage.local; every page
// keeps the localStorage copies in step so theme-init can apply them before first paint.
function mirrorEntry(key: string, raw: unknown) {
  try {
    if (raw) globalThis.localStorage?.setItem(key, JSON.stringify(raw));
    else globalThis.localStorage?.removeItem(key);
  } catch {
    // Ignore storage access restrictions.
  }
}

function mirrorAssignment(raw: unknown) {
  mirrorEntry(THEME_ASSIGNMENT_MIRROR_KEY, raw);
  return parseThemeAssignment(raw);
}

function mirrorLocks(raw: unknown) {
  mirrorEntry(THEME_LOCKS_MIRROR_KEY, raw);
  return lockedThemesIn(raw);
}

async function readStoredAssignment() {
  try {
    const local = extensionApi()?.storage?.local;
    if (local?.get) return mirrorAssignment((await local.get(THEME_ASSIGNMENT_KEY))?.[THEME_ASSIGNMENT_KEY]);
  } catch {
    // Fallback to the mirror.
  }
  return readAssignmentMirror();
}

async function readStoredLocks() {
  try {
    const local = extensionApi()?.storage?.local;
    if (local?.get) return mirrorLocks((await local.get(THEME_LOCKS_KEY))?.[THEME_LOCKS_KEY]);
  } catch {
    // Fallback to the mirror.
  }
  return readLocksMirror();
}

let fadeTimer: ReturnType<typeof setTimeout> | undefined;

export function applyReadingPrefs(
  prefs: ReadingPrefs,
  {animateTheme = false, assignment = null as ThemeAssignment | null, locked = [] as readonly string[]} = {},
) {
  const root = document.documentElement;
  const resolved = resolveActiveSkin(prefs, assignment, undefined, undefined, locked)
    ? 'dark'
    : resolveTheme(prefs.theme, prefs.autoMethod);
  const reduced = Boolean(prefs.reduceMotion || globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  if (animateTheme && !reduced && root.dataset.theme && root.dataset.theme !== resolved) {
    root.dataset.themeAnimate = 'true';
    clearTimeout(fadeTimer);
    fadeTimer = setTimeout(() => {
      delete root.dataset.themeAnimate;
    }, 380);
  }
  root.dataset.theme = resolved;
  resolveReadingAppearance(prefs, root, assignment, locked);
  return root.dataset.theme as Exclude<Theme, 'auto'>;
}

function captureScrollAnchor() {
  try {
    const candidates = document.querySelectorAll('.note-section, .practice-pane, .workspace');
    for (const el of candidates) {
      const rect = el.getBoundingClientRect();
      if (rect.bottom > 70 && rect.top < window.innerHeight) {
        return {el, top: rect.top};
      }
    }
  } catch {
    // Ignore in non-DOM test contexts.
  }
  return null;
}

function restoreScrollAnchor(anchor: ScrollAnchor | null) {
  if (!anchor?.el) return;
  try {
    const delta = anchor.el.getBoundingClientRect().top - anchor.top;
    if (Math.abs(delta) > 1) window.scrollBy(0, delta);
  } catch {
    // Ignore anchor errors.
  }
}

export function applyTheme(theme: Exclude<Theme, 'auto'>) {
  document.documentElement.dataset.theme = theme;
}

export function useReadingComfort() {
  const [prefs, setPrefs] = useState(readMirrorPrefs);
  const [assignment, setAssignment] = useState(readAssignmentMirror);
  const assignmentRef = useRef(assignment);
  assignmentRef.current = assignment;
  const [lockedThemes, setLockedThemes] = useState(readLocksMirror);
  const lockedRef = useRef(lockedThemes);
  lockedRef.current = lockedThemes;
  const [resolvedTheme, setResolvedTheme] = useState(() => resolveTheme(prefs.theme, prefs.autoMethod));
  const [announcement, setAnnouncement] = useState('');
  const mounted = useRef(false);

  useEffect(() => {
    let active = true;
    void readStoredPrefs().then(stored => {
      if (!active) return;
      setPrefs(stored);
      writeMirrorPrefs(stored);
      setResolvedTheme(applyReadingPrefs(stored, {assignment: assignmentRef.current, locked: lockedRef.current}));
    });
    void readStoredAssignment().then(stored => {
      if (active) setAssignment(stored);
    });
    void readStoredLocks().then(stored => {
      if (active) setLockedThemes(stored);
    });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const resolved = applyReadingPrefs(prefs, {animateTheme: mounted.current, assignment, locked: lockedThemes});
    mounted.current = true;
    setResolvedTheme(resolved);
  }, [prefs, assignment, lockedThemes]);

  useEffect(() => {
    if (prefs.theme !== 'auto' && !prefs.seasonal) return;
    if (prefs.autoMethod === 'system' && !prefs.seasonal) {
      const mq = globalThis.matchMedia?.('(prefers-color-scheme: dark)');
      if (!mq?.addEventListener) return;
      const onChange = () =>
        setResolvedTheme(applyReadingPrefs(prefs, {animateTheme: true, assignment, locked: lockedThemes}));
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
    const refresh = () =>
      setResolvedTheme(applyReadingPrefs(prefs, {animateTheme: true, assignment, locked: lockedThemes}));
    const timer = setInterval(refresh, 60 * 1000);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [prefs, assignment, lockedThemes]);

  useEffect(() => {
    const mq = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!mq?.addEventListener) return;
    const onMotionChange = () => applyReadingPrefs(prefs, {assignment, locked: lockedThemes});
    mq.addEventListener('change', onMotionChange);
    return () => mq.removeEventListener('change', onMotionChange);
  }, [prefs, assignment, lockedThemes]);

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === MIRROR_KEY && event.newValue) {
        try {
          setPrefs(normalizePrefs(JSON.parse(event.newValue)));
        } catch {
          // Ignore malformed mirror entries.
        }
      }
      if (event.key === THEME_ASSIGNMENT_MIRROR_KEY) setAssignment(readAssignmentMirror());
      if (event.key === THEME_LOCKS_MIRROR_KEY) setLockedThemes(readLocksMirror());
    };
    const chromeStorage = extensionApi()?.storage?.onChanged;
    const onChromeChange: StorageListener = (changes, area) => {
      if (area === 'local' && changes[LOCAL_STORAGE_KEY]?.newValue) {
        const next = normalizePrefs(changes[LOCAL_STORAGE_KEY].newValue);
        writeMirrorPrefs(next);
        setPrefs(next);
      }
      if (area === 'local' && changes[THEME_ASSIGNMENT_KEY])
        setAssignment(mirrorAssignment(changes[THEME_ASSIGNMENT_KEY].newValue));
      if (area === 'local' && changes[THEME_LOCKS_KEY]) setLockedThemes(mirrorLocks(changes[THEME_LOCKS_KEY].newValue));
    };
    window.addEventListener('storage', onStorage);
    chromeStorage?.addListener(onChromeChange);
    return () => {
      window.removeEventListener('storage', onStorage);
      chromeStorage?.removeListener(onChromeChange);
    };
  }, []);

  const updatePrefs = useCallback(
    (
      updater: Partial<ReadingPrefs> | ((previous: ReadingPrefs) => ReadingPrefs),
      {anchorScroll = false, message = ''} = {},
    ) => {
      const anchor = anchorScroll ? captureScrollAnchor() : null;
      setPrefs(prev => {
        const next = normalizePrefs(typeof updater === 'function' ? updater(prev) : {...prev, ...updater});
        void persistPrefs(next);
        return next;
      });
      if (anchor) {
        requestAnimationFrame(() => restoreScrollAnchor(anchor));
      }
      if (message) setAnnouncement(message);
    },
    [],
  );

  const setThemeMode = useCallback(
    (theme: Theme) => {
      const label = theme === 'auto' ? 'Auto' : theme[0].toUpperCase() + theme.slice(1);
      updatePrefs(prev => ({...prev, theme, skin: null, classic: true, seasonal: false, seasonalPinned: false}), {
        message: 'Theme changed to ' + label,
      });
    },
    [updatePrefs],
  );

  const setAutoMethod = useCallback(
    (autoMethod: AutoMethod) => {
      const label = autoMethod === 'system' ? 'System appearance' : 'Time of day';
      updatePrefs(
        prev => ({
          ...prev,
          theme: 'auto',
          autoMethod,
          skin: null,
          classic: true,
          seasonal: false,
          seasonalPinned: false,
        }),
        {message: 'Auto theme set to ' + label},
      );
    },
    [updatePrefs],
  );

  const stepFontSize = useCallback(
    (delta: number) => {
      updatePrefs(
        prev => {
          const index = FONT_SIZES.indexOf(prev.fontSize);
          const nextIndex = Math.max(0, Math.min(FONT_SIZES.length - 1, (index === -1 ? 2 : index) + delta));
          const fontSize = FONT_SIZES[nextIndex];
          setAnnouncement('Text size ' + fontSize + ' px');
          return {...prev, fontSize};
        },
        {anchorScroll: true},
      );
    },
    [updatePrefs],
  );

  const setLineSpacing = useCallback(
    (lineHeight: number) => {
      updatePrefs(prev => ({...prev, lineHeight}), {anchorScroll: true, message: 'Line spacing ' + lineHeight});
    },
    [updatePrefs],
  );

  const setReduceMotion = useCallback(
    (reduceMotion: boolean) => {
      updatePrefs(prev => ({...prev, reduceMotion: Boolean(reduceMotion)}), {
        message: reduceMotion ? 'Reduce motion enabled' : 'Reduce motion disabled',
      });
    },
    [updatePrefs],
  );

  const resetReading = useCallback(() => {
    updatePrefs(() => ({...DEFAULT_READING_PREFS}), {
      anchorScroll: true,
      message: 'Reading settings reset to defaults',
    });
  }, [updatePrefs]);

  const cycleQuickTheme = useCallback(() => {
    updatePrefs(prev => {
      const resolved = resolveTheme(prev.theme, prev.autoMethod);
      const next =
        resolved === 'light' ? 'sepia' : resolved === 'sepia' ? 'dark' : resolved === 'dark' ? 'ember' : 'light';
      setAnnouncement('Theme changed to ' + next[0].toUpperCase() + next.slice(1));
      return {...prev, theme: next, skin: null, classic: true, seasonal: false, seasonalPinned: false};
    });
  }, [updatePrefs]);

  const motionReduced = Boolean(
    prefs.reduceMotion || globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
  );

  return {
    prefs,
    /** The workspace's assigned theme, or null (no account, signed out, personal workspace, none set). */
    assignment,
    /** Theme ids the user has not bought; empty until the account service has answered. */
    lockedThemes,
    motionReduced,
    updatePrefs,
    resolvedTheme,
    announcement,
    setThemeMode,
    setAutoMethod,
    stepFontSize,
    setLineSpacing,
    setReduceMotion,
    resetReading,
    cycleQuickTheme,
  };
}

// Legacy compatibility wrapper used by Study Studio and Library header toggles.
export function useTheme() {
  const {resolvedTheme, cycleQuickTheme} = useReadingComfort();
  return [resolvedTheme, cycleQuickTheme] as const;
}
