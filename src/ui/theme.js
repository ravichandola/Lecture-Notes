import {useCallback, useEffect, useRef, useState} from 'react';

const LOCAL_STORAGE_KEY = 'lectureNotesComfort';
const MIRROR_KEY = 'lecture-notes-comfort';

export const THEME_OPTIONS = ['auto', 'light', 'sepia', 'dark'];
export const AUTO_METHODS = ['time', 'system'];
export const FONT_SIZES = [14, 15, 16, 18, 20];
export const LINE_HEIGHTS = [1.5, 1.7, 1.9];

export const DEFAULT_READING_PREFS = Object.freeze({
  theme: 'auto',
  autoMethod: 'time',
  fontSize: 16,
  lineHeight: 1.7,
  reduceMotion: false,
});

export function normalizePrefs(raw) {
  if (!raw || typeof raw !== 'object') return {...DEFAULT_READING_PREFS};
  const theme = THEME_OPTIONS.includes(raw.theme) ? raw.theme : DEFAULT_READING_PREFS.theme;
  const autoMethod = AUTO_METHODS.includes(raw.autoMethod) ? raw.autoMethod : DEFAULT_READING_PREFS.autoMethod;
  const fontSize = FONT_SIZES.includes(Number(raw.fontSize)) ? Number(raw.fontSize) : DEFAULT_READING_PREFS.fontSize;
  const lineHeight = LINE_HEIGHTS.includes(Number(raw.lineHeight)) ? Number(raw.lineHeight) : DEFAULT_READING_PREFS.lineHeight;
  const reduceMotion = Boolean(raw.reduceMotion);
  return {theme, autoMethod, fontSize, lineHeight, reduceMotion};
}

