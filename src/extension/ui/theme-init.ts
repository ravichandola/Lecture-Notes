import {normalizePrefs, readAssignmentMirror, resolveReadingAppearance, resolveTheme} from './common/reading-prefs.ts';

const root = document.documentElement;
try {
  const saved = localStorage.getItem('lecture-notes-comfort');
  const prefs = normalizePrefs(saved ? JSON.parse(saved) : null);
  root.dataset.theme = resolveTheme(prefs.theme, prefs.autoMethod);
  // The admin-assigned theme, if any, comes from the copy the workspace module keeps for first paint.
  resolveReadingAppearance(prefs, root, readAssignmentMirror());
} catch {
  root.dataset.theme = 'light';
}
