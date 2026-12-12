import {normalizePrefs, resolveReadingAppearance, resolveTheme} from './common/reading-prefs.ts';

const root = document.documentElement;
try {
  const saved = localStorage.getItem('lecture-notes-comfort');
  const prefs = normalizePrefs(saved ? JSON.parse(saved) : null);
  root.dataset.theme = resolveTheme(prefs.theme, prefs.autoMethod);
  resolveReadingAppearance(prefs, root);
} catch {
  root.dataset.theme = 'light';
}