export function resolveTheme(theme, autoMethod = 'time', date = new Date()) {
  if (theme === 'light' || theme === 'sepia' || theme === 'dark') return theme;
  if (autoMethod === 'system') {
    return globalThis.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  const hour = date.getHours();
  if (hour >= 7 && hour < 17) return 'light';
  if (hour >= 17 && hour < 20) return 'sepia';
  return 'dark';
}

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

function writeMirrorPrefs(prefs) {
  try {
    globalThis.localStorage?.setItem(MIRROR_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage access restrictions.
  }
}

async function readStoredPrefs() {
  try {
    const local = globalThis.chrome?.storage?.local;
    if (local?.get) {
      const res = await local.get(LOCAL_STORAGE_KEY);
      if (res?.[LOCAL_STORAGE_KEY]) return normalizePrefs(res[LOCAL_STORAGE_KEY]);
    }
  } catch {
    // Fallback to mirror/defaults.
  }
  return readMirrorPrefs();
}

async function persistPrefs(prefs) {
  writeMirrorPrefs(prefs);
  try {
    const local = globalThis.chrome?.storage?.local;
    if (local?.set) await local.set({[LOCAL_STORAGE_KEY]: prefs});
  } catch {
    // Ignore storage quota errors.
  }
}

export function applyReadingPrefs(prefs, {animateTheme = false} = {}) {
  const root = document.documentElement;
  const resolved = resolveTheme(prefs.theme, prefs.autoMethod);
  const reduced = Boolean(prefs.reduceMotion || globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  if (animateTheme && !reduced && root.dataset.theme && root.dataset.theme !== resolved) {
    root.dataset.themeAnimate = 'true';
    clearTimeout(applyReadingPrefs._fadeTimer);
    applyReadingPrefs._fadeTimer = setTimeout(() => {
      delete root.dataset.themeAnimate;
    }, 380);
  }
  root.dataset.theme = resolved;
  root.style.setProperty('--reader-font-size', prefs.fontSize + 'px');
  root.style.setProperty('--reader-line-height', String(prefs.lineHeight));
  if (reduced) root.dataset.reducedMotion = 'true';
  else delete root.dataset.reducedMotion;
  return resolved;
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

function restoreScrollAnchor(anchor) {
  if (!anchor?.el) return;
  try {
    const delta = anchor.el.getBoundingClientRect().top - anchor.top;
    if (Math.abs(delta) > 1) window.scrollBy(0, delta);
  } catch {
    // Ignore anchor errors.
  }
}

export function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
}

export function useReadingComfort() {
  const [prefs, setPrefs] = useState(readMirrorPrefs);
  const [resolvedTheme, setResolvedTheme] = useState(() => resolveTheme(prefs.theme, prefs.autoMethod));
  const [announcement, setAnnouncement] = useState('');
  const mounted = useRef(false);

  useEffect(() => {
    let active = true;
    void readStoredPrefs().then(stored => {
      if (!active) return;
      setPrefs(stored);
      writeMirrorPrefs(stored);
      setResolvedTheme(applyReadingPrefs(stored));
    });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    const resolved = applyReadingPrefs(prefs, {animateTheme: mounted.current});
    mounted.current = true;
    setResolvedTheme(resolved);
  }, [prefs]);

  useEffect(() => {
    if (prefs.theme !== 'auto') return;
    if (prefs.autoMethod === 'system') {
      const mq = globalThis.matchMedia?.('(prefers-color-scheme: dark)');
      if (!mq?.addEventListener) return;
      const onChange = () => setResolvedTheme(applyReadingPrefs(prefs, {animateTheme: true}));
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
    const timer = setInterval(() => {
      setResolvedTheme(applyReadingPrefs(prefs, {animateTheme: true}));
    }, 10 * 60 * 1000);
    return () => clearInterval(timer);
  }, [prefs]);

  useEffect(() => {
    const mq = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)');
    if (!mq?.addEventListener) return;
    const onMotionChange = () => applyReadingPrefs(prefs);
    mq.addEventListener('change', onMotionChange);
    return () => mq.removeEventListener('change', onMotionChange);
  }, [prefs]);

  useEffect(() => {
    const onStorage = event => {
      if (event.key === MIRROR_KEY && event.newValue) {
        try {
          setPrefs(normalizePrefs(JSON.parse(event.newValue)));
        } catch {
          // Ignore malformed mirror entries.
        }
      }
    };
    const chromeStorage = globalThis.chrome?.storage?.onChanged;
    const onChromeChange = (changes, area) => {
      if (area === 'local' && changes[LOCAL_STORAGE_KEY]?.newValue) {
        const next = normalizePrefs(changes[LOCAL_STORAGE_KEY].newValue);
        writeMirrorPrefs(next);
        setPrefs(next);
      }
    };
    window.addEventListener('storage', onStorage);
    chromeStorage?.addListener(onChromeChange);
    return () => {
      window.removeEventListener('storage', onStorage);
      chromeStorage?.removeListener(onChromeChange);
    };
  }, []);

  const updatePrefs = useCallback((updater, {anchorScroll = false, message = ''} = {}) => {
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
  }, []);

  const setThemeMode = useCallback(theme => {
    const label = theme === 'auto' ? 'Auto' : theme[0].toUpperCase() + theme.slice(1);
    updatePrefs(prev => ({...prev, theme}), {message: 'Theme changed to ' + label});
  }, [updatePrefs]);

  const setAutoMethod = useCallback(autoMethod => {
    const label = autoMethod === 'system' ? 'System appearance' : 'Time of day';
    updatePrefs(prev => ({...prev, theme: 'auto', autoMethod}), {message: 'Auto theme set to ' + label});
  }, [updatePrefs]);

  const stepFontSize = useCallback(delta => {
    updatePrefs(prev => {
      const index = FONT_SIZES.indexOf(prev.fontSize);
      const nextIndex = Math.max(0, Math.min(FONT_SIZES.length - 1, (index === -1 ? 2 : index) + delta));
      const fontSize = FONT_SIZES[nextIndex];
      setAnnouncement('Text size ' + fontSize + ' px');
      return {...prev, fontSize};
    }, {anchorScroll: true});
  }, [updatePrefs]);

  const setLineSpacing = useCallback(lineHeight => {
    updatePrefs(prev => ({...prev, lineHeight}), {anchorScroll: true, message: 'Line spacing ' + lineHeight});
  }, [updatePrefs]);

  const setReduceMotion = useCallback(reduceMotion => {
    updatePrefs(prev => ({...prev, reduceMotion: Boolean(reduceMotion)}), {
      message: reduceMotion ? 'Reduce motion enabled' : 'Reduce motion disabled',
    });
  }, [updatePrefs]);

  const resetReading = useCallback(() => {
    updatePrefs(() => ({...DEFAULT_READING_PREFS}), {
      anchorScroll: true,
      message: 'Reading settings reset to defaults',
    });
  }, [updatePrefs]);

  const cycleQuickTheme = useCallback(() => {
    updatePrefs(prev => {
      const resolved = resolveTheme(prev.theme, prev.autoMethod);
      const next = resolved === 'light' ? 'sepia' : resolved === 'sepia' ? 'dark' : 'light';
      setAnnouncement('Theme changed to ' + next[0].toUpperCase() + next.slice(1));
      return {...prev, theme: next};
    });
  }, [updatePrefs]);

  return {
    prefs,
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
  return [resolvedTheme, cycleQuickTheme];
}
